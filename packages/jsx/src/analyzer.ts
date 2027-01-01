/// <reference types="node" />
/**
 * BarefootJS Compiler - Single-Pass Analyzer
 *
 * Analyzes TypeScript/JSX source code in a single pass,
 * extracting all necessary metadata for IR generation.
 */

import ts from 'typescript'
import { dataShape, primitiveMembers, type DataShape } from './null-guard-data.ts'
import { extractEvaluatedFreeIdentifiers, extractFreeIdentifiersFromNode } from './free-identifiers.ts'
import { normalizeRenderReassignments } from './fold-render-reassignments.ts'
import { CLIENT_DIRECTIVE_INTERIOR_RE, USE_CLIENT_DIRECTIVE, isUseClientDirectiveText, sourceFileHasUseClientDirective } from './directives.ts'
import { tsxSourceText } from './types.ts'
import type { ImportSpecifier, TypeInfo, ParamInfo, PropDefaultPart, PropDefaultRead, ReactiveFactoryInfo, DeclinedReactiveFactory, RequiredFactoryImport, FactoryRenameSite, SourceLocation, CompilerError, SignalFactoryCall, MemoInfo, SignalInfo, ConstantInfo, ObjectAccessor, PropertyInfo } from './types.ts'
import { CALLBACK_METHODS, parseExpression, parseBlockBodyTolerant, foldBlockToExpr, tsNodeToParsedExpr, stringifyParsedExpr, type ParsedExpr } from './expression-parser.ts'
import type { CallbackBodyAcceptor } from './adapters/interface.ts'
import { collectAssignmentTargets, rewriteBarePropRefs, rewriteScopedValueRefs, splitScopedValueRefs } from './prop-rewrite.ts'
import { destructureDefaultWrites } from './destructure-default-writes.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import { clientPropsAlias, generatedPrefixSpellingSet } from './generated-name-spellings.ts'
import { buildPropAliasMap, coalesceDefaultText, livePropReadExpr, propReadBase, resolveBodyPropAliases, signalPropSeed, templatePropReadParams, templatePropReads } from './props-binding.ts'
import { incrementCounter } from './instrumentation.ts'
import {
  type AnalyzerContext,
  type ConditionalReturn,
  createAnalyzerContext,
  getSourceLocation,
  typeNodeToTypeInfo,
  tsTypeToTypeInfo,
  membersToProperties,
  callSignaturesField,
  openMembersField,
  constituentTypeInfo,
  intersectionConstituents,
  unwrapParenthesizedType,
  typeLiteralMembers,
  isComponentFunction,
  isArrowComponentFunction,
  collectReactiveGetterNames,
} from './analyzer-context.ts'
import { createError, ErrorCodes, type ErrorCode } from './errors.ts'
import { baseTypeName } from './rich-type-evidence.ts'
import { CATALOGUED_RICH_TYPE_NAMES } from './date-lowering.ts'
import path from 'node:path'
import { collectOperandTyping } from './adapters/operand-typing.ts'
import { operandFacts } from './adapters/primitive-plan.ts'
import { BindingScope } from './scope/binding-scope.ts'
import fs from 'node:fs'
import { signalSecondBinding } from './signal-initializer.ts'
import { observesWholePropsObject } from './props-object-whole-read.ts'
import { separateSignalPropBindings, programWithSeparatedSource } from './signal-prop-name-collision.ts'
import { isAssignmentTargetIdentifier } from './assignment-target.ts'
import { addSourceReplacement, reconstructWithoutTypes } from './strip-types.ts'
import { isNonReferenceIdentifierPosition } from './value-references.ts'
import { markWrittenThroughReference } from './stable-render-binding.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import { isFunctionScope, isInvokedInPlace, runsInPlace } from './in-place-function.ts'
import { classifyValueUses } from './value-uses.ts'
import { disprovenTypeGuess, isBooleanConversion } from './proven-string.ts'
import { callsFunctionLiteralInPlace, repeatableAppliedArrowValue } from './applied-arrow.ts'
import { expandModuleArraySpreads, recordModuleArraySpread } from './module-array-spread.ts'
import { markIdentityBoundConstants, recordIdentityCandidate } from './const-identity.ts'
import { argumentCall, collectModuleReferenceWrites, inPlaceWriteRootedAt, isAggregateLiteral } from './module-reference-kind.ts'

// =============================================================================
// TypeScript Program Creation
// =============================================================================

/**
 * Packages that export Reactive<T>-branded types beyond createSignal/createMemo.
 * Files importing from these packages need ts.TypeChecker for reactivity detection.
 * Regex-based detection handles createSignal/createMemo/props; the TypeChecker is
 * only needed for library accessor patterns like username.error() or form.isSubmitting().
 */
const REACTIVE_BRAND_PACKAGES = [
  '@barefootjs/form',
]

/**
 * Check if a source file needs ts.TypeChecker for static analysis.
 * Reactive-brand detection requires the checker for library accessor patterns.
 * Loop-key nullability (BF023 case 3) also requires it for any file that has .map() calls.
 */
export function needsTypeBasedDetection(source: string): boolean {
  if (REACTIVE_BRAND_PACKAGES.some(pkg => source.includes(pkg))) return true
  // BF023/BF024 nullable-key check needs getTypeAtLocation() on the key expression.
  if (/\.map\s*\(/.test(source)) return true
  return false
}

/**
 * Locate the first `import ... from '<brand-package>'` statement in
 * `sourceFile`. Used by BF050 so the diagnostic points at the offending
 * import line rather than a synthetic (1, 0) position.
 *
 * The scan is structural (`ts.ImportDeclaration` + `StringLiteral`
 * specifier) rather than substring-based so it doesn't false-match on
 * the package name appearing inside a string literal or comment.
 */
function findBrandPackageImportLoc(
  sourceFile: ts.SourceFile,
  filePath: string,
): { file: string; start: { line: number; column: number }; end: { line: number; column: number } } | null {
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue
    if (!REACTIVE_BRAND_PACKAGES.includes(stmt.moduleSpecifier.text)) continue
    const start = sourceFile.getLineAndCharacterOfPosition(stmt.getStart(sourceFile))
    const end = sourceFile.getLineAndCharacterOfPosition(stmt.getEnd())
    return {
      file: filePath,
      start: { line: start.line + 1, column: start.character },
      end: { line: end.line + 1, column: end.character },
    }
  }
  return null
}

/**
 * Create a TypeScript program for a single file to enable type-based reactivity detection.
 * Uses a virtual CompilerHost that injects the source string as a virtual file
 * and delegates to the real file system for node_modules resolution.
 *
 * Note: Module resolution depends on node_modules being reachable from the file's
 * directory. If the file path is virtual or node_modules isn't accessible,
 * imported types may resolve to `any` and the signal/memo regex fallback kicks in.
 * For full type resolution in build tools, pass a pre-built ts.Program via
 * CompileOptions.program instead.
 *
 * `hostOptions.currentDirectory` pins the directory a RELATIVE `filePath`
 * (and the Program's own `getCurrentDirectory()`, which also roots
 * `@types` discovery) resolves against, instead of `process.cwd()`. The
 * Program still serves `source` at the relative name, so
 * `program.getSourceFile(filePath)` resolves to it and the result can be
 * handed to `compileJSX` as `CompileOptions.program` under that same
 * relative `filePath`. Used by the conformance harness
 * (`packages/adapter-tests/src/harness-program.ts`) to compile fixtures
 * under a relative virtual name without its type resolution depending on
 * where the process was started (#3220). Omitted, behaviour is unchanged.
 */
export function createProgramForFile(
  source: string,
  filePath: string,
  hostOptions: { currentDirectory?: string } = {}
): { program: ts.Program; sourceFile: ts.SourceFile; checker: ts.TypeChecker } | null {
  return buildProgramForFile(source, filePath, hostOptions)
}

/**
 * `createProgramForFile`, plus `sourceFiles`: Programs built one after
 * another share parsed (and bound) SourceFiles through it. Every file the
 * host serves, `source` included, is parsed once per distinct text. Not
 * exported from the package: every Program built here has the same compiler
 * options, which is what makes sharing bound SourceFiles between them safe
 * (see `SourceFileCache`).
 */
function buildProgramForFile(
  source: string,
  filePath: string,
  hostOptions: { currentDirectory?: string; sourceFiles?: SourceFileCache },
): { program: ts.Program; sourceFile: ts.SourceFile; checker: ts.TypeChecker } | null {
  incrementCounter('programCreations')
  try {
    const { currentDirectory, sourceFiles } = hostOptions
    const resolveFrom = (fileName: string): string =>
      currentDirectory === undefined ? path.resolve(fileName) : path.resolve(currentDirectory, fileName)
    const normalizedPath = resolveFrom(filePath)

    const compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.Latest,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      baseUrl: path.dirname(normalizedPath),
    }

    const defaultHost = ts.createCompilerHost(compilerOptions)

    const virtualHost: ts.CompilerHost = {
      ...defaultHost,
      ...(currentDirectory === undefined ? {} : { getCurrentDirectory: () => currentDirectory }),
      getSourceFile(fileName, languageVersion) {
        if (resolveFrom(fileName) === normalizedPath) {
          if (sourceFiles) return sourceFiles.get(fileName, languageVersion, source, VIRTUAL_SOURCE_PARSE)
          return ts.createSourceFile(fileName, source, languageVersion, true, ts.ScriptKind.TSX)
        }
        if (sourceFiles) {
          const text = defaultHost.readFile(fileName)
          return text === undefined ? undefined : sourceFiles.get(fileName, languageVersion, text, DISK_FILE_PARSE)
        }
        return defaultHost.getSourceFile(fileName, languageVersion)
      },
      fileExists(fileName) {
        if (resolveFrom(fileName) === normalizedPath) return true
        return defaultHost.fileExists(fileName)
      },
      readFile(fileName) {
        if (resolveFrom(fileName) === normalizedPath) return source
        return defaultHost.readFile(fileName)
      },
    }

    const program = ts.createProgram([normalizedPath], compilerOptions, virtualHost)
    const sourceFile = program.getSourceFile(normalizedPath)

    if (!sourceFile) return null

    return { program, sourceFile, checker: program.getTypeChecker() }
  } catch {
    // Fall back to regex-based detection
    return null
  }
}

/**
 * The source the analyzer reads after its pre-passes, or `null` when none
 * applies: same-file reactive factory calls inlined (#931), then each
 * foldable render-time reassignment represented as a declaration so each
 * consumer reads the same value (#3501, #3590).
 */
function rewriteSourceForAnalysis(source: string, filePath: string, prescan: ReturnType<typeof prescanReactiveFactoriesInSource>) {
  const inlined = prescan.factories.size > 0 ? rewriteFactoryCallsInSource(source, prescan) : null
  const base = inlined ?? source
  const reassignment = normalizeRenderReassignments(base, filePath)
  return { source: reassignment?.source ?? base, reassignment }
}

/**
 * The Program to pass as `compileJSX`'s `program` when a test harness
 * compiles `source` under the relative virtual `filename`, with type
 * resolution anchored at `anchorDir` instead of `process.cwd()` — or
 * `undefined` when the compiler would not build a checker for this source.
 *
 * Without it, a harness compile resolves `@barefootjs/*` relative to the
 * directory `bun test` was started from, so a `Reactive<T>` accessor read
 * such as `fetchPosts.isPending()` is typed `any` from the repo root and
 * its real type from a package (#3220). `anchorDir` need not exist: module
 * resolution only probes its ancestors for `node_modules`. The one
 * implementation for every harness that compiles under relative names:
 * the conformance harness (`packages/adapter-tests/src/harness-program.ts`)
 * and the docs-example suite (`doc-examples.test.ts`).
 *
 * Every Program it builds draws on one process-wide `SourceFileCache` that
 * is never evicted, so it suits a test process over a fixed corpus. Do not
 * call it from a long-running watcher.
 */
export function createAnchoredProgram(source: string, filename: string, anchorDir: string): ts.Program | undefined {
  if (!needsTypeBasedDetection(source)) return undefined
  return buildProgramForFile(source, filename, { currentDirectory: anchorDir, sourceFiles: anchoredSourceFiles })?.program
}

/**
 * Parsed SourceFiles shared by consecutive Programs, keyed by file name, the
 * parse options the Program asks for, and the text. A file is parsed once per
 * distinct text: a file that changed on disk (a rebuilt `@barefootjs/client`
 * `dist`) is parsed again, never served stale, and the many different sources
 * a harness compiles under one virtual name (`component.tsx`) each keep their
 * own entry.
 *
 * A reused SourceFile also keeps its binding, so a Program built from cached
 * files costs module resolution and checker setup, not a parse of
 * `lib.*.d.ts` and every imported declaration (~430 ms → ~30 ms per Program
 * in the conformance harness, #3666). Sharing SourceFiles between Programs
 * with the same compiler options is how TypeScript's own DocumentRegistry
 * serves language services. The Programs themselves are not shared: a
 * checker assigns type ids in the order it is queried, so one reused across
 * compiles could make a compile's output depend on what ran before it.
 *
 * Only for Programs built with the same compiler options: the cache does not
 * key on them. Entries are never evicted, which suits a test process over a
 * fixed corpus, not a long-running watcher.
 */
export class SourceFileCache {
  private readonly files = new Map<string, Map<string, ts.SourceFile>>()

  get(
    fileName: string,
    languageVersion: ts.ScriptTarget | ts.CreateSourceFileOptions,
    text: string,
    parse: SourceFileParse,
  ): ts.SourceFile {
    const key = `${fileName}\0${parseOptionsKey(languageVersion)}\0${parse.scriptKind ?? ''}\0${parse.setParentNodes}`
    let byText = this.files.get(key)
    if (!byText) {
      byText = new Map()
      this.files.set(key, byText)
    }
    const cached = byText.get(text)
    if (cached) return cached
    const parsed = ts.createSourceFile(fileName, text, languageVersion, parse.setParentNodes, parse.scriptKind)
    byText.set(text, parsed)
    return parsed
  }
}

/** How `SourceFileCache` parses a file; part of its key. */
export interface SourceFileParse {
  scriptKind?: ts.ScriptKind
  setParentNodes: boolean
}

/** The virtual source, parsed as `createProgramForFile` always parsed it. */
const VIRTUAL_SOURCE_PARSE: SourceFileParse = { scriptKind: ts.ScriptKind.TSX, setParentNodes: true }
/** A file read from disk, parsed the way the default compiler host parses it. */
const DISK_FILE_PARSE: SourceFileParse = { setParentNodes: false }

function parseOptionsKey(languageVersion: ts.ScriptTarget | ts.CreateSourceFileOptions): string {
  if (typeof languageVersion === 'number') return String(languageVersion)
  return `${languageVersion.languageVersion}:${languageVersion.impliedNodeFormat ?? ''}:${languageVersion.jsDocParsingMode ?? ''}`
}

/** The cache behind every `createAnchoredProgram` Program in this process. */
const anchoredSourceFiles = new SourceFileCache()

/**
 * Parse a signal's initializer into the IR, and record which prop it seeds
 * from and with what fallback (#3508).
 */
function parseSignalInitializer(signal: AnalyzerContext['signals'][number], ctx: AnalyzerContext): void {
  if (!signal.initialValue) return
  const parsed = parseExpression(`(${signal.initialValue})`)
  if (parsed.kind !== 'unsupported') signal.parsed = parsed
  else if (parsed.operator) signal.unparsedValue = parsed
  const seed = signal.isModule ? null : signalPropSeed(signal.parsed, ctx.propsParams, ctx.propsObjectName)
  if (seed) signal.propSeed = seed
}

// =============================================================================
// Main Entry Point
// =============================================================================

export function analyzeComponent(
  source: string,
  filePath: string,
  targetComponentName?: string,
  program?: ts.Program,
  acceptsCallbackBody?: CallbackBodyAcceptor,
  programIsShared?: boolean
): AnalyzerContext {
  incrementCounter('filesAnalyzed')
  // Track whether a shared ts.Program is genuinely in scope. Used downstream
  // to decide whether the silent per-file fallback should also emit a
  // BF050 diagnostic (issue #1248): when the source needs type-based
  // detection but no shared Program is in scope, the per-file fallback may
  // misclassify library-getter reactivity (its virtual host can fail module
  // resolution, silently collapsing brand types to `any`).
  //
  // `programIsShared` lets the caller distinguish "the build supplied a
  // shared corpus Program" from "the compiler pre-built a per-file Program
  // to amortize it across sibling components" — the latter is exactly the
  // fallback BF050 exists to flag, so it must NOT suppress the diagnostic
  // (the old `program !== undefined` inference did, making the same brand
  // import fail in a single-component file but pass in a multi-component
  // one). Defaults to that inference for direct callers who pass a genuine
  // shared Program (tests, site builds).
  const hadSharedProgram = programIsShared ?? program !== undefined
  // Pre-pass: inline calls to same-file reactive factory helpers so the
  // downstream analyzer sees ordinary `createSignal(...)` declarations
  // instead of `const [a, b] = customFactory(...)` (#931). Skipped when
  // no recognisable factories are present, so it is a no-op for the
  // common case.
  const prescan = prescanReactiveFactoriesInSource(source, filePath)
  const rewritten = rewriteSourceForAnalysis(source, filePath, prescan)
  if (rewritten.source !== source) {
    source = rewritten.source
    // The pre-built ts.Program (if any) references the original source,
    // so discard it — the analyzer will rebuild a fresh program if
    // type-based detection is needed.
    program = undefined
  }

  let sourceFile: ts.SourceFile | undefined
  let checker: ts.TypeChecker | null = null

  // If the caller passed a shared program but `source` was rewritten
  // upstream (e.g. by preprocessInlineJsxCallbacks in compiler.ts), the
  // program's cached SourceFile still reflects the on-disk text and would
  // mask the rewrite. Discard the program so the parse below uses the
  // rewritten source. needsTypeBasedDetection() further down rebuilds a
  // per-file program when type-based detection is required (#1217).
  if (program) {
    const cachedSourceFile = program.getSourceFile(filePath)
    if (cachedSourceFile && cachedSourceFile.text !== source) {
      program = undefined
    }
  }

  if (program) {
    // Use the pre-built program's source file and checker
    sourceFile = program.getSourceFile(filePath)
    if (sourceFile) {
      checker = program.getTypeChecker()
    }
  }

  if (!sourceFile) {
    sourceFile = ts.createSourceFile(
      filePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    )
  }

  // Create ts.Program only when the file imports from packages that export
  // Reactive<T>-branded types beyond what regex detection handles.
  // This avoids ~220ms overhead per file for the majority of components.
  if (!checker && needsTypeBasedDetection(source)) {
    const result = createProgramForFile(source, filePath)
    if (result) {
      sourceFile = result.sourceFile
      checker = result.checker
    }
  }

  const ctx = createAnalyzerContext(sourceFile, filePath, acceptsCallbackBody)
  ctx.checker = checker

  // Reactive-factory prescan results (#931, #2325 cross-file + object-
  // return round 2) — same-file and relative-imported factories, plus the
  // declined / reactive-shaped buckets `validateReactiveFactoryCalls` uses
  // to emit a specific diagnostic instead of the generic BF110.
  ctx.reactiveFactories = prescan.factories
  ctx.declinedReactiveFactories = prescan.declined
  ctx.reactiveShapedHelpers = prescan.reactiveShaped
  ctx.cleanFactoryImports = prescan.cleanFactoryImports

  // BF050 — surface "no shared Program supplied for type-based reactivity
  // classification" as a diagnostic so callers can fail strict builds
  // rather than silently depending on the per-file Program fallback
  // (issue #1248). Restricted to sources that import a known
  // Reactive<T>-branded library: regex alone cannot classify those
  // getters, so the per-file fallback may misclassify reactivity. The
  // broader `needsTypeBasedDetection` predicate also fires for `.map()`
  // (BF023/BF024 nullable-key check), which is unrelated to reactivity
  // and must NOT trigger BF050.
  const brandImportLoc = findBrandPackageImportLoc(sourceFile, filePath)
  if (!hadSharedProgram && brandImportLoc !== null) {
    ctx.errors.push(createError(
      ErrorCodes.SHARED_PROGRAM_REQUIRED,
      brandImportLoc,
    ))
  }

  // If no target specified, prioritize the default exported component
  if (!targetComponentName) {
    targetComponentName = findDefaultExportedComponent(sourceFile)
  }

  // Pre-scan named exports (`export { Foo, Bar }`) so the multi-return
  // JSX helper reclassifier (#932) can refuse to demote functions that
  // other files import as components. Inline `export function Foo` is
  // picked up via the modifier, but named-export declarations only land
  // at the end of the file — too late for the visit.
  const namedExports = collectNamedExports(sourceFile)

  // Single pass visitor
  visit(sourceFile, ctx, targetComponentName, namedExports)
  if (rewritten.reassignment) {
    const { mapLocation, refusalsFor } = rewritten.reassignment
    ctx.reassignmentDiagnostics = {
      mapLocation: loc => mapLocation?.(loc, ctx.sourceFile) ?? loc,
      refusals: refusalsFor(ctx.componentNode?.body),
    }
  }

  // Cross-file: scan imported modules for exported @client signals/memos
  scanImportedClientSignals(ctx)

  // Post-processing validations
  validateContext(ctx)

  // Roadmap A: carry a best-effort structured parse of each signal's initial
  // value so adapters lower a literal init (`useState(['a', 'b'])`) from the
  // tree instead of re-parsing the string with `ts.createSourceFile`. The value
  // is parenthesised before parsing so a bare object-literal init
  // (`createSignal({ a: 1 })`) resolves to an `object-literal` rather than being
  // read as a block statement; `parseExpression` unwraps the parens, so arrays /
  // scalars / prop refs are unchanged. An unsupported shape leaves `parsed`
  // undefined and the adapter falls back. Runs after `scanImportedClientSignals`
  // so imported signals are covered too.
  for (const signal of ctx.signals) parseSignalInitializer(signal, ctx)

  const separatedSource = separateSignalPropBindings(ctx, isNonReferenceIdentifierPosition)
  if (separatedSource !== null) {
    // The checker supplied by the caller names the old AST. Re-analyze the
    // structurally renamed source, preserving the shared-program contract
    // (BF050), just as the reactive-factory prepass does above.
    const separatedProgram = program && programWithSeparatedSource(program, filePath, separatedSource)
    return analyzeComponent(separatedSource, filePath, targetComponentName, separatedProgram, acceptsCallbackBody, hadSharedProgram)
  }

  // #2040: fold a complete, value-producing block-bodied memo into a single
  // expression so it flows through the same `parsed` path as an expression-bodied
  // memo, instead of relying on per-idiom block recognizers (#1897 / #1945 /
  // #2015). Runs after all signals/memos are collected so the reactive-getter
  // set (used as the purity oracle — an idempotent signal/memo read may be
  // inlined on several branches) is complete. An incomplete block (the tolerant
  // parser dropped a statement it couldn't represent) or one that doesn't fold
  // (imperative residue) leaves `parsed` undefined and consumers keep their
  // existing `parsedBlock` fallback.
  foldBlockMemos(ctx)

  // Last: it reads what the stored values are proven to hold.
  lowerReturnNullGuards(ctx)

  return ctx
}

function foldBlockMemos(ctx: AnalyzerContext): void {
  const reactiveGetterNames = collectReactiveGetterNames(ctx.signals, ctx.memos)
  for (const memo of ctx.memos) {
    if (memo.parsed || !memo.parsedBlock || !memo.parsedBlockComplete || clientDirectiveMemos.has(memo)) continue
    const folded = foldBlockToExpr(memo.parsedBlock, { pureCallNames: reactiveGetterNames })
    if (!folded.ok) continue
    memo.parsed = folded.expr
    if (blockTextTypedMemos.has(memo)) memo.type = foldType(folded.expr)
  }
}

/**
 * Find the name of the default exported component in the source file.
 * Returns undefined if no default export or if it doesn't export a component.
 */
function findDefaultExportedComponent(sourceFile: ts.SourceFile): string | undefined {
  let defaultExportName: string | undefined

  function findDefaultExport(node: ts.Node): void {
    // Pattern 1: export default ComponentName
    if (ts.isExportAssignment(node) && !node.isExportEquals) {
      if (ts.isIdentifier(node.expression)) {
        defaultExportName = node.expression.text
      }
    }
    // Pattern 2: export default function ComponentName() { ... }
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
    ) {
      defaultExportName = node.name.text
    }
    ts.forEachChild(node, findDefaultExport)
  }

  ts.forEachChild(sourceFile, findDefaultExport)
  return defaultExportName
}

/**
 * Collect the set of top-level names exported via `export { Name }` or
 * `export { Name as Alias }`. Used by the multi-return JSX helper
 * reclassifier (#932) to keep any PascalCase function that other files
 * import as a component on the component-compilation path.
 */
function collectNamedExports(sourceFile: ts.SourceFile): Set<string> {
  const exported = new Set<string>()
  for (const stmt of sourceFile.statements) {
    if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      for (const spec of stmt.exportClause.elements) {
        // `export { LocalName as ExternalName }` — the declaration we
        // care about is identified by the local (`propertyName`) or, if
        // no alias, `name`.
        const local = (spec.propertyName ?? spec.name).text
        exported.add(local)
      }
    }
  }
  return exported
}

// =============================================================================
// Single Pass Visitor
// =============================================================================

/**
 * Whether `node`, a statement the module walk reached, is outside the
 * component. Before the component is found every statement the walk reaches
 * is. After it, only a top-level statement is known to be: the walk also
 * descends into the component's own body. A top-level statement below the
 * component is module scope like one above it (#3739) — the component runs
 * once the module has been evaluated, so it reads a const declared there.
 */
function isModuleScopeStatement(node: ts.Node, ctx: AnalyzerContext): boolean {
  return !ctx.componentNode || ts.isSourceFile(node.parent)
}

function visit(
  node: ts.Node,
  ctx: AnalyzerContext,
  targetComponentName?: string,
  namedExports?: Set<string>
): void {
  // Check for 'use client' directive at module level
  if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)) {
    if (isUseClientDirectiveText(node.expression.text)) {
      ctx.hasUseClientDirective = true
    }
  }

  // Import declarations
  if (ts.isImportDeclaration(node)) {
    collectImport(node, ctx)
  }

  // Type definitions (interface, type alias)
  if (ts.isInterfaceDeclaration(node)) {
    collectInterfaceDefinition(node, ctx)
  }
  if (ts.isTypeAliasDeclaration(node)) {
    collectTypeAliasDefinition(node, ctx)
  }

  // Module-level multi-return JSX helper (#932): a PascalCase function
  // whose body is a switch / if-else chain where every exit returns JSX
  // or null. In non-`"use client"` files the component pipeline collapses
  // such bodies into an empty output (conditional-returns machinery only
  // runs on the target component); preserve the function verbatim as a
  // helper so the marked-template emitter can include it in any
  // component that references it (<HelperName />).
  //
  // Reclassification only applies to *internal* helpers — functions that
  // aren't exported (inline `export function` or trailing `export { X }`).
  // Exported PascalCase functions are part of this file's public API and
  // other files import them as components; demoting them would break
  // cross-file consumers.
  //
  // `"use client"` files are also left alone — their multi-return
  // components are legitimately stateful (createSignal + onClick branches
  // per variant) and rely on `conditionalReturns` handling at IR time.
  if (
    !ctx.hasUseClientDirective &&
    ts.isFunctionDeclaration(node) &&
    node.name &&
    node.body &&
    isMultiReturnJsxFunctionBody(node.body)
  ) {
    const hasInlineExport = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
    const hasNamedExport = namedExports?.has(node.name.text) ?? false
    if (!hasInlineExport && !hasNamedExport) {
      collectFunction(node, ctx, true, false)
      // Mark as a multi-return JSX helper so downstream emission (client JS)
      // can distinguish it from ordinary module-level helpers whose `body`
      // happens to contain JSX-like characters inside string literals.
      const fn = ctx.localFunctions.find(f => f.name === node.name!.text)
      if (fn) fn.isMultiReturnJsxHelper = true
      return
    }
  }

  // Component function
  if (isComponentFunction(node)) {
    if (!targetComponentName || node.name.text === targetComponentName) {
      if (!ctx.componentName) {
        ctx.componentName = node.name.text
        ctx.componentNode = node
        ctx.isExported = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
        analyzeComponentBody(node, ctx)
        // Detect: export default function ComponentName() { ... }
        if (node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) {
          ctx.hasDefaultExport = true
        }
      }
    } else {
      // Skip recursion into non-target component bodies
      return
    }
  }

  // Arrow function component
  if (isArrowComponentFunction(node)) {
    if (!targetComponentName || node.name.text === targetComponentName) {
      if (!ctx.componentName) {
        ctx.componentName = node.name.text
        ctx.componentNode = node.initializer
        // Arrow component: check the parent VariableStatement for export keyword
        const parentStatement = node.parent
        if (ts.isVariableDeclarationList(parentStatement)) {
          const varStatement = parentStatement.parent
          if (ts.isVariableStatement(varStatement)) {
            ctx.isExported = varStatement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
          }
        }
        analyzeComponentBody(node.initializer, ctx)
      }
    } else {
      // Skip recursion into non-target component bodies
      return
    }
  }

  // Module-level ambient declarations (TS `declare var X` / `declare let X`
  // / `declare const X` / `declare global { ... }`). These are runtime
  // contracts the author is asserting — TS believes them, and BF052 must
  // too, otherwise legitimate writes to ambient globals would false-fire
  // the "no declaration in scope" diagnostic. Detected before the regular
  // module-level constant path because `declare` statements have no
  // initializer and would otherwise be silently ignored there.
  if (!ctx.componentNode) {
    collectAmbientGlobals(node, ctx)
  }

  // Module-level constants (outside component). Ambient statements
  // (`declare let X: T`) are type-only contracts with no runtime binding —
  // collectAmbientGlobals above already tracks them for BF052, and
  // re-emitting one as a runtime `let` would shadow the real global, so
  // they must not reach collectConstant. (Previously excluded only by
  // accident: this path required an initializer, which `declare`
  // statements never have — the #2589 uninitialized-`let` fix removed
  // that gate, so the exclusion is now explicit.)
  const isDeclareStatement =
    ts.isVariableStatement(node) &&
    (node.modifiers?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword) ?? false)
  if (ts.isVariableStatement(node) && isModuleScopeStatement(node, ctx) && !isDeclareStatement) {
    const isExported = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
    const isLet = (node.declarationList.flags & ts.NodeFlags.Let) !== 0
    const isModuleClientDirective = hasLeadingClientDirectiveOnStatement(node, ctx.sourceFile)
    for (const decl of node.declarationList.declarations) {
      if (declarationIsReactiveFactoryCall(decl, ctx)) {
        if (isModuleClientDirective) {
          // /* @client */ opt-in: collect as a module-scope signal/memo
          // so codegen preserves it in the client bundle and SSR emits a
          // placeholder for any reference.
          collectModuleScopeReactive(decl, ctx, isExported)
        } else {
          // BF011: module-level reactive declaration without opt-in.
          ctx.errors.push(createError(
            ErrorCodes.SIGNAL_OUTSIDE_COMPONENT,
            getSourceLocation(decl, ctx.sourceFile, ctx.filePath),
          ))
        }
        continue
      }
      // An initializer is required for `const` (TS grammar enforces this),
      // but an uninitialized module-scope `let` (e.g. `let pending: number`)
      // is legal source and must still be collected — mirroring the
      // component-scope path below (line ~687), which has never gated on
      // `decl.initializer` — so its declared type carries into the emitted
      // template instead of the declaration vanishing outright (#2589).
      if (
        ts.isIdentifier(decl.name) &&
        (decl.initializer || isLet) &&
        !isArrowComponentFunction(decl)
      ) {
        collectConstant(decl, ctx, true, isLet ? 'let' : 'const', isExported)
      }
    }
  }

  // Module-level functions (outside component)
  if (ts.isFunctionDeclaration(node) && node.name && !isComponentFunction(node)) {
    const isExported = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
    collectFunction(node, ctx, true, isExported)
    return // Body is captured as string; don't walk internals
  }

  // Named exports: collect for re-emit (so `export { ImportedSym }` survives)
  // AND mark matching locals as exported (so the inline rewrite picks them up).
  if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
    const isFromReexport = !!node.moduleSpecifier
    const sourceSpec =
      node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier.text
        : null

    const exportSpecifiers = node.exportClause.elements.map((spec) => ({
      name: (spec.propertyName ?? spec.name).text,
      alias: spec.propertyName ? spec.name.text : null,
      isTypeOnly: spec.isTypeOnly,
    }))

    ctx.namedExports.push({
      source: sourceSpec,
      specifiers: exportSpecifiers,
      isTypeOnly: node.isTypeOnly,
    })

    if (!isFromReexport) {
      for (const specifier of node.exportClause.elements) {
        const local = (specifier.propertyName ?? specifier.name).text
        if (ctx.componentName === local) {
          ctx.isExported = true
        }
        for (const c of ctx.localConstants) {
          if (c.name === local) c.isExported = true
        }
        for (const f of ctx.localFunctions) {
          if (f.name === local) f.isExported = true
        }
      }
    }
  }

  // Default export: export default ComponentName
  if (ts.isExportAssignment(node) && !node.isExportEquals) {
    const expr = node.expression
    if (ts.isIdentifier(expr)) {
      // Check if it exports the component
      if (ctx.componentName && expr.text === ctx.componentName) {
        ctx.hasDefaultExport = true
        ctx.isExported = true
      }
    }
  }

  ts.forEachChild(node, (child) => {
    // Stop at a nested function scope (#2986). Two carve-outs at module level:
    //
    //  • `function` declarations must still be VISITED, because the
    //    module-level branch above is what collects them — and it `return`s
    //    immediately afterwards, so the descent-stop is already encoded
    //    there. This walk is also the ONLY one that reaches a `function`
    //    declaration inside a component body (`visitComponentBody` skips
    //    them); `compute-scope`'s fixpoint then demotes it to init scope.
    //    Skipping them here silently produces zero-output components.
    //
    //  • The target component's own arrow (`const App = () => { … }`):
    //    `analyzeComponentBody` handles its body, but `visit` must still
    //    descend to reach the `function` declarations inside it.
    if (isFunctionScope(child) && !ts.isFunctionDeclaration(child) && child !== ctx.componentNode) return
    visit(child, ctx, targetComponentName, namedExports)
  })
}

// =============================================================================
// Component Body Analysis
// =============================================================================

function analyzeComponentBody(
  node: ts.FunctionDeclaration | ts.ArrowFunction,
  ctx: AnalyzerContext
): void {
  // Extract props
  if (node.parameters.length > 0) {
    extractProps(node.parameters[0], ctx)
  }
  if (ctx.propsObjectName) ctx.propsObjectObservedWhole = observesWholePropsObject(node, ctx.propsObjectName)

  // Visit component body
  const body = ts.isFunctionDeclaration(node) ? node.body : getArrowFunctionBody(node)
  if (body) {
    // Track the component body Block so visitComponentBody can identify
    // statements that are its direct children (top-level). Any statement
    // that is a direct child of this Block and is not otherwise recognized
    // (signal/memo/effect/onMount/function/JSX-return/conditional-return)
    // is preserved as an InitStatementInfo so it runs at init time. See #930.
    ctx.componentBodyBlock = ts.isBlock(body) ? body : null

    // Arrow shorthand body (`() => <expr>`): the body *is* the JSX return
    // expression. Capture it directly here so `visitComponentBody` does
    // not have to rediscover it via recursion — the recursion-fallback
    // path was the #968 silent-drop mechanism and is removed in #971 PR 5.
    // ParenthesizedExpression is stripped so `() => (<div/>)` captures the
    // inner `<div/>` (equivalent to the pre-refactor `return (<div/>)`
    // unwrap at the block level).
    if (!ctx.componentBodyBlock) {
      ctx.jsxReturn = unwrapJsxTransparent(body as ts.Expression)
    }

    visitComponentBody(body, ctx)
    foldClosingElse(ctx)
    // Fold any resolved `const s = createSignal(...); const v = s[0]`
    // pairs into regular SignalInfo entries. Must run after visit so
    // accessors declared later in the body are visible.
    flushPendingSignalTuples(ctx)
    ctx.componentBodyBlock = null
  }
}

function getArrowFunctionBody(
  node: ts.ArrowFunction
): ts.Block | ts.Expression | undefined {
  if (ts.isBlock(node.body)) {
    return node.body
  }
  return node.body
}

function visitComponentBody(node: ts.Node, ctx: AnalyzerContext): void {
  // Is this statement a direct child of the component body Block? Only
  // top-level statements are candidates for the "preserve unrecognized
  // statements" path — statements nested inside control flow are reached
  // through recursion and must not be double-captured.
  const isTopLevel = ctx.componentBodyBlock !== null && node.parent === ctx.componentBodyBlock

  // Variable declarations (signals, memos, constants)
  if (ts.isVariableStatement(node)) {
    for (const decl of node.declarationList.declarations) {
      if (isSignalDeclaration(decl, ctx)) {
        collectSignal(decl, ctx)
        continue
      }
      // Index-access patterns must be checked before the tuple-ref form so
      // a chained expression like `const s = createSignal(0)[0]` — parsed
      // with the element access at the root — does not fall through to
      // isSignalTupleDeclaration (which only matches a bare call).
      const indexMatch = isSignalIndexAccess(decl, ctx)
      if (indexMatch) {
        collectSignalFromIndexAccess(decl, indexMatch, ctx)
        continue
      }
      if (isSignalTupleDeclaration(decl)) {
        collectSignalTupleRef(decl, ctx)
        continue
      }
      if (isMemoDeclaration(decl, ctx)) {
        collectMemo(decl, ctx)
        continue
      }
      if (isEffectDisposerCapture(decl, ctx)) {
        // `const dispose = createEffect(() => { ... })` — capture the binding
        // name so emission can preserve the assignment and the effect body
        // both run at mount.
        collectEffect(decl.initializer as ts.CallExpression, ctx, (decl.name as ts.Identifier).text)
        continue
      }
      if (ts.isIdentifier(decl.name)) {
        const isLet = (node.declarationList.flags & ts.NodeFlags.Let) !== 0
        collectConstant(decl, ctx, false, isLet ? 'let' : 'const')
      } else if (ts.isObjectBindingPattern(decl.name)) {
        collectBodyDestructure(decl, node.declarationList.flags, isTopLevel, ctx)
      }
    }
  }

  // Effect calls - collect the effect but don't recurse into it
  if (ts.isExpressionStatement(node)) {
    if (isEffectCall(node.expression, ctx)) {
      collectEffect(node.expression as ts.CallExpression, ctx)
      // Don't recurse into createEffect body to avoid collecting inner variables
      return
    }
    if (isOnMountCall(node.expression, ctx)) {
      collectOnMount(node.expression as ts.CallExpression, ctx)
      // Don't recurse into onMount body to avoid collecting inner variables
      return
    }
    // Any other top-level expression statement (e.g., console.log, a bare
    // function call with side effects) is preserved verbatim as an init
    // statement so it runs once at mount time. See #930 for motivation.
    if (isTopLevel) {
      collectInitStatement(node, ctx)
      return
    }
  }

  // Function declarations inside component
  if (ts.isFunctionDeclaration(node) && node.name) {
    collectFunction(node, ctx, false)
  }

  // If statement with JSX return (early return pattern)
  if (ts.isIfStatement(node)) {
    const jsxReturn = findJsxReturnInBlock(node.thenStatement)
    checkEarlyReturnBindings(node, ctx, jsxReturn !== null, isTopLevel)
    if (jsxReturn) {
      const scopeVars = collectScopeVariables(node.thenStatement)
      ctx.conditionalReturns.push({
        condition: node.expression,
        jsxReturn,
        scopeVariables: scopeVars,
        ifStatement: node,
      })
      // #1414 cell #8: `[X, setX] = createSignal(...)` declarations
      // inside this branch must round-trip through emission so closures /
      // event handlers hoisted to outer init scope can reach them.
      // Tagged with `branchCondition` so the emitter wraps each in
      // `if (<cond>) [X, setX] = createSignal(...)`. The condition text
      // mirrors what `conditionalReturns` already records, but as raw JS
      // for the emit path — destructured-prop rewriting happens later.
      const branchCondition = node.expression.getText(ctx.sourceFile)
      collectBranchSignals(node.thenStatement, ctx, branchCondition)
      ctx.conditionalReturns.push(...elseIfReturns(node, ctx, isTopLevel))
      // Don't set ctx.jsxReturn here - let the final return be processed normally
      // Don't recurse into the if block since we've already captured it
      return
    }
    // An if statement at the top of the component body that does NOT return
    // JSX is a side-effect guard (e.g., `if (typeof window !== 'undefined')
    // { window.addEventListener(...) }`). Preserve it verbatim. Nested if
    // statements inside blocks are reached via recursion and skipped here
    // (isTopLevel is false for them).
    if (isTopLevel) {
      collectInitStatement(node, ctx)
      return
    }
  }

  // Other top-level imperative statements that carry side effects and don't
  // fit into any of the specialized buckets (try/catch, switch, do/while,
  // for, while, block). Preserve verbatim. For-in/of and while are rare in
  // component bodies but should not be silently dropped if present.
  if (
    isTopLevel &&
    (
      ts.isTryStatement(node) ||
      ts.isSwitchStatement(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node) ||
      ts.isThrowStatement(node) ||
      (ts.isBlock(node) && node.parent === ctx.componentBodyBlock)
    )
  ) {
    // #2720: a bare top-level block whose ONLY job is naming the render
    // value before returning it (`{ const __root = <jsx/>; return __root
    // }`) would otherwise be swallowed whole by the opaque-block
    // preservation above — this walk never recurses into it, so neither
    // `jsxConstants` nor `jsxReturn` ever get set and the component
    // silently produces zero files, zero diagnostics. Detect the shape
    // before preserving it and report loudly instead.
    if (ts.isBlock(node)) {
      const returnedLocal = findBlockBodyReturnedJsxLocalName(node)
      if (returnedLocal) {
        ctx.errors.push(createError(
          ErrorCodes.RETURN_VALUE_NOT_JSX,
          getSourceLocation(node, ctx.sourceFile, ctx.filePath),
          {
            message:
              `Component '${ctx.componentName ?? '(unknown)'}' return value is not recognized ` +
              `as JSX — return the JSX expression directly instead of binding it to a local ` +
              `variable first (\`return ${returnedLocal}\` after \`const ${returnedLocal} = ` +
              `<jsx/>\` is not resolved at return position).`,
          },
        ))
      }
    }
    collectInitStatement(node, ctx)
    return
  }

  // Return statement: capture whatever expression is returned. The Phase 1
  // dispatcher core (`transformJsxExpression`) is the single arbiter of
  // whether the return expression yields IR — it classifies every
  // `ts.SyntaxKind` per spec `Appendix A`. Non-JSX-structural returns
  // (scalar literals, forbidden kinds, etc.) yield `null` and `jsxToIR`
  // treats that as "no IR emitted", matching pre-refactor behaviour.
  //
  // `ParenthesizedExpression` is stripped so `return (<div/>)` captures the
  // inner `<div/>` directly — same semantics as the pre-refactor explicit
  // unwrap, and avoids an extra synthetic scope wrapper at the root.
  //
  // The recursion-as-discriminator path (previously at lines 566-587 of this
  // file: an "arrow function with implicit return" block plus a generic
  // descent) was the #968 silent-drop mechanism — it registered the first
  // nested JSX descendant as `jsxReturn`, so `return cond && <A/>`
  // silently became `<A/>`. With the explicit return / arrow-shorthand
  // paths now covering every legitimate capture site, the recursion no
  // longer touches `jsxReturn`; it retains its other job (walking through
  // statements to collect signals / memos / effects / functions).
  if (ts.isReturnStatement(node) && node.expression) {
    ctx.jsxReturn = unwrapJsxTransparent(node.expression)
  }

  // Skip recursion into a nested function scope — its bindings are
  // function-scoped, not component init-scope declarations. Same predicate
  // the module-level walk (`visit`) uses.
  ts.forEachChild(node, (child) => {
    if (isFunctionScope(child)) return
    visitComponentBody(child, ctx)
  })
}

/**
 * The `else if` links of a return chain, or none of them. Recording a link puts
 * its condition and branch into every server template, the client template and
 * client init, so it is done only for a chain where that cannot change what
 * already works: conditions compare props with literals (never reactive, and
 * every adapter spells them), every block only returns an intrinsic element, as
 * does the component itself, and an `else if` branch evaluates nothing that can
 * throw while it is not taken. Every other chain records its first `if` alone.
 */
function elseIfReturns(
  node: ts.IfStatement,
  ctx: AnalyzerContext,
  isTopLevel: boolean,
  last = ctx.componentBodyBlock?.statements.at(-1),
): ConditionalReturn[] {
  if (!isTopLevel) return []
  if (!last || !intrinsicReturn(last)) return []
  if (!intrinsicReturn(node.thenStatement) || !isPropComparison(node.expression, ctx)) return []

  const links: ConditionalReturn[] = []
  let next = node.elseStatement
  // `last` is the closing `else` itself when the chain ends the component.
  while (next && next !== last) {
    if (!ts.isIfStatement(next) || !isPropComparison(next.expression, ctx)) return []
    const jsxReturn = intrinsicReturn(next.thenStatement)
    if (!jsxReturn || !isInertJsx(jsxReturn, ctx)) return []
    links.push({ condition: next.expression, jsxReturn, scopeVariables: [], ifStatement: next })
    next = next.elseStatement
  }
  return links
}

/**
 * A component that ends in `if (a) { return x } else { return y }` has no
 * return after the `if`, so read the closing `else` as that return: it compiles
 * as `if (a) { return x } return y`. Where the two are not the same component
 * (a statement would be lost, or an `else if` branch is not recorded), report
 * it, since the component would otherwise compile to nothing.
 */
function foldClosingElse(ctx: AnalyzerContext): void {
  if (ctx.jsxReturn || !ctx.componentBodyBlock) return
  const { statements } = ctx.componentBodyBlock
  const node = statements.find(
    (s): s is ts.IfStatement => ts.isIfStatement(s) && !!s.elseStatement && returnsJsxInSomeBranch(s),
  )
  if (!node || !isRenderedOnlyAsComponent(ctx)) return

  let elseIfCount = 0
  let closing = node.elseStatement!
  while (ts.isIfStatement(closing) && closing.elseStatement) {
    elseIfCount++
    closing = closing.elseStatement
  }
  const value = onlyReturnValue(closing, false)
  const dropsEarlierReturn = hasUnrecordedReturn(statements.slice(0, statements.indexOf(node)), ctx)
  if (!dropsEarlierReturn && node === statements.at(-1) && value && returnsOnlyFoldableValues(statements, ctx) &&
      onlyReturnValue(node.thenStatement, true) && findJsxReturnInBlock(node.thenStatement)) {
    const links = elseIfReturns(node, ctx, true, closing)
    if (links.length === elseIfCount) {
      ctx.conditionalReturns.push(...links)
      ctx.jsxReturn = unwrapJsxTransparent(value)
      return
    }
  }

  ctx.errors.push(createError(
    ErrorCodes.UNSUPPORTED_JSX_PATTERN,
    getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    {
      message: `Component '${ctx.componentName ?? '(unknown)'}' returns only from inside this \`if\` / \`else\`, in a form that cannot be compiled.`,
      // Not "move the `return` after the `if`": that form loses what this refuses.
      suggestion: { message: 'Combine the returns into one `return` with a conditional expression.' },
    },
  ))
}

/**
 * Whether the function can only be a component. One the file calls, or passes
 * to a call, is a helper: compiled as a component it would be handed its
 * argument as props, and render the wrong branch without complaint. So is one
 * whose first parameter is visibly not a props object.
 */
export function isRenderedOnlyAsComponent(ctx: AnalyzerContext): boolean {
  const fn = ctx.componentNode
  const param = fn?.parameters[0]
  if (param && !isPropsParameter(param)) return false

  const isName = (n: ts.Node) => ts.isIdentifier(n) && n.text === ctx.componentName
  const isCalled = (n: ts.Node): boolean =>
    (ts.isCallExpression(n) && (isName(n.expression) || n.arguments.some(isName))) ||
    !!ts.forEachChild(n, child => isCalled(child) || undefined)
  return !isCalled(ctx.sourceFile)
}

function isPropsParameter(param: ts.ParameterDeclaration): boolean {
  if (ts.isArrayBindingPattern(param.name) || param.dotDotDotToken) return false
  if (param.initializer && isScalarLiteral(param.initializer)) return false
  return !param.type || !isNonObjectType(param.type)
}

function isNonObjectType(type: ts.TypeNode): boolean {
  if (ts.isUnionTypeNode(type)) return type.types.every(isNonObjectType)
  return ts.isArrayTypeNode(type) || ts.isTupleTypeNode(type) || ts.isLiteralTypeNode(type) ||
    type.kind === ts.SyntaxKind.StringKeyword || type.kind === ts.SyntaxKind.NumberKeyword ||
    type.kind === ts.SyntaxKind.BooleanKeyword || type.kind === ts.SyntaxKind.UndefinedKeyword
}

/**
 * Whether every `return` gives an element, a fragment or `null` outright: JSX
 * inside `&&`, a ternary or `.map()` renders empty from a branch. With a `null`
 * among them, every condition must also read props alone, or the client
 * template names a signal it cannot see.
 */
function returnsOnlyFoldableValues(statements: readonly ts.Statement[], ctx: AnalyzerContext): boolean {
  const values: ts.Expression[] = []
  const conditions: ts.Expression[] = []
  const visit = (n: ts.Node): void => {
    if (isFunctionScope(n)) return
    if (ts.isReturnStatement(n) && n.expression) values.push(unwrapJsxTransparent(n.expression))
    if (ts.isIfStatement(n)) conditions.push(n.expression)
    ts.forEachChild(n, visit)
  }
  statements.forEach(visit)

  const isNull = (v: ts.Expression) => v.kind === ts.SyntaxKind.NullKeyword
  return values.every(v => isNull(v) || ts.isJsxElement(v) || ts.isJsxSelfClosingElement(v) || ts.isJsxFragment(v)) &&
    (!values.some(isNull) || conditions.every(c => readsOnlyProps(c, ctx)))
}

function readsOnlyProps(node: ts.Node, ctx: AnalyzerContext): boolean {
  if (ts.isIdentifier(node)) {
    return node.text === 'undefined' || (ctx.propsObjectName
      ? node.text === ctx.propsObjectName
      : ctx.propsParams.some(p => p.name === node.text))
  }
  if (ts.isPropertyAccessExpression(node)) return readsOnlyProps(node.expression, ctx)
  return !ts.forEachChild(node, child => !readsOnlyProps(child, ctx) || undefined)
}

/**
 * Whether the guard skips code at run time, which honouring it in the markup
 * alone would run: a statement after the first guard (it may rely on what the
 * guard narrows), or a `createEffect` / `onMount` anywhere, which the client
 * `init` registers after the guard's early return.
 */
function guardSkipsCode(ctx: AnalyzerContext, guards: readonly ts.Statement[]): boolean {
  const statements = componentBlock(ctx)!.statements
  const between = statements.slice(statements.indexOf(guards[0]), -1)
  return ctx.effects.length > 0 || ctx.onMounts.length > 0 || between.some(s => !guards.includes(s))
}

/**
 * Whether the component uses something a conditional branch does not keep
 * working: a JSX spread (a props bag's handlers are wired on the root element
 * only), `children` (the caller's nodes are not rebuilt), a component (a
 * rebuilt one reads context from the wrong provider, and a provider is set up
 * after the branch's children start), or `@client` code (its effect is emitted
 * outside the branch).
 */
function needsElementRoot(ctx: AnalyzerContext): boolean {
  const fn = ctx.componentNode!
  const uses = (n: ts.Node): boolean => {
    if (ts.isTypeNode(n)) return false
    if (ts.isJsxSpreadAttribute(n)) return true
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && !isIntrinsicTagName(n.tagName)) return true
    if (ts.isIdentifier(n) && n.text === 'children') return true
    return !!ts.forEachChild(n, child => uses(child) || undefined)
  }
  return uses(fn.body!) || fn.parameters.some(uses) || usesClientDirective(ctx)
}

function usesClientDirective(ctx: AnalyzerContext): boolean {
  return ctx.signals.some(s => s.isModule) || ctx.memos.some(m => m.isModule) ||
    ctx.importedClientSignalNames.size > 0 || containsClientDirective(ctx.componentNode!.body!, ctx.sourceFile)
}

/** The primitive types, or nil, the Phase-1 types prove `expr` reads; null when it may be anything else. */
type PrimitiveReads = (expr: ts.Expression) => ReadonlySet<string> | null

function primitiveReads(ctx: AnalyzerContext): PrimitiveReads {
  const typing = collectOperandTyping(ctx).at(BindingScope.forComponent(ctx.propsObjectName))
  return expr => {
    const { types } = operandFacts(parseExpression(ctx.getJS(expr)), typing)
    return types.has('object') || types.has('unknown') ? null : types
  }
}

/**
 * Whether every `{…}` in child position under `root` is proven a string,
 * number or boolean, or nil. Anything else may hold nodes (JSX passed in a
 * prop, a list, a branch), which a conditional branch renders as text.
 */
function rendersOnlyPrimitiveText(root: ts.Node, read: PrimitiveReads): boolean {
  const holds = (n: ts.Node): boolean => {
    if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      return !n.dotDotDotToken && read(n.expression) !== null
    }
    return !ts.forEachChild(n, child => !holds(child) || undefined)
  }
  return holds(root)
}

function isIntrinsicTagName(tag: ts.JsxTagNameExpression): boolean {
  return ts.isJsxNamespacedName(tag) || (ts.isIdentifier(tag) && /^[a-z]/.test(tag.text))
}

/** The types whose truthiness every host tests as JavaScript does. */
const GUARD_TYPES: readonly string[] = ['boolean', 'string', 'number']

/** The prop `expr` reads, when it is a plain object or array one, and its declared shape. */
function dataPropRead(expr: ts.Expression, ctx: AnalyzerContext): { name: string; shape: DataShape } | null {
  if (!isGuardPropRead(expr, ctx)) return null
  const name = ts.isPropertyAccessExpression(expr) ? expr.name.text : (expr as ts.Identifier).text
  const param = ctx.propsParams.find(p => p.name === name)
  // A default replaces an omitted value, which not every host applies to an object.
  if (!param || param.defaultValue !== undefined || name === 'children') return null
  const shape = dataShape(param.declaredType ?? param.type, ctx)
  return shape && { name, shape }
}

/**
 * The types of a field read (`user.name`, `props.list.length`) of an object or
 * array prop a guard tests; null when it may hold nodes or is another read.
 */
function testedMemberRead(expr: ts.Expression, ctx: AnalyzerContext, tested: ReadonlySet<string>): ReadonlySet<string> | null {
  const path: string[] = []
  let node = unwrapJsxTransparent(expr)
  while (ts.isPropertyAccessExpression(node) && !dataPropRead(node, ctx)) {
    path.unshift(node.name.text)
    node = unwrapJsxTransparent(node.expression)
  }
  const root = dataPropRead(node, ctx)
  if (!root || !tested.has(root.name) || path.length === 0) return null
  let shape: DataShape | null = root.shape
  for (const [i, key] of path.entries()) {
    if (!shape) return null
    const last = i === path.length - 1
    if (shape.array) return last && key === 'length' ? new Set(['number']) : null
    const field: PropertyInfo | undefined = shape.fields.find(f => f.name === key)
    if (!field) return null
    if (last) return primitiveMembers(field.type)
    shape = dataShape(field.type, ctx)
  }
  return null
}

/**
 * Whether a guard condition reads the same on every host, without throwing:
 * props, and signals that start from a prop or a literal, each proven a
 * boolean, string or number (optionally nullish), and props declared a plain
 * object or array (which every host tests as truthy when present, empty or
 * not), combined with `!`, `&&` and `||`. Hosts disagree on the truthiness of
 * other values, and the server did not read the condition before. `tested`
 * collects the object and array props the condition reads.
 */
function canReadAnywhere(expr: ts.Expression, ctx: AnalyzerContext, read: PrimitiveReads, tested: Set<string>): boolean {
  if (ts.isParenthesizedExpression(expr)) return canReadAnywhere(expr.expression, ctx, read, tested)
  if (ts.isPrefixUnaryExpression(expr)) {
    return expr.operator === ts.SyntaxKind.ExclamationToken && canReadAnywhere(expr.operand, ctx, read, tested)
  }
  if (ts.isBinaryExpression(expr)) {
    const { kind } = expr.operatorToken
    return (kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken) &&
      canReadAnywhere(expr.left, ctx, read, tested) && canReadAnywhere(expr.right, ctx, read, tested)
  }
  const data = dataPropRead(expr, ctx)
  if (data) {
    tested.add(data.name)
    return true
  }
  const isRead = ts.isCallExpression(expr)
    ? expr.arguments.length === 0 && ts.isIdentifier(expr.expression) && startsFromPropOrLiteral(expr.expression.text, ctx)
    : isGuardPropRead(expr, ctx)
  if (!isRead) return false
  // A read proven only nil says nothing about what it holds later.
  const types = [...(read(expr) ?? [])].filter(type => type !== 'nil')
  return types.length === 1 && GUARD_TYPES.includes(types[0])
}

function isConstantValue(expr: ts.Expression): boolean {
  return isScalarLiteral(expr) || expr.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(expr) && expr.text === 'undefined')
}

/** `props.x` or a destructured prop: a member of one is a nested read, which no type proves. */
function isGuardPropRead(expr: ts.Expression, ctx: AnalyzerContext): boolean {
  if (ts.isPropertyAccessExpression(expr)) {
    return ts.isIdentifier(expr.expression) && expr.expression.text === ctx.propsObjectName
  }
  return ts.isIdentifier(expr) && !ctx.propsObjectName && ctx.propsParams.some(p => p.name === expr.text)
}

/** Whether `getter` is a top-level signal whose first value cannot throw. */
function startsFromPropOrLiteral(getter: string, ctx: AnalyzerContext): boolean {
  return componentBlock(ctx)!.statements.some(statement =>
    ts.isVariableStatement(statement) && statement.declarationList.declarations.some(decl => {
      if (!ts.isArrayBindingPattern(decl.name) || !isSignalDeclaration(decl, ctx)) return false
      const first = decl.name.elements[0]
      if (!first || !ts.isBindingElement(first) || first.name.getText(ctx.sourceFile) !== getter) return false
      const initial = (decl.initializer as ts.CallExpression).arguments[0]
      return !initial || isConstantValue(initial) || isGuardPropRead(initial, ctx)
    }))
}

/** The component's block body, read off its node: the visit that sets `componentBodyBlock` is over. */
function componentBlock(ctx: AnalyzerContext): ts.Block | null {
  const body = ctx.componentNode?.body
  return body && ts.isBlock(body) ? body : null
}

/** The guard conditions `lowerReturnNullGuards` recorded, read by the IR root builder. */
export const returnNullGuards = new WeakMap<AnalyzerContext, readonly ts.Expression[]>()

/**
 * Record the component's `if (c) return null` guards when they are all the
 * ways it can return anything but the single element it ends with, so that
 * element renders conditionally (spec/compiler.md "`return null` guards").
 * A recorded guard is markup, so it leaves the init statements. Any other
 * shape records nothing and compiles without a guard: a JSX-returning branch,
 * another `return`, a final return that is not an intrinsic element, or one
 * where `guardSkipsCode` or `needsElementRoot`, text that fails
 * `rendersOnlyPrimitiveText`, or a condition that fails `canReadAnywhere`.
 */
function lowerReturnNullGuards(ctx: AnalyzerContext): void {
  const { jsxReturn, conditionalReturns } = ctx
  const body = componentBlock(ctx)
  if (!body || !jsxReturn || conditionalReturns.length > 0) return
  if (!(ts.isJsxElement(jsxReturn) || ts.isJsxSelfClosingElement(jsxReturn)) || !hasIntrinsicTag(jsxReturn)) return
  if (!isRenderedOnlyAsComponent(ctx)) return
  const guards = body.statements.filter((s): s is ts.IfStatement =>
    ts.isIfStatement(s) && !s.elseStatement &&
    onlyReturnValue(s.thenStatement, false)?.kind === ts.SyntaxKind.NullKeyword)
  if (guards.length === 0) return
  const isOtherReturn = (n: ts.Node): boolean => {
    if (isFunctionScope(n) || (ts.isIfStatement(n) && guards.includes(n)) || n === body.statements.at(-1)) return false
    return ts.isReturnStatement(n) || !!ts.forEachChild(n, child => isOtherReturn(child) || undefined)
  }
  if (body.statements.some(isOtherReturn) || guardSkipsCode(ctx, guards) || needsElementRoot(ctx)) return
  const read = primitiveReads(ctx)
  const tested = new Set<string>()
  if (!guards.every(g => canReadAnywhere(g.expression, ctx, read, tested))) return
  if (!rendersOnlyPrimitiveText(jsxReturn, expr => read(expr) ?? testedMemberRead(expr, ctx, tested))) return

  returnNullGuards.set(ctx, guards.map(g => g.expression))
  const starts = guards.map(g => getSourceLocation(g, ctx.sourceFile, ctx.filePath).start)
  ctx.initStatements = ctx.initStatements.filter(({ loc }) =>
    !starts.some(at => at.line === loc.start.line && at.column === loc.start.column))
}

/** Whether a `return` in `statements` is not one of the recorded branches, and so would be lost. */
function hasUnrecordedReturn(statements: readonly ts.Statement[], ctx: AnalyzerContext): boolean {
  const isUnrecorded = (n: ts.Node): boolean => {
    if (isFunctionScope(n)) return false
    if (ts.isReturnStatement(n)) {
      const jsx = n.expression && extractJsxFromExpression(n.expression)
      return !jsx || !ctx.conditionalReturns.some(r => r.jsxReturn === jsx)
    }
    return !!ts.forEachChild(n, child => isUnrecorded(child) || undefined)
  }
  return statements.some(isUnrecorded)
}

function returnsJsxInSomeBranch(node: ts.IfStatement): boolean {
  return [node.thenStatement, node.elseStatement].some(branch => !!branch &&
    (ts.isIfStatement(branch) ? returnsJsxInSomeBranch(branch) : findJsxReturnInBlock(branch) !== null))
}

/** What a branch returns, if returning (after any declarations, when allowed) is all it does. */
function onlyReturnValue(branch: ts.Statement, allowDeclarations: boolean): ts.Expression | undefined {
  const statements = ts.isBlock(branch) ? branch.statements : [branch]
  const last = statements.at(-1)
  const before = statements.slice(0, -1)
  if (!last || !ts.isReturnStatement(last)) return undefined
  return before.every(s => allowDeclarations && ts.isVariableStatement(s)) ? last.expression : undefined
}

/** The element of a statement or block that only returns an intrinsic one. */
function intrinsicReturn(node: ts.Statement): ts.JsxElement | ts.JsxSelfClosingElement | null {
  const stmt = !ts.isBlock(node) ? node : node.statements.length === 1 ? node.statements[0] : null
  if (!stmt || !ts.isReturnStatement(stmt) || !stmt.expression) return null
  const jsx = extractJsxFromExpression(stmt.expression)
  return jsx && !ts.isJsxFragment(jsx) && hasIntrinsicTag(jsx) ? jsx : null
}

function hasIntrinsicTag(node: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName
  return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text)
}

/** `props.x` or a destructured prop. `children` is markup, not a value. */
function isPropRead(expr: ts.Expression, ctx: AnalyzerContext): boolean {
  if (ts.isPropertyAccessExpression(expr)) {
    return !expr.questionDotToken && expr.name.text !== 'children' &&
      ts.isIdentifier(expr.expression) && expr.expression.text === ctx.propsObjectName
  }
  // With a props object, a bare name is a local, whatever the props declare.
  return ts.isIdentifier(expr) && !ctx.propsObjectName && expr.text !== 'children' &&
    ctx.propsParams.some(p => p.name === expr.text)
}

function isScalarLiteral(expr: ts.Expression): boolean {
  return ts.isStringLiteral(expr) || ts.isNumericLiteral(expr) ||
    expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword
}

/**
 * A literal that tells an omitted prop apart from a passed one. A typed server
 * adapter reads an omitted prop as its zero value, so `''`, `0` and `false`
 * would take the branch there and nowhere else.
 */
function isTruthyLiteral(expr: ts.Expression): boolean {
  if (ts.isStringLiteral(expr)) return expr.text !== ''
  if (ts.isNumericLiteral(expr)) return Number(expr.text) !== 0
  return expr.kind === ts.SyntaxKind.TrueKeyword
}

/**
 * Comparisons of a prop with a truthy literal, joined by `&&` / `||`. There is
 * no `<` / `<=`, and `>` / `>=` keep the prop on the left: a zero value is
 * below a positive number where `undefined` is not.
 */
function isPropComparison(expr: ts.Expression, ctx: AnalyzerContext): boolean {
  if (ts.isParenthesizedExpression(expr)) return isPropComparison(expr.expression, ctx)
  if (!ts.isBinaryExpression(expr)) return false
  const { left, right, operatorToken: { kind } } = expr
  if (kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken) {
    return isPropComparison(left, ctx) && isPropComparison(right, ctx)
  }
  if (isPropRead(left, ctx) && isTruthyLiteral(right)) {
    return EQUALITY_OPERATORS.has(kind) || kind === ts.SyntaxKind.GreaterThanToken ||
      kind === ts.SyntaxKind.GreaterThanEqualsToken
  }
  return EQUALITY_OPERATORS.has(kind) && isTruthyLiteral(left) && isPropRead(right, ctx)
}

const EQUALITY_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
])

/** A literal, a prop, or a call of a signal getter declared by the component. */
function isInertValue(expr: ts.Expression, ctx: AnalyzerContext): boolean {
  if (isScalarLiteral(expr) || isPropRead(expr, ctx)) return true
  if (!ts.isCallExpression(expr) || expr.arguments.length > 0) return false
  const callee = expr.expression
  return ts.isIdentifier(callee) &&
    ctx.signals.some(s => s.getter === callee.text && !s.branchCondition)
}

function isEventOrRef(name: string): boolean {
  return name === 'ref' || isEventHandlerName(name)
}

/** JSX made of intrinsic elements, text and inert values: no handlers, refs or spreads. */
function isInertJsx(node: ts.JsxChild, ctx: AnalyzerContext): boolean {
  if (ts.isJsxText(node)) return true
  if (ts.isJsxExpression(node)) {
    return !node.dotDotDotToken && (!node.expression || isInertValue(node.expression, ctx))
  }
  if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return false
  if (!hasIntrinsicTag(node)) return false
  const { attributes } = ts.isJsxElement(node) ? node.openingElement : node
  const inertAttributes = attributes.properties.every(attr => {
    if (!ts.isJsxAttribute(attr) || isEventOrRef(attr.name.getText(ctx.sourceFile))) return false
    const value = attr.initializer
    if (!value || ts.isStringLiteral(value)) return true
    return ts.isJsxExpression(value) && isInertJsx(value, ctx)
  })
  return inertAttributes && (!ts.isJsxElement(node) || node.children.every(c => isInertJsx(c, ctx)))
}

/**
 * Find a JSX return statement in an if block.
 */
function findJsxReturnInBlock(
  node: ts.Statement
): ts.JsxElement | ts.JsxFragment | ts.JsxSelfClosingElement | null {
  // Block statement: if (cond) { ... return <jsx> }
  if (ts.isBlock(node)) {
    for (const stmt of node.statements) {
      if (ts.isReturnStatement(stmt) && stmt.expression) {
        const jsx = extractJsxFromExpression(stmt.expression)
        if (jsx) return jsx
      }
    }
  }
  // Single statement: if (cond) return <jsx>
  if (ts.isReturnStatement(node) && node.expression) {
    return extractJsxFromExpression(node.expression)
  }
  return null
}

/**
 * Strip JSX-transparent wrappers from an expression. Matches the
 * "transparent: unwrap and recurse" set in `transformJsxExpression`
 * (`jsx-to-ir.ts`): parentheses + TS type-only wrappers (`as`,
 * `satisfies`, `!`, `<T>`, partially-emitted). Returning-position JSX
 * may carry any of these without changing semantics; the analyzer must
 * see through them so `if (cond) return <jsx/> as X` registers as a
 * conditional return (#1405). Without this, the wrapped early-return
 * was treated as a verbatim init-body statement and its JSX leaked
 * unprocessed into the emitted client JS.
 */
export function unwrapJsxTransparent(expr: ts.Expression): ts.Expression {
  let current = expr
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    current.kind === ts.SyntaxKind.PartiallyEmittedExpression
  ) {
    current = (current as ts.AsExpression | ts.ParenthesizedExpression | ts.SatisfiesExpression | ts.NonNullExpression | ts.TypeAssertion).expression
  }
  return current
}

/**
 * BF027 (#2720) shape detector: a block whose last statement returns a
 * bare identifier, where some earlier statement in the SAME block declares
 * that identifier as a `const`/`let` initialized to JSX (root JSX, or JSX
 * nested in a ternary/`&&`/`||`/`??`) — `{ const __root = <jsx/>; return
 * __root }`. Mirrors the same two "does this initializer hold JSX" checks
 * `collectConstant` uses to populate `jsxConstants` / `inlineableJsxConsts`
 * for ordinary top-level locals, applied here to a nested block that would
 * otherwise never be walked (it is preserved whole as an opaque init
 * statement, see #930). Returns the identifier's name on a match, else
 * null — deliberately narrow (exact "name, then return that name" shape)
 * so an ordinary block scoping unrelated imperative logic is untouched.
 */
function findBlockBodyReturnedJsxLocalName(block: ts.Block): string | null {
  const stmts = block.statements
  const last = stmts[stmts.length - 1]
  if (!last || !ts.isReturnStatement(last) || !last.expression) return null
  const returned = unwrapJsxTransparent(last.expression)
  if (!ts.isIdentifier(returned)) return null
  const name = returned.text

  for (const stmt of stmts) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== name || !decl.initializer) continue
      let init: ts.Expression = decl.initializer
      while (ts.isParenthesizedExpression(init)) init = init.expression
      if (
        ts.isJsxElement(init) ||
        ts.isJsxSelfClosingElement(init) ||
        ts.isJsxFragment(init) ||
        initializerShapeContainsJsx(init) ||
        // `initializerShapeContainsJsx` deliberately stops at arrow
        // boundaries, so a `.map()`/`.flatMap()` whose CALLBACK returns JSX
        // needs the same dedicated check `collectConstant` uses to admit
        // that shape into `inlineableJsxConsts` (#1554) — without it,
        // `{ const __root = items.map(i => <div/>); return __root }` slips
        // past BF027 back into the silent-drop path (Copilot review on
        // #2726).
        isMapLikeCallWithJsx(init)
      ) {
        return name
      }
    }
  }
  return null
}

/**
 * Extract JSX element from an expression, handling parenthesized
 * expressions and TS type-only wrappers (`as`, `satisfies`, `!`,
 * `<T>`).
 */
function extractJsxFromExpression(
  expr: ts.Expression
): ts.JsxElement | ts.JsxFragment | ts.JsxSelfClosingElement | null {
  const inner = unwrapJsxTransparent(expr)
  if (ts.isJsxElement(inner) || ts.isJsxFragment(inner) || ts.isJsxSelfClosingElement(inner)) {
    return inner
  }
  return null
}

/** Check branches skipped when the body visitor captures or preserves an entire if. */
function checkEarlyReturnBindings(node: ts.IfStatement, ctx: AnalyzerContext, hasJsxReturn: boolean, isTopLevel: boolean): void {
  if (hasJsxReturn || isTopLevel) checkEarlyReturnBranches(node, ctx)
}

function checkEarlyReturnBranches(node: ts.IfStatement, ctx: AnalyzerContext): void {
  for (const branch of [node.thenStatement, node.elseStatement]) {
    if (!branch) continue
    if (ts.isIfStatement(branch)) {
      checkEarlyReturnBranches(branch, ctx)
    } else if (ts.isBlock(branch)) {
      checkEarlyReturnBlock(branch, ctx)
    }
  }
}

function checkEarlyReturnBlock(branch: ts.Block, ctx: AnalyzerContext): void {
  if (findJsxReturnInBlock(branch)) {
    for (const decl of collectScopeVariables(branch)) {
      if (destructuresPropsObject(decl, ctx)) refuseNestedPropsBindings(decl.name, decl, ctx)
    }
  }
  for (const stmt of branch.statements) {
    if (ts.isIfStatement(stmt)) checkEarlyReturnBranches(stmt, ctx)
  }
}

/**
 * Collect variable declarations from an if block scope.
 */
function collectScopeVariables(node: ts.Statement): ts.VariableDeclaration[] {
  const variables: ts.VariableDeclaration[] = []

  if (ts.isBlock(node)) {
    for (const stmt of node.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          variables.push(decl)
        }
      }
    }
  }

  return variables
}

/**
 * Collect the set of identifier names bound by a function's parameter
 * list, recursing into `ObjectBindingPattern` / `ArrayBindingPattern`
 * so destructured params like `function f({ size })` or
 * `function f([size])` correctly contribute `size` to the bound set.
 * Mirrors `addBindingNames` inside `extractFreeIdentifiersFromNode`.
 * #1422.
 */
function collectParamBindingNames(
  params: ts.NodeArray<ts.ParameterDeclaration>,
): Set<string> {
  const out = new Set<string>()
  const addBindingNames = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      out.add(name.text)
    } else if (ts.isObjectBindingPattern(name)) {
      name.elements.forEach(e => addBindingNames(e.name))
    } else if (ts.isArrayBindingPattern(name)) {
      name.elements.forEach(e => {
        if (!ts.isOmittedExpression(e)) addBindingNames(e.name)
      })
    }
  }
  for (const p of params) addBindingNames(p.name)
  return out
}

/**
 * Walk the ancestor chain of `node` looking for any enclosing
 * conditional-return `if`-block. Returns a map from branch-local const
 * name to the text of its initializer. Innermost branch wins on
 * collision (lexical shadowing). JSX-bearing initializers are skipped —
 * substituting them as raw text would emit JSX as TypeScript syntax,
 * which is invalid in raw-JS capture contexts (function bodies, ref
 * callbacks, event handlers). #1422.
 */
function collectEnclosingBranchVars(
  node: ts.Node,
  ctx: AnalyzerContext,
): Map<string, string> {
  const result = new Map<string, string>()
  let current: ts.Node | undefined = node.parent
  while (current) {
    for (const cr of ctx.conditionalReturns) {
      if (cr.ifStatement.thenStatement !== current) continue
      for (const decl of cr.scopeVariables) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
        const varName = decl.name.text
        // Innermost wins — skip if a deeper branch already set this name.
        if (result.has(varName)) continue
        if (initializerShapeContainsJsx(decl.initializer)) continue
        result.set(varName, ctx.getJS(decl.initializer))
      }
    }
    current = current.parent
  }
  return result
}

/**
 * Walk an if-block body for `createSignal(...)` declarations and add
 * them to `ctx.signals` tagged with `branchCondition`. The emitter
 * then wraps each in `if (<branchCondition>) [getter, setter] =
 * createSignal(<initialValue>)` so closures hoisted to outer init scope
 * can reach the bindings.
 *
 * Only top-level statements of the if-block are inspected — nested
 * if/for/while blocks aren't supported yet (filed as a follow-up if
 * the desk migration hits them; the common case is a flat block).
 */
function collectBranchSignals(
  thenStatement: ts.Statement,
  ctx: AnalyzerContext,
  branchCondition: string,
): void {
  if (!ts.isBlock(thenStatement)) return
  for (const stmt of thenStatement.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      // Track signals only. Plain (non-signal) branch-local consts are
      // already covered by `_branchScopeVars` text substitution
      // (#1410 / #1412 / #1415 / #1417); they don't need a hoisted
      // declaration because the substitution pass eliminates the
      // identifier before emit. Signal pairs can't be substituted
      // (identity matters — see #1414 cell #8), so they're the only
      // declaration kind that needs hoisting.
      if (!isSignalDeclaration(decl, ctx)) continue
      // Collect using the standard signal-emit path, then tag the
      // most recently added entry with `branchCondition`. This keeps
      // signal-shape detection logic (type inference, setter binding,
      // initialFreeIdentifiers) in one place.
      const before = ctx.signals.length
      collectSignal(decl, ctx)
      const after = ctx.signals.length
      for (let i = before; i < after; i++) {
        ctx.signals[i].branchCondition = branchCondition
      }
    }
  }
}

// =============================================================================
// Signal Detection & Collection
// =============================================================================

/**
 * Canonical names of reactive primitives exported by `@barefootjs/client`.
 * The fast path checks these directly; the symbol-resolution fallback
 * kicks in for aliases and namespace imports when a TypeChecker is
 * available.
 */
const PRIMITIVE_CANONICAL_NAMES: Record<string, 'signal' | 'memo' | 'effect' | 'onMount' | 'onCleanup'> = {
  createSignal: 'signal',
  createMemo: 'memo',
  createEffect: 'effect',
  onMount: 'onMount',
  onCleanup: 'onCleanup',
  // Request-scoped env-signal factories (#2057) are `createSignal`-shaped, so
  // they resolve to the `signal` kind and flow through the normal signal
  // collection + fold purity oracle. Their env key (see ENV_SIGNAL_FACTORIES)
  // is recorded separately on the collected signal so adapters can lower the
  // reader value; the reactivity kind itself is just `signal`.
  createSearchParams: 'signal',
  // Async reactive factories (#3165) return a `[value, action]` tuple whose
  // value half is a signal getter, so they resolve to the `signal` kind too;
  // SIGNAL_FACTORY_KINDS below records which factory it was.
  createQuery: 'signal',
  createMutation: 'signal',
}

/**
 * Async reactive factories → their `SignalFactoryCall` kind (#3165). The value
 * half of the tuple is collected as a signal seeded from `options.initial`;
 * the kind tells every backend that re-emits the declaration to call the
 * factory instead of `createSignal`.
 */
const SIGNAL_FACTORY_KINDS: Record<string, SignalFactoryCall['kind']> = {
  createQuery: 'query',
  createMutation: 'mutation',
}

/**
 * Env-signal factories → the request-env key their getter reads
 * (`createSearchParams` → `'search'`, matching the runtime's
 * `createEnvSignal('search', …)`). Recognising the *factory* is a general
 * mechanism (like the reactive-primitive names above); the resulting signal is
 * tagged with the key so adapters lower its reader value from structure, with
 * no `searchParams`-name allow-list (#2057, superseding #2055).
 */
const ENV_SIGNAL_FACTORIES: Record<string, string> = {
  createSearchParams: 'search',
}

type PrimitiveKind = (typeof PRIMITIVE_CANONICAL_NAMES)[keyof typeof PRIMITIVE_CANONICAL_NAMES]

/**
 * Resolve a call expression to its reactive-primitive kind, or null if it
 * isn't one. Two strategies layered in priority order:
 *
 *  1. Fast path — callee is an Identifier whose text matches a canonical
 *     name (createSignal, createMemo, createEffect, onMount, onCleanup).
 *     Zero TypeChecker work. Covers 99% of real code.
 *
 *  2. Slow path — when (1) didn't match, consult the TypeChecker to
 *     resolve the callee's symbol back through alias and namespace
 *     imports. Recognises `import { createSignal as sig }`, `bf.createSignal`
 *     (where `bf` is a namespace import from @barefootjs/client), and
 *     re-exports that preserve the original name.
 *
 * The slow path is only reached when a checker is present (which, once
 * shared Programs are wired into builds, will be nearly always) AND the
 * fast path missed.
 */
function resolvePrimitiveKind(
  callExpr: ts.CallExpression,
  ctx: AnalyzerContext
): PrimitiveKind | null {
  // Fast path: direct identifier with canonical name.
  if (ts.isIdentifier(callExpr.expression)) {
    const hit = PRIMITIVE_CANONICAL_NAMES[callExpr.expression.text]
    if (hit) return hit
    // Identifier didn't match a canonical name — it might be an alias
    // like `sig` pointing to `createSignal`. Resolve via checker.
    return resolveCalleeViaChecker(callExpr.expression, ctx)
  }

  // Property access: maybe `namespace.createSignal`.
  if (ts.isPropertyAccessExpression(callExpr.expression)) {
    const propName = callExpr.expression.name.text
    const hit = PRIMITIVE_CANONICAL_NAMES[propName]
    if (!hit) return null
    // Property name matches — verify the object is a namespace import
    // from @barefootjs/client before trusting it.
    if (isBarefootClientNamespace(callExpr.expression.expression, ctx)) {
      return hit
    }
  }

  return null
}

/**
 * Walk an identifier's symbol back to its original declaration and check
 * whether it came from `@barefootjs/client` under a canonical primitive
 * name. Returns null when the checker is unavailable or the symbol does
 * not resolve to a known primitive.
 */
function resolveCalleeViaChecker(
  ident: ts.Identifier,
  ctx: AnalyzerContext
): PrimitiveKind | null {
  const name = resolveCanonicalClientExportName(ident, ctx)
  return name ? (PRIMITIVE_CANONICAL_NAMES[name] ?? null) : null
}

/**
 * Resolve an identifier back to the canonical export name it was imported under
 * from `@barefootjs/client`, following alias chains
 * (`import { createSignal as sig }`). Returns null when the checker is
 * unavailable, the symbol doesn't resolve, or its declaration doesn't live in
 * `@barefootjs/client` — so a user-defined function that happens to share a
 * name never matches. Shared by the primitive-kind and env-signal resolvers.
 */
function resolveCanonicalClientExportName(
  ident: ts.Identifier,
  ctx: AnalyzerContext
): string | null {
  if (!ctx.checker) return null
  let symbol: ts.Symbol | undefined
  try {
    symbol = ctx.checker.getSymbolAtLocation(ident)
  } catch {
    return null
  }
  if (!symbol) return null
  // Follow alias chains: `import { createSignal as sig }` produces a
  // symbol flagged as Alias; getAliasedSymbol hops to the canonical
  // export declaration.
  let target: ts.Symbol = symbol
  if (symbol.flags & ts.SymbolFlags.Alias) {
    try {
      target = ctx.checker.getAliasedSymbol(symbol)
    } catch {
      return null
    }
  }
  // Confirm the declaration actually lives in @barefootjs/client so we
  // don't match a user-defined function that happens to share the name.
  for (const decl of target.declarations ?? []) {
    const sourceName = decl.getSourceFile().fileName
    if (sourceName.includes('@barefootjs/client') || sourceName.includes('packages/client/')) {
      return target.getName()
    }
  }
  return null
}

/**
 * Resolve a call expression to the request-env key of the env-signal factory it
 * calls (`createSearchParams()` → `'search'`), or null if it isn't one. Mirrors
 * {@link resolvePrimitiveKind}'s fast/slow paths (direct name, alias via
 * checker, `bf.createSearchParams` namespace access) against
 * {@link ENV_SIGNAL_FACTORIES}.
 */
function resolveEnvSignalKey(
  callExpr: ts.CallExpression,
  ctx: AnalyzerContext
): string | null {
  return resolveClientFactoryEntry(callExpr, ENV_SIGNAL_FACTORIES, ctx)
}

/**
 * Resolve a call expression to the {@link SIGNAL_FACTORY_KINDS} kind of the
 * async reactive factory it calls (`createQuery(...)` → `'query'`), or null.
 * Same fast/slow paths as {@link resolveEnvSignalKey}.
 */
function resolveSignalFactoryKind(
  callExpr: ts.CallExpression,
  ctx: AnalyzerContext
): SignalFactoryCall['kind'] | null {
  return resolveClientFactoryEntry(callExpr, SIGNAL_FACTORY_KINDS, ctx)
}

/**
 * Look a call's callee up in a table keyed by `@barefootjs/client` export
 * names: the direct name, an alias resolved through the checker, or a
 * `bf.<name>` namespace access. Shared by the env-signal and async-factory
 * resolvers above.
 */
function resolveClientFactoryEntry<T>(
  callExpr: ts.CallExpression,
  table: Record<string, T>,
  ctx: AnalyzerContext
): T | null {
  if (ts.isIdentifier(callExpr.expression)) {
    const hit = table[callExpr.expression.text]
    if (hit) return hit
    const canonical = resolveCanonicalClientExportName(callExpr.expression, ctx)
    return canonical ? (table[canonical] ?? null) : null
  }
  if (ts.isPropertyAccessExpression(callExpr.expression)) {
    const hit = table[callExpr.expression.name.text]
    if (hit && isBarefootClientNamespace(callExpr.expression.expression, ctx)) return hit
  }
  return null
}

/**
 * Check whether an expression refers to a namespace import of
 * `@barefootjs/client`, e.g. `import * as bf from '@barefootjs/client'` →
 * `bf` would return true here. Used to validate `bf.createSignal(...)`.
 */
function isBarefootClientNamespace(
  expr: ts.Expression,
  ctx: AnalyzerContext
): boolean {
  if (!ts.isIdentifier(expr)) return false
  if (!ctx.checker) return false
  let symbol: ts.Symbol | undefined
  try {
    symbol = ctx.checker.getSymbolAtLocation(expr)
  } catch {
    return false
  }
  if (!symbol) return false
  for (const decl of symbol.declarations ?? []) {
    if (!ts.isNamespaceImport(decl)) continue
    const importDecl = decl.parent.parent
    if (!ts.isImportDeclaration(importDecl)) continue
    const mod = importDecl.moduleSpecifier
    if (ts.isStringLiteral(mod) && mod.text === '@barefootjs/client') {
      return true
    }
  }
  return false
}

function isSignalDeclaration(node: ts.VariableDeclaration, ctx: AnalyzerContext): boolean {
  if (!ts.isArrayBindingPattern(node.name)) return false
  if (!node.initializer || !ts.isCallExpression(node.initializer)) return false
  return resolvePrimitiveKind(node.initializer, ctx) === 'signal'
}

function collectSignal(node: ts.VariableDeclaration, ctx: AnalyzerContext): void {
  const pattern = node.name as ts.ArrayBindingPattern
  const callExpr = node.initializer as ts.CallExpression
  const factoryKind = resolveSignalFactoryKind(callExpr, ctx)
  if (factoryKind) {
    collectFactorySignal(node, pattern, callExpr, factoryKind, ctx)
    return
  }

  const elements = pattern.elements
  // Getter-elided form: `const [, setActive] = createSignal(0)`. The first
  // element is a hole (ts.OmittedExpression), not a BindingElement.
  // Rejecting it here used to drop the whole declaration from the emitted
  // init while the setter stayed referenced by handlers — a guaranteed
  // ReferenceError (adapter-tests scope-gate, #2468 sweep). Accept it,
  // synthesize an internal getter name for the IR (never referenced by any
  // expression, so substitution/SSR consumers see an unused entry), and
  // mark `getterElided` so emit reproduces the source's `[, setter]` shape.
  const getterElided = elements.length === 2 && ts.isOmittedExpression(elements[0])
  if (
    elements.length < 1 || elements.length > 2 ||
    (!getterElided && (
      !ts.isBindingElement(elements[0]) ||
      !ts.isIdentifier(elements[0].name)
    ))
  ) {
    return
  }
  // Validate second element if present
  if (elements.length === 2 && (
    !ts.isBindingElement(elements[1]) ||
    !ts.isIdentifier(elements[1].name)
  )) {
    return
  }

  const setter = elements.length === 2 && ts.isBindingElement(elements[1]) && ts.isIdentifier(elements[1].name)
    ? elements[1].name.text
    : null
  if (getterElided && !setter) return
  const getter = getterElided ? `__bfGet_${setter}` : (elements[0] as ts.BindingElement & { name: ts.Identifier }).name.text
  const initialValue = signalInitialValueText(callExpr, ctx)
  const typedInitialValue = callExpr.arguments[0] ? callExpr.arguments[0].getText(ctx.sourceFile) : undefined

  const type = signalTypeInfo(callExpr, initialValue, ctx)

  const envReader = resolveEnvSignalKey(callExpr, ctx) ?? undefined
  // The factory as written (identifier, alias, or `ns.factory`), so emit re-emits
  // the binding actually in scope rather than a hardcoded canonical name (#2057).
  const envFactory = envReader ? callExpr.expression.getText(ctx.sourceFile) : undefined

  // A signal's initial value referencing a bare destructured prop
  // (`createSignal(size ?? 1)` with `{ size }: { size?: number }`, #2265,
  // or a `(props)`-arg component's body destructure binding) needs
  // `_p.size` for the CSR `template:` arrow's module-scope SSR fallback —
  // that arrow isn't a closure over `initXxx`'s `const size = _p.size`
  // extraction (`deferTemplatePropRead`).
  const seedNode = callExpr.arguments[0]
  const signal: SignalInfo = {
    getter,
    setter,
    getterElided: getterElided || undefined,
    initialValue,
    typedInitialValue: typedInitialValue !== initialValue ? typedInitialValue : undefined,
    type,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    initialFreeIdentifiers: seedNode
      ? extractFreeIdentifiersFromNode(seedNode)
      : new Set(),
    valueUses: classifyValueUses(seedNode),
    envReader,
    envFactory,
  }
  ctx.signals.push(signal)
  if (seedNode) deferTemplatePropRead(initialValue, seedNode, ctx, text => { signal.templateInitialValue = text })
}

/**
 * Collect `const [value, action] = createQuery(fn, options)` (#3165) or
 * `createMutation(fn, options)` (#3210) as a signal whose getter is the value
 * and whose initial value is `options.initial` (a query) or `undefined` (a
 * mutation, which has no `initial`: spec/async.md §7.4). The action is
 * recorded on `factory`, never as a setter, so setter-keyed logic
 * (controlled-prop sync, handler→setter wiring, SSR setter stubs) leaves it
 * alone.
 *
 * `initial` is read structurally from an object-literal `options` with no
 * spread: its value expression when the key is present, the literal
 * `undefined` when it isn't. Any other `options`
 * shape seeds from the member read `(<options>).initial`, which each backend
 * lowers or refuses like any other expression — never a guess.
 */
function collectFactorySignal(
  node: ts.VariableDeclaration,
  pattern: ts.ArrayBindingPattern,
  callExpr: ts.CallExpression,
  kind: SignalFactoryCall['kind'],
  ctx: AnalyzerContext,
): void {
  const elements = pattern.elements
  const bindingName = (el: ts.ArrayBindingElement | undefined): string | null =>
    el && ts.isBindingElement(el) && ts.isIdentifier(el.name) ? el.name.text : null
  // BF115 reports any other destructure shape; nothing is collected for it.
  if (elements.length < 1 || elements.length > 2) return
  const getterElided = ts.isOmittedExpression(elements[0])
  const valueName = getterElided ? null : bindingName(elements[0])
  if (!getterElided && valueName === null) return
  const action = elements.length === 2 ? bindingName(elements[1]) : null
  if (elements.length === 2 && action === null) return
  if (getterElided && action === null) return

  // A mutation's value is `undefined` until its action is called; an
  // `initial` it was given anyway is refused (BF118), never read.
  const initialNode: FactoryInitialNode = kind === 'mutation'
    ? { kind: 'absent' }
    : factoryInitialNode(callExpr.arguments[1])
  const initialValue = initialNode.kind === 'expression'
    ? ctx.getJS(initialNode.node)
    : initialNode.kind === 'member-read'
      ? `(${ctx.getJS(initialNode.options)}).initial`
      : 'undefined'
  const typedInitialValue = initialNode.kind === 'expression'
    ? initialNode.node.getText(ctx.sourceFile)
    : initialNode.kind === 'member-read'
      ? `(${initialNode.options.getText(ctx.sourceFile)}).initial`
      : undefined
  const initialFreeIdentifiers = initialNode.kind === 'expression'
    ? extractFreeIdentifiersFromNode(initialNode.node)
    : initialNode.kind === 'member-read'
      ? extractFreeIdentifiersFromNode(initialNode.options)
      : new Set<string>()

  let type: TypeInfo = { kind: 'unknown', raw: 'unknown' }
  let blockTyped = false
  if (callExpr.typeArguments && callExpr.typeArguments.length > 0) {
    type = typeNodeToTypeInfo(callExpr.typeArguments[0], ctx.sourceFile) ?? type
  } else if (initialNode.kind !== 'absent') {
    type = inferTypeFromValue(initialValue)
  }

  const argTexts = callExpr.arguments.map(arg => ctx.getJS(arg))
  const requestArg = callExpr.arguments[0]

  const signal: SignalInfo = {
    getter: valueName ?? `__bfGet_${action}`,
    setter: null,
    getterElided: getterElided || undefined,
    initialValue,
    typedInitialValue: typedInitialValue !== undefined && typedInitialValue !== initialValue ? typedInitialValue : undefined,
    type,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    initialFreeIdentifiers,
    factory: {
      kind,
      callee: callExpr.expression.getText(ctx.sourceFile),
      argsText: argTexts.join(', '),
      requestText: argTexts[0] ?? '',
      requestFreeIdentifiers: requestArg ? extractFreeIdentifiersFromNode(requestArg) : new Set(),
      action,
    },
  }
  ctx.signals.push(signal)
  // The CSR `template:` arrow's module-scope fallback needs `_p.<name>` for
  // a bare destructured prop in `initial`, same as a `createSignal` initial
  // value (#2265).
  if (initialNode.kind === 'expression') {
    deferTemplatePropRead(initialValue, initialNode.node, ctx, text => { signal.templateInitialValue = text })
  }
}

/**
 * Where an async factory's `initial` comes from (#3165): the `initial`
 * property's value in an object-literal `options` (`expression`), nothing
 * (`absent` — no `options`, or a literal without the key), or a member read
 * of `options` itself when the literal can't be read structurally (spread,
 * computed key, accessor) or `options` isn't a literal at all (`member-read`).
 */
type FactoryInitialNode =
  | { kind: 'expression'; node: ts.Expression }
  | { kind: 'absent' }
  | { kind: 'member-read'; options: ts.Expression }

function factoryInitialNode(options: ts.Expression | undefined): FactoryInitialNode {
  if (!options) return { kind: 'absent' }
  let unwrapped: ts.Expression = options
  while (ts.isParenthesizedExpression(unwrapped) || ts.isAsExpression(unwrapped) || ts.isSatisfiesExpression(unwrapped)) {
    unwrapped = unwrapped.expression
  }
  if (!ts.isObjectLiteralExpression(unwrapped)) return { kind: 'member-read', options }
  let found: ts.Expression | null = null
  for (const prop of unwrapped.properties) {
    if (ts.isSpreadAssignment(prop)) return { kind: 'member-read', options }
    const name = prop.name
    if (name === undefined || ts.isComputedPropertyName(name)) return { kind: 'member-read', options }
    const key = ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? name.text : null
    if (key !== 'initial') continue
    if (ts.isPropertyAssignment(prop)) found = prop.initializer
    else if (ts.isShorthandPropertyAssignment(prop)) found = prop.name
    else return { kind: 'member-read', options }
  }
  return found ? { kind: 'expression', node: found } : { kind: 'absent' }
}

/**
 * Detects `const s = createSignal(...)` — the tuple is stored in an
 * Identifier rather than destructured. The accessor(s) appear in later
 * declarations as `const v = s[0]` / `const sv = s[1]`. The declaration
 * itself is registered as a pending tuple ref and resolved later.
 */
function isSignalTupleDeclaration(node: ts.VariableDeclaration): boolean {
  if (!ts.isIdentifier(node.name)) return false
  if (!node.initializer || !ts.isCallExpression(node.initializer)) return false
  const callExpr = node.initializer
  return (
    ts.isIdentifier(callExpr.expression) &&
    callExpr.expression.text === 'createSignal'
  )
}

type SignalIndexAccessMatch =
  | { kind: 'direct'; index: 0 | 1; callExpr: ts.CallExpression }
  | { kind: 'tupleRef'; index: 0 | 1; tupleName: string }

/**
 * Detects two index-access patterns:
 *   Pattern A (direct)    — `const v = createSignal(...)[N]`
 *   Pattern C (tuple ref) — `const v = s[N]` where `s` is a known tuple ref
 *
 * N must be the numeric literal `0` (getter) or `1` (setter).
 */
function isSignalIndexAccess(
  node: ts.VariableDeclaration,
  ctx: AnalyzerContext
): SignalIndexAccessMatch | null {
  if (!ts.isIdentifier(node.name)) return null
  if (!node.initializer || !ts.isElementAccessExpression(node.initializer)) return null
  const access = node.initializer
  if (!ts.isNumericLiteral(access.argumentExpression)) return null
  const indexValue = Number(access.argumentExpression.text)
  if (indexValue !== 0 && indexValue !== 1) return null
  const index = indexValue as 0 | 1

  // Pattern A: createSignal(...)[N]
  if (ts.isCallExpression(access.expression)) {
    const call = access.expression
    if (
      ts.isIdentifier(call.expression) &&
      call.expression.text === 'createSignal'
    ) {
      return { kind: 'direct', index, callExpr: call }
    }
    return null
  }

  // Pattern C: s[N] where s is a known tuple ref
  if (ts.isIdentifier(access.expression)) {
    const tupleName = access.expression.text
    if (ctx.signalTupleRefs.has(tupleName)) {
      return { kind: 'tupleRef', index, tupleName }
    }
    return null
  }

  return null
}

/**
 * A `createSignal` call's initial value as JS text. A call with no argument
 * starts the signal as `undefined` (what the runtime does with a missing
 * argument), so it is recorded as `'undefined'` rather than `''` — every
 * consumer that splices the initial value into an expression (the SSR
 * getter, the CSR template, the client-JS call) would otherwise emit an
 * empty operand (#3215). `createQuery`'s factory path records the same.
 */
function signalInitialValueText(callExpr: ts.CallExpression, ctx: AnalyzerContext): string {
  return callExpr.arguments[0] ? ctx.getJS(callExpr.arguments[0]) : 'undefined'
}

/**
 * Whether `seed` is `<prop> ?? <fallback>` over a prop declared `unknown` or
 * `any` (`props.children ?? 'missing'`, or a destructured `children ??
 * 'missing'`). Such a seed holds whatever the caller passes (markup
 * children, a number), so its type is not the fallback's (#3987). Decided on
 * the TS AST: `props.X` on the props object, or a bare identifier bound by
 * a destructure of the props parameter or of the props object in the body
 * (`const { children } = props`), so a module binding named like a prop is
 * never mistaken for it.
 */
function isNullishOverUntypedProp(seed: ts.Expression | undefined, ctx: AnalyzerContext): boolean {
  const unwrap = (node: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(node)) node = node.expression
    return node
  }
  const expr = seed && unwrap(seed)
  if (!expr || !ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return false
  const left = unwrap(expr.left)
  let param: ParamInfo | undefined
  if (ts.isIdentifier(left) && ctx.propsObjectName === null) {
    param = ctx.propsParams.find(p => !p.isRest && p.name === left.text)
  } else if (ts.isIdentifier(left)) {
    const key = bodyDestructuredPropKey(left.text, ctx)
    if (key !== null) param = propParamByKey(key, ctx)
  } else if (ts.isPropertyAccessExpression(left) && ts.isIdentifier(left.expression) && left.expression.text === ctx.propsObjectName) {
    param = propParamByKey(left.name.text, ctx)
  }
  return param?.type?.kind === 'unknown'
}

/**
 * The prop key `name` reads when it is a component-scope alias of one prop
 * of the props object: a body destructure (`const { children } = props`,
 * `const { children: kids } = props`, with or without a default) or a bare
 * member read, as the shared resolver (`resolveBodyPropAliases`) answers
 * it. Null for a module binding or any other local.
 */
function bodyDestructuredPropKey(name: string, ctx: AnalyzerContext): string | null {
  return resolveBodyPropAliases(ctx.localConstants, ctx.propsObjectName, { requireLiveRewriteSafe: false }).get(name)?.key ?? null
}

/** The declared prop for the caller-facing key `key`: its own entry before a renamed binding's. */
function propParamByKey(key: string, ctx: AnalyzerContext): ParamInfo | undefined {
  return ctx.propsParams.find(p => !p.isRest && p.sourceName === undefined && p.name === key)
    ?? ctx.propsParams.find(p => !p.isRest && (p.sourceName ?? p.name) === key)
}

/**
 * Whether `seed` is a bare read of a prop that is itself named `size` or
 * `length` and whose declared type rules out a number (`props.size` with
 * `size?: string`). The text guess takes that name for a collection's count
 * and types the value a number, which a typed backend cannot compile. A named
 * type keeps the guess: it may be a number alias.
 */
function isNonNumberSizeNamedProp(seed: ts.Node | undefined, ctx: AnalyzerContext): boolean {
  const expr = seed && ts.isExpression(seed) ? unwrapJsxTransparent(seed) : undefined
  if (!expr || !ts.isPropertyAccessExpression(expr) || !isGuardPropRead(expr, ctx)) return false
  const key = expr.name.text
  if (key !== 'size' && key !== 'length') return false
  const type = propParamByKey(key, ctx)?.type
  if (!type || type.kind === 'unknown') return true
  const members = type.kind === 'union' && type.unionTypes ? type.unionTypes : [type]
  return members.every(t => t.kind === 'primitive' && t.primitive !== 'number')
}

/** {@link inferTypeFromValue}, except over a string prop that only looks like a count. */
function inferSeedType(value: string, seed: ts.Node | undefined, ctx: AnalyzerContext): TypeInfo {
  if (isNonNumberSizeNamedProp(seed, ctx)) return { kind: 'unknown', raw: 'unknown' }
  return inferTypeFromValue(value)
}

/**
 * A `createSignal` call's value type: its type argument, else inferred from
 * the initial value. A zero-arg call with a type argument is `T | undefined`
 * (the zero-arg overload's return type), not `T` — a typed backend would
 * otherwise seed the type's zero value (`0`, `""`) where the signal holds
 * `undefined` (#3215).
 */
function signalTypeInfo(callExpr: ts.CallExpression, initialValue: string, ctx: AnalyzerContext): TypeInfo {
  const typeArg = callExpr.typeArguments?.[0]
  if (!typeArg) {
    if (isNullishOverUntypedProp(callExpr.arguments[0], ctx)) return { kind: 'unknown', raw: 'unknown' }
    return inferSeedType(initialValue, callExpr.arguments[0], ctx)
  }
  const type = typeNodeToTypeInfo(typeArg, ctx.sourceFile) ?? { kind: 'unknown', raw: 'unknown' }
  return callExpr.arguments[0] ? type : withUndefined(type)
}

/** `T | undefined`, flattening a union `T` and leaving one that already admits `undefined` as is. */
function withUndefined(type: TypeInfo): TypeInfo {
  const members = type.kind === 'union' && type.unionTypes ? type.unionTypes : [type]
  if (members.some(t => t.kind === 'primitive' && t.primitive === 'undefined')) return type
  if (type.kind === 'unknown') return type
  return {
    kind: 'union',
    raw: `${type.raw} | undefined`,
    unionTypes: [...members, { kind: 'primitive', raw: 'undefined', primitive: 'undefined' }],
  }
}

function collectSignalTupleRef(
  node: ts.VariableDeclaration,
  ctx: AnalyzerContext
): void {
  const name = (node.name as ts.Identifier).text
  const callExpr = node.initializer as ts.CallExpression

  const initialValue = signalInitialValueText(callExpr, ctx)
  const typedInitialValue = callExpr.arguments[0]
    ? callExpr.arguments[0].getText(ctx.sourceFile)
    : undefined

  const type = signalTypeInfo(callExpr, initialValue, ctx)

  ctx.signalTupleRefs.set(name, {
    initialValue,
    typedInitialValue: typedInitialValue !== initialValue ? typedInitialValue : undefined,
    type,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    getter: null,
    setter: null,
    initialFreeIdentifiers: callExpr.arguments[0]
      ? extractFreeIdentifiersFromNode(callExpr.arguments[0])
      : new Set(),
  })
}

function collectSignalFromIndexAccess(
  node: ts.VariableDeclaration,
  match: SignalIndexAccessMatch,
  ctx: AnalyzerContext
): void {
  const varName = (node.name as ts.Identifier).text

  if (match.kind === 'direct') {
    // Pattern A — each declaration is a standalone signal. Pair [0] -> getter
    // or [1] -> setter; the missing half stays null.
    const callExpr = match.callExpr
    const initialValue = signalInitialValueText(callExpr, ctx)
    const typedInitialValue = callExpr.arguments[0]
      ? callExpr.arguments[0].getText(ctx.sourceFile)
      : undefined

    const type = signalTypeInfo(callExpr, initialValue, ctx)

    const loc = getSourceLocation(node, ctx.sourceFile, ctx.filePath)
    const initialFreeIdentifiers = callExpr.arguments[0]
      ? extractFreeIdentifiersFromNode(callExpr.arguments[0])
      : new Set<string>()
    if (match.index === 0) {
      ctx.signals.push({
        getter: varName,
        setter: null,
        initialValue,
        typedInitialValue: typedInitialValue !== initialValue ? typedInitialValue : undefined,
        type,
        loc,
        initialFreeIdentifiers,
      })
    } else {
      // Setter-only access: emission requires a getter name. Synthesize one
      // so the `const [g, s] = createSignal(init)` shape stays valid; the
      // synthesized getter is unreferenced in user code.
      ctx.signals.push({
        getter: `__bf_unused_getter_${ctx.signals.length}`,
        setter: varName,
        initialValue,
        typedInitialValue: typedInitialValue !== initialValue ? typedInitialValue : undefined,
        type,
        loc,
        initialFreeIdentifiers,
      })
    }
    return
  }

  // Pattern C — fold accessor into the pending tuple ref. If the same index
  // is claimed twice, keep the first binding (matches how destructuring
  // would collide at the language level).
  const pending = ctx.signalTupleRefs.get(match.tupleName)
  if (!pending) return
  if (match.index === 0) {
    if (!pending.getter) pending.getter = varName
  } else {
    if (!pending.setter) pending.setter = varName
  }
}

/**
 * Flush resolved signal tuple refs into ctx.signals. Entries without at
 * least one accessor are ignored (no DOM-observable effect) and leave
 * the original `const s = createSignal(...)` line unresolved — callers
 * that care can surface a diagnostic, but silently skipping matches the
 * "compile as if nothing special happened" contract for orphan refs.
 */
function flushPendingSignalTuples(ctx: AnalyzerContext): void {
  for (const pending of ctx.signalTupleRefs.values()) {
    if (!pending.getter && !pending.setter) continue
    ctx.signals.push({
      getter: pending.getter ?? `__bf_unused_getter_${ctx.signals.length}`,
      setter: pending.setter,
      initialValue: pending.initialValue,
      typedInitialValue: pending.typedInitialValue,
      type: pending.type,
      loc: pending.loc,
      initialFreeIdentifiers: pending.initialFreeIdentifiers,
    })
  }
  ctx.signalTupleRefs.clear()
}

// =============================================================================
// Memo Detection & Collection
// =============================================================================

function isMemoDeclaration(node: ts.VariableDeclaration, ctx: AnalyzerContext): boolean {
  if (!ts.isIdentifier(node.name)) return false
  if (!node.initializer || !ts.isCallExpression(node.initializer)) return false
  return resolvePrimitiveKind(node.initializer, ctx) === 'memo'
}

/**
 * Does the memo arrow's effective body resolve to a template literal? Mirrors
 * the Go adapter's former `isTemplateLiteralMemo` (which re-parsed `computation`
 * with `ts.createSourceFile`) but runs on the real arrow node at analysis time:
 * unwrap parens, descend a block body to its first `return`, and check for a
 * template expression / no-substitution template literal.
 */
function memoBodyIsTemplateLiteral(memoArrow: ts.Expression | undefined): boolean {
  let node: ts.Node | undefined = memoArrow
  while (node && ts.isParenthesizedExpression(node)) node = node.expression
  if (!node || (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node))) return false
  let body: ts.Node = node.body
  while (ts.isParenthesizedExpression(body)) body = body.expression
  if (ts.isBlock(body)) {
    const ret = body.statements.find(ts.isReturnStatement)
    if (!ret || !ret.expression) return false
    body = ret.expression
    while (ts.isParenthesizedExpression(body)) body = body.expression
  }
  return ts.isTemplateExpression(body) || ts.isNoSubstitutionTemplateLiteral(body)
}

/**
 * Whether a callback's body means the same outside the callback. An arrow
 * binds nothing of its own. A `function` expression binds its name (when it
 * has one), `arguments` and `this`, so its body only means the same when it
 * is anonymous and reads neither; the bodies of nested non-arrow functions,
 * methods and class members bind their own and are not searched, but their
 * computed names and a class's `extends` clause are.
 */
function isFunctionScopeFree(fn: ts.ArrowFunction | ts.FunctionExpression): boolean {
  if (ts.isArrowFunction(fn)) return true
  if (fn.name) return false
  let bound = false
  const visit = (node: ts.Node): void => {
    if (bound) return
    if (node.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(node) && node.text === 'arguments')) {
      bound = true
      return
    }
    // A nested function or class body binds its own `this` / `arguments`,
    // but a computed member name and a class's `extends` clause are
    // evaluated in the enclosing scope, so those are still searched.
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return
    if (ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node) ||
        ts.isPropertyDeclaration(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression)
      return
    }
    if (ts.isClassLike(node)) {
      node.heritageClauses?.forEach(visit)
      node.members.forEach(visit)
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(fn.body, visit)
  return !bound
}

/**
 * Whether calling the callback yields its body's value in the callback's
 * absence: not async (a Promise), not a generator (an iterator), and not
 * bound to its own scope (`isFunctionScopeFree`).
 */
function isValueReturningCallback(fn: ts.ArrowFunction | ts.FunctionExpression): boolean {
  if (ts.isFunctionExpression(fn) && fn.asteriskToken) return false
  if (fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) return false
  return isFunctionScopeFree(fn)
}

/**
 * The expression a memo's callback evaluates to, as the analyzer reads it from
 * the callback node (#3510). A zero-parameter arrow or `function` expression
 * yields its body: the expression body, or the operand of a block that is a
 * single `return`. Any other block (and any other callback: async, generator,
 * a parameter, a function reference, a `function` expression whose body needs
 * its own scope) yields a call of the whole callback, so a consumer that
 * substitutes the memo's value never sees an uncalled function or a body
 * detached from its bindings.
 */
function memoBodyNode(callback: ts.Expression): { node: ts.Node; call: boolean } {
  let fn: ts.Expression = callback
  while (ts.isParenthesizedExpression(fn)) fn = fn.expression
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return { node: callback, call: true }
  if (fn.parameters.length > 0 || !isValueReturningCallback(fn)) return { node: callback, call: true }
  if (!ts.isBlock(fn.body)) return { node: fn.body, call: false }
  const [only] = fn.body.statements
  if (fn.body.statements.length === 1 && ts.isReturnStatement(only) && only.expression) {
    return { node: only.expression, call: false }
  }
  return { node: callback, call: true }
}

/**
 * The memo body as structured trees (#2040, #3510): `parsed` for an
 * expression body, `parsedBlock` for a block body. See the field docs on
 * `MemoInfo`.
 */
function memoStructuredBody(
  callback: ts.Expression | undefined,
  ctx: AnalyzerContext,
): Pick<MemoInfo, 'parsed' | 'parsedBlock' | 'parsedBlockComplete' | 'unparsedValue' | 'evaluatedFreeIdentifiers'> {
  // Structured parse of the arrow BODY, so adapters can shape-match the memo
  // on a tree instead of re-parsing `computation`. Parse from the type-STRIPPED
  // body (`ctx.getJS`, same source as `computation`) — `getText` would keep
  // TypeScript-only syntax (`as T`, `!`, `satisfies`) that `parseExpression`
  // rejects, leaving `parsed` undefined for typed bodies that the stripped
  // `computation` would match. Expression bodies only — block bodies
  // (`() => { … }`, `function () { … }`) and unsupported shapes leave
  // `parsed` undefined here (the block fold sets it later). Parens around the
  // callback are unwrapped (#3510).
  let memoFn: ts.Node | undefined = callback
  while (memoFn && ts.isParenthesizedExpression(memoFn)) memoFn = memoFn.expression
  // A parameter binds names the body reads (`(label = 'inner') => label`),
  // which a tree of the body alone would read as component scope (#3523).
  if (memoFn && ((!ts.isArrowFunction(memoFn) && !ts.isFunctionExpression(memoFn)) || memoFn.parameters.length > 0 || !isValueReturningCallback(memoFn))) {
    memoFn = undefined
  }
  const parsedBody =
    memoFn && !ts.isBlock(memoFn.body)
      ? parseExpression(ctx.getJS(memoFn.body))
      : undefined
  // `object-literal` is excluded alongside `unsupported`: an object-returning
  // memo (`() => ({ … })`) isn't lowered from the parsed tree yet, so leaving
  // `parsed` undefined keeps the adapter on its existing object-memo lowering
  // (byte-identical; flipped in a later Roadmap A unit).
  const parsed =
    parsedBody && parsedBody.kind !== 'unsupported' && parsedBody.kind !== 'object-literal'
      ? parsedBody
      : undefined

  // Block-bodied memos: carry the statements (tolerant — unparseable ones are
  // omitted) so adapters can pattern-match block shapes (e.g. a guard-and-
  // return-const memo) without re-parsing `computation`.
  const blockBody = memoFn && ts.isBlock(memoFn.body) ? memoFn.body : undefined
  const parsedBlock = blockBody
    ? parseBlockBodyTolerant(blockBody, ctx.sourceFile, node => ctx.getJS(node))
    : undefined
  // `parseBlockBodyTolerant` runs `parseStatement` once per source statement and
  // pushes only the non-null results, so equal lengths mean every statement was
  // represented — nothing silently omitted (see `MemoInfo.parsedBlockComplete`).
  const parsedBlockComplete =
    parsedBlock && blockBody ? parsedBlock.length === blockBody.statements.length : undefined
  const unparsedValue = memoUnparsedValue(parsedBody, blockBody, ctx)
  const evaluatedFreeIdentifiers = callback ? extractEvaluatedFreeIdentifiers(callback) : undefined
  return { parsed, parsedBlock, parsedBlockComplete, ...(unparsedValue && { unparsedValue }), ...(evaluatedFreeIdentifiers && { evaluatedFreeIdentifiers }) }
}

/**
 * `MemoInfo.unparsedValue`: the parse of the value a memo returns that
 * `parsed` leaves out. An expression body that is an object literal, or an
 * operator no template lowers (`unsupported` with an `operator`); a block
 * body that is a single `return` of such an operator, which the tolerant
 * block parse drops. Any other block is left out: what its other statements
 * do is not modelled here.
 */
function memoUnparsedValue(parsedBody: ParsedExpr | undefined, blockBody: ts.Block | undefined, ctx: AnalyzerContext): ParsedExpr | undefined {
  if (parsedBody) return parsedBody.kind === 'object-literal' || (parsedBody.kind === 'unsupported' && parsedBody.operator) ? parsedBody : undefined
  const only = blockBody?.statements.length === 1 ? blockBody.statements[0] : undefined
  if (!only || !ts.isReturnStatement(only) || !only.expression) return undefined
  const returned = parseExpression(ctx.getJS(only.expression))
  return returned.kind === 'unsupported' && returned.operator ? returned : undefined
}

/**
 * `MemoInfo.bodyExpr` / `bodyExprIsCall` from the callback's body node
 * (#3510).
 */
function memoBodyFields(
  body: { node: ts.Node; call: boolean },
  ctx: AnalyzerContext,
): Pick<MemoInfo, 'bodyExpr' | 'bodyExprIsCall'> {
  return { bodyExpr: asMemoBodyExpr(ctx.getJS(body.node), body.call), bodyExprIsCall: body.call || undefined }
}

function asMemoBodyExpr(text: string, call: boolean): string {
  return call ? `(${text})()` : text
}

/**
 * `MemoInfo.templateBodyExpr`: the memo twin of the signal
 * `templateInitialValue` rewrite (#2265). A memo body referencing a bare
 * destructured prop (`createMemo(() => value * 10)` with
 * `{ value }: { value: number }`) is inlined into the CSR `template:` arrow
 * by `buildSignalMemoEnv`, and that arrow runs at module scope — it is not a
 * closure over `initXxx`'s `const value = _p.value` extraction, so the bare
 * ref must become `_p.value` (adapter-tests scope-gate, #2468 sweep).
 */
function deferMemoTemplateBody(memo: MemoInfo, body: { node: ts.Node; call: boolean }, ctx: AnalyzerContext): void {
  deferTemplatePropRead(ctx.getJS(body.node), body.node, ctx, text => {
    memo.templateBodyExpr = text === undefined ? undefined : asMemoBodyExpr(text, body.call)
  })
}

function collectMemo(node: ts.VariableDeclaration, ctx: AnalyzerContext): void {
  const name = (node.name as ts.Identifier).text
  const callExpr = node.initializer as ts.CallExpression
  const computation = callExpr.arguments[0] ? ctx.getJS(callExpr.arguments[0]) : ''
  const typedComputation = callExpr.arguments[0] ? callExpr.arguments[0].getText(ctx.sourceFile) : undefined
  const body = callExpr.arguments[0] ? memoBodyNode(callExpr.arguments[0]) : undefined

  // Extract dependencies from computation
  const deps = extractDependencies(computation, ctx)

  // Try to infer type. Prefer the explicit `<T>` type argument when
  // present; otherwise fall back to the same value-shape inference
  // signals use (`inferTypeFromValue` handles `.length`, `.some(...)`,
  // `.every(...)`, etc.). Without this, `createMemo(() =>
  // todos().filter(...).length)` ends up as `unknown` and the Go
  // adapter renders the field as `interface{}`, even though the
  // expression is clearly a number.
  let type: TypeInfo = { kind: 'unknown', raw: 'unknown' }
  let blockTyped = false
  if (callExpr.typeArguments && callExpr.typeArguments.length > 0) {
    type = typeNodeToTypeInfo(callExpr.typeArguments[0], ctx.sourceFile) ?? type
  } else {
    // The memo computation is a function; the type we want is the body's,
    // not the function itself, so `inferTypeFromValue` sees the body text
    // (a block body reads as `object`, which the checker upgrade below
    // refines).
    const fn = callExpr.arguments[0]
    if (fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) {
      type = inferSeedType(ctx.getJS(fn.body).trim(), fn.body, ctx)
      blockTyped = ts.isBlock(fn.body)
    }
  }

  // When the syntactic heuristic above can't resolve a precise type
  // (`object`/`unknown` — e.g. a local-function call or a ternary of typed
  // arrays), ask the type checker for the memo body's actual type. This is
  // what lets the Go adapter emit `[][]CalendarDay` / `[]string` / `bool`
  // instead of `map[string]interface{}` / `bool` placeholders (#1968), so a
  // typed backend can populate the SSR data. Only upgrades imprecise results —
  // already-precise syntactic types are left untouched.
  if (
    ctx.checker &&
    (type.kind === 'unknown' || type.kind === 'object') &&
    callExpr.arguments[0] &&
    (ts.isArrowFunction(callExpr.arguments[0]) || ts.isFunctionExpression(callExpr.arguments[0]))
  ) {
    const fnType = ctx.checker.getTypeAtLocation(callExpr.arguments[0])
    const sig = fnType.getCallSignatures()[0]
    if (sig) {
      const inferred = tsTypeToTypeInfo(ctx.checker.getReturnTypeOfSignature(sig), ctx.checker)
      if (inferred && inferred.kind !== 'unknown') {
        type = inferred
        blockTyped = false
      }
    }
  }

  const { parsed, parsedBlock, parsedBlockComplete, ...readFacts } = memoStructuredBody(callExpr.arguments[0], ctx)

  const bodyFields = body ? memoBodyFields(body, ctx) : {}

  const memo: MemoInfo = {
    name,
    computation,
    ...bodyFields,
    parsedBlock,
    parsedBlockComplete,
    typedComputation: typedComputation !== computation ? typedComputation : undefined,
    parsed,
    ...readFacts,
    bodyIsTemplateLiteral: memoBodyIsTemplateLiteral(callExpr.arguments[0]),
    type,
    deps,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    computationFreeIdentifiers: callExpr.arguments[0]
      ? extractFreeIdentifiersFromNode(callExpr.arguments[0])
      : new Set(),
    valueUses: classifyValueUses(callExpr.arguments[0]),
  }
  ctx.memos.push(memo)
  if (body) deferMemoTemplateBody(memo, body, ctx)
  markBlockMemo(memo, blockTyped, body?.node, ctx)
}

/** Record what `foldBlockMemos` needs to know about a block memo (#3523). */
function markBlockMemo(memo: MemoInfo, blockTyped: boolean, bodyNode: ts.Node | undefined, ctx: AnalyzerContext): void {
  if (blockTyped) blockTextTypedMemos.add(memo)
  if (bodyNode && containsClientDirective(bodyNode, ctx.sourceFile)) clientDirectiveMemos.add(memo)
}

/**
 * Whether a `/* @client *​/` directive comment precedes any node inside
 * `root` (`return /* @client *​/ d.toLocaleDateString(…)`). A block memo
 * carrying one is left unfolded, so it stays client-only (#3523).
 */
function containsClientDirective(root: ts.Node, sourceFile: ts.SourceFile): boolean {
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    const trivia = sourceFile.text.slice(node.pos, node.getStart(sourceFile))
    BLOCK_COMMENT_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = BLOCK_COMMENT_RE.exec(trivia)) !== null) {
      if (CLIENT_DIRECTIVE_INTERIOR_RE.test(m[1])) found = true
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(root, visit)
  return found
}

/** Block memos that carry a `/* @client *​/` directive and so are not folded. */
const clientDirectiveMemos = new WeakSet<MemoInfo>()

/**
 * A block memo's type from its fold (#3523): the block's text read as
 * `object`, but its value is the fold. A returned object literal stays
 * `object`. A logical fold (`k ?? false`) is `unknown`: its value can be
 * either side, while the text heuristic would read the fallback's type.
 */
function foldType(expr: ParsedExpr): TypeInfo {
  if (expr.kind === 'object-literal') return { kind: 'object', raw: 'object' }
  if (expr.kind === 'logical') return { kind: 'unknown', raw: 'unknown' }
  return inferTypeFromValue(stringifyParsedExpr(expr))
}

/**
 * Memos whose type was read off a block body's text, where `{` reads as an
 * object. Their type is re-inferred from the block's fold (#3523).
 */
const blockTextTypedMemos = new WeakSet<MemoInfo>()

// =============================================================================
// Effect Detection & Collection
// =============================================================================

function isEffectCall(node: ts.Expression, ctx: AnalyzerContext): boolean {
  if (!ts.isCallExpression(node)) return false
  return resolvePrimitiveKind(node, ctx) === 'effect'
}

/**
 * Detects the "disposer capture" pattern: `const dispose = createEffect(...)`.
 * Solid users commonly bind the effect's disposer so they can tear the effect
 * down explicitly (e.g., on route change). Prior to this helper the
 * declaration fell through to `collectConstant`, which preserved the raw
 * `createEffect(...)` call in the SSR template — a render-time crash.
 */
function isEffectDisposerCapture(
  node: ts.VariableDeclaration,
  ctx: AnalyzerContext
): boolean {
  if (!ts.isIdentifier(node.name)) return false
  if (!node.initializer || !ts.isCallExpression(node.initializer)) return false
  return resolvePrimitiveKind(node.initializer, ctx) === 'effect'
}

function collectEffect(
  node: ts.CallExpression,
  ctx: AnalyzerContext,
  captureName?: string
): void {
  const body = node.arguments[0] ? ctx.getJS(node.arguments[0]) : ''
  const deps = extractDependencies(body, ctx)

  ctx.effects.push({
    body,
    deps,
    captureName,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  })
}

// =============================================================================
// onMount Detection & Collection
// =============================================================================

function isOnMountCall(node: ts.Expression, ctx: AnalyzerContext): boolean {
  if (!ts.isCallExpression(node)) return false
  return resolvePrimitiveKind(node, ctx) === 'onMount'
}

function collectOnMount(node: ts.CallExpression, ctx: AnalyzerContext): void {
  const body = node.arguments[0] ? ctx.getJS(node.arguments[0]) : ''

  ctx.onMounts.push({
    body,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  })
}

// =============================================================================
// Top-level Init Statements (#930)
// =============================================================================

/**
 * Collect a top-level imperative statement from the component body. These
 * are statements like `if (typeof window !== 'undefined') { window.addEventListener(...) }`
 * or `console.log('init')` that aren't captured by any specialized bucket
 * (signals, memos, effects, onMount, JSX returns, conditional returns).
 *
 * The statement is preserved verbatim (with TypeScript types stripped) and
 * emitted into the component's init function in source order, after signal
 * and memo declarations. This fixes silent data loss where the compiler
 * previously threw these statements away. See #930 (bug-2).
 */
function collectInitStatement(node: ts.Statement, ctx: AnalyzerContext): void {
  const body = ctx.getJS(node)
  const writes = collectStatementWrites(node)
  ctx.initStatements.push({
    body,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    freeIdentifiers: extractFreeIdentifiersFromNode(node),
    assignedIdentifiers: writes.assigned,
    mutatedIdentifiers: new Set(writes.mutated.keys()),
    mutatedMembers: writes.mutated,
    deeplyMutatedIdentifiers: writes.deep,
    // Init statements run inside the component's init function, so they
    // belong to `init` scope. Phase is conservatively `hydrate` (run-once
    // at hydration). relocate() can refine this when consuming the field.
    origin: { phase: 'hydrate', scope: 'init', effect: 'pure' },
    // ASI hazard: a statement starting with one of `(`, `[`, `\``, `+`,
    // `-`, `/` can be fused with the previous expression by the parser.
    // Tracking this in IR so emit can prepend `;` is the structural
    // closure for the leading-`;` failure mode documented in #1138.
    needsLeadingSemi: leadsWithAsiHazard(body),
  })
}

/**
 * Detect characters that — at the start of a JS statement — invite
 * automatic-semicolon-insertion fusion with the previous expression.
 * The parser interprets:
 *   - `(` / `[` as call / index continuation
 *   - `` ` `` as a tagged template
 *   - `+` / `-` as binary operator continuation
 *   - `/` as division (or a regex follow-up)
 * Whitespace at the start is ignored when scanning for the first
 * non-space character.
 */
function leadsWithAsiHazard(body: string): boolean {
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') continue
    return c === '(' || c === '[' || c === '`' || c === '+' || c === '-' || c === '/'
  }
  return false
}

/**
 * What a top-level statement writes when it runs: the bindings it assigns
 * and the objects it changes in place. One walk answers both, with the same
 * two rules:
 *
 *   - **Lexical scope.** A name the statement binds itself (a `for` head's
 *     variable, a block's `let` / `const`, a callback's parameter) is that
 *     binding, for exactly the scope it is declared in, and a write to it
 *     is not a write to the component's binding of the same name
 *     (`walkWithScope`). Outside that scope the name is the component's
 *     again.
 *   - **When it runs.** A write inside a function literal runs when the
 *     function is called (an event listener, a timer callback), not with
 *     the statement, unless the statement runs that function where it
 *     stands (an IIFE, `xs.forEach(x => out.push(x))`; `runsInPlace`).
 */
interface StatementWrites {
  /**
   * Identifiers on the left-hand side of an assignment (simple `=`,
   * compound `+=` / `-=` / etc., `++` / `--`, a destructuring assignment,
   * a `for (x of …)` head). They must resolve to a real declaration at emit
   * time: writing to an undeclared name throws a ReferenceError in ESM
   * strict mode (BF052).
   */
  assigned: Set<string>
  /** See {@link InitStatementInfo.mutatedMembers}. */
  mutated: Map<string, Set<string> | null>
  /** See {@link InitStatementInfo.deeplyMutatedIdentifiers}. */
  deep: Set<string>
}

function collectStatementWrites(statement: ts.Node): StatementWrites {
  const writes: StatementWrites = { assigned: new Set(), mutated: new Map(), deep: new Set() }
  walkWithScope(statement, (id, _parent, shadowed, _isShadowed, scopeOf) => {
    if (shadowed || isNonReferenceIdentifierPosition(id) || !runsInPlace(id, statement)) return
    if (isAssignmentTargetIdentifier(id)) {
      writes.assigned.add(id.text)
      return
    }
    const write = inPlaceWriteRootedAt(id, scopeOf)
    if (!write) return
    const known = writes.mutated.get(id.text)
    if (write.member === null || known === null) writes.mutated.set(id.text, null)
    else writes.mutated.set(id.text, (known ?? new Set<string>()).add(write.member))
    if (write.deep) writes.deep.add(id.text)
  })
  return writes
}

// `StatementWrites.mutated` (`collectStatementWrites`) holds the identifiers a
// statement mutates IN PLACE — a property/element
// write (`config[k] = …`, `config.a.b += 1`), an `Object.assign(config, …)`
// call, or a call to a known mutating method on the receiver
// (`items.push(...)`) — as opposed to `StatementWrites.assigned`,
// which only tracks reassignment of the BINDING itself (#2910).
//
// This distinction matters because `expandDynamicPropValue` /
// `expandConstantForReactivity` (`ir-to-client-js/prop-handling.ts`) inline
// a `localConstants` entry's DECLARATION-TIME initializer text wherever the
// bare identifier is referenced. A `const config = {}` later populated by
// `for (const s of series) config[s.key] = {...}` never reassigns `config`
// itself — `StatementWrites.assigned` (correctly) reports no
// assigned identifiers, since `config[s.key] = …` doesn't create an
// implicit global — but the compiler must still know `config`'s value is
// no longer just `{}` by the time this statement has run, so a consumer
// that inlines the stale literal (instead of referencing the live `config`
// binding) silently drops everything the mutation was supposed to do. See
// `ConstantInfo.mutatedAfterDeclaration` for where this is consumed.

/**
 * The identifier a (possibly chained) member/element-access/parenthesized/
 * non-null-asserted expression is ultimately rooted at (`a.b.c`, `a?.b[0]`,
 * `(a!).b` all resolve to `a`), or `null` when the root isn't a bare
 * identifier (e.g. a call result). Shared with `isArrayExprDirectPropRef` (`jsx-to-ir.ts`, #3044 pullfrog
 * review) — the same "walk a member chain to its root" question, structural
 * and side-effect-free, so one implementation serves both instead of a
 * second inline while-loop reinventing it with narrower node coverage.
 */
export function rootIdentifierOf(expr: ts.Expression): string | null {
  let current: ts.Expression = expr
  while (true) {
    if (ts.isIdentifier(current)) return current.text
    if (ts.isParenthesizedExpression(current)) { current = current.expression; continue }
    if (ts.isNonNullExpression(current)) { current = current.expression; continue }
    if (ts.isPropertyAccessExpression(current)) { current = current.expression; continue }
    if (ts.isElementAccessExpression(current)) { current = current.expression; continue }
    return null
  }
}

// =============================================================================
// Import Collection
// =============================================================================

// Symbols exported from @barefootjs/client (the user-facing surface).
// Reactive primitives are DOM-free. The context/portal entries here are
// type-level shims — their implementations live in @barefootjs/client/runtime
// and are emitted by the compiler for 'use client' components.
//
// The compiler re-points a recognised import at `@barefootjs/client/runtime`
// in client JS, and at the Hono SSR shim on the server, so every name here
// must exist on both. `client-exports-contract.test.ts` (adapter-hono) pins
// this set against both, and against the root entry's own exports (#3217).
export const CLIENT_EXPORTS: ReadonlySet<string> = new Set([
  'createSignal', 'createEffect', 'createDisposableEffect', 'createMemo',
  'createRoot', 'onCleanup', 'onMount', 'untrack', 'batch', 'splitProps',
  'forwardProps', 'unwrap', '__slot',
  'createContext', 'useContext', 'provideContext',
  'createPortal', 'isSSRPortal', 'findSiblingSlot',
  // Request-scoped environment signal factory (router v0.5) — `createSignal`-
  // shaped, recognised structurally (#2057) so its getter is just a signal
  // getter; the compiler lowers the reader value per adapter via the signal's
  // `envReader` key, with no `searchParams`-name allow-list.
  'createSearchParams',
  // Async layer 0 (spec/async.md §7): `http` descriptors and `HttpError`
  // (#3161), and `createQuery` (#3165) / `createMutation` (#3210),
  // recognised structurally as factory signals.
  'http', 'HttpError', 'createQuery', 'createMutation',
  // Pure URL-query builder (#2042) — the functional counterpart to
  // `searchParams`. Runs natively on the client; SSR adapters lower a
  // `queryHref(base, { … })` call to their query helper (go-template: `bf_query`).
  'queryHref',
  // Pure date formatter (#2324), demoted to compiler ABI in #3089: it is
  // still a REAL (now `@internal`) export — the lowering TARGET the
  // `.toLocaleDateString()` sugar rewrites to, and the emitted client JS's
  // own import — so it stays in this set to keep `WRONG_PACKAGE_IMPORT`'s
  // "is this actually exported" check truthful (same reasoning as
  // `forwardProps`/`unwrap` above, also `@internal` and also still listed).
  // An AUTHORED call is refused separately and more specifically by
  // `format-date-refusal.ts`'s BF056, which fires regardless of this entry.
  'formatDate',
  // Compile-away JSX built-ins (#1915) — importing them is what scopes the
  // compiler's `<Async>` / `<Region>` recognition; the import is elided on emit.
  'Async', 'Region',
])

/**
 * Collect names introduced by TypeScript ambient declarations at module
 * scope into `ctx.ambientGlobals`. Handles:
 *   - `declare var X: T` / `declare let X: T` / `declare const X: T`
 *   - `declare function fn(): T`
 *   - `declare global { var X; let Y; const Z; function fn() }`
 *
 * These declarations have no runtime emission — the author is asserting
 * that the binding exists at runtime (e.g., set up by another script tag,
 * a build-time inject, or a sibling `.d.ts`). For BF052 the only thing
 * that matters is whether the name is "in scope" from the compiler's
 * point of view; ambient declarations satisfy that.
 *
 * Type-only inner statements (`type`, `interface`) inside `declare global`
 * are skipped — they never produce a value binding to write to.
 */
function collectAmbientGlobals(node: ts.Node, ctx: AnalyzerContext): void {
  // `declare var X` / `declare let X` / `declare const X` at top level
  if (ts.isVariableStatement(node)) {
    const isDeclare = node.modifiers?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword) ?? false
    if (!isDeclare) return
    for (const decl of node.declarationList.declarations) {
      if (ts.isIdentifier(decl.name)) ctx.ambientGlobals.add(decl.name.text)
    }
    return
  }

  // `declare function fn()` at top level
  if (ts.isFunctionDeclaration(node) && node.name) {
    const isDeclare = node.modifiers?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword) ?? false
    if (isDeclare) ctx.ambientGlobals.add(node.name.text)
    return
  }

  // `declare global { ... }` — recurse into the module block
  if (ts.isModuleDeclaration(node)) {
    const isGlobalAugmentation = (node.flags & ts.NodeFlags.GlobalAugmentation) !== 0
    if (!isGlobalAugmentation) return
    if (!node.body || !ts.isModuleBlock(node.body)) return
    for (const inner of node.body.statements) {
      if (ts.isVariableStatement(inner)) {
        for (const decl of inner.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) ctx.ambientGlobals.add(decl.name.text)
        }
      } else if (ts.isFunctionDeclaration(inner) && inner.name) {
        ctx.ambientGlobals.add(inner.name.text)
      }
      // type / interface statements introduce no value binding — skip.
    }
  }
}

function collectImport(node: ts.ImportDeclaration, ctx: AnalyzerContext): void {
  const source = (node.moduleSpecifier as ts.StringLiteral).text
  const specifiers: ImportSpecifier[] = []
  const isTypeOnly = !!node.importClause?.isTypeOnly
  const loc = getSourceLocation(node, ctx.sourceFile, ctx.filePath)

  // Diagnostic: wrong package for specific imports
  if (source === '@barefootjs/client' && !isTypeOnly && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
    const wrongImports: string[] = []
    for (const element of node.importClause.namedBindings.elements) {
      const name = element.propertyName?.text ?? element.name.text
      if (!element.isTypeOnly && !CLIENT_EXPORTS.has(name)) {
        wrongImports.push(name)
      }
    }
    if (wrongImports.length > 0) {
      ctx.errors.push(createError(ErrorCodes.WRONG_PACKAGE_IMPORT, loc, {
        severity: 'error',
        message: `'${wrongImports.join("', '")}' is not exported from '@barefootjs/client'.`,
        suggestion: {
          message: `These identifiers belong to the compiler-emitted runtime and are not meant to be imported by user code. Remove the import and let the compiler generate it.`,
        },
      }))
    }
  }

  if (node.importClause) {
    // Default import
    if (node.importClause.name) {
      specifiers.push({
        name: node.importClause.name.text,
        alias: null,
        isDefault: true,
        isNamespace: false,
      })
    }

    // Named imports
    if (node.importClause.namedBindings) {
      if (ts.isNamedImports(node.importClause.namedBindings)) {
        for (const element of node.importClause.namedBindings.elements) {
          specifiers.push({
            name: element.propertyName?.text ?? element.name.text,
            alias: element.propertyName ? element.name.text : null,
            isDefault: false,
            isNamespace: false,
            // Per-specifier `import { type Foo }` — no value binding (#1915).
            isTypeOnly: element.isTypeOnly,
          })
        }
      }
      // Namespace import
      if (ts.isNamespaceImport(node.importClause.namedBindings)) {
        specifiers.push({
          name: node.importClause.namedBindings.name.text,
          alias: null,
          isDefault: false,
          isNamespace: true,
        })
      }
    }
  }

  ctx.imports.push({
    source,
    specifiers,
    isTypeOnly,
    loc,
  })
}

// =============================================================================
// Type Definition Collection
// =============================================================================

function collectInterfaceDefinition(
  node: ts.InterfaceDeclaration,
  ctx: AnalyzerContext
): void {
  ctx.typeDefinitions.push({
    kind: 'interface',
    name: node.name.text,
    definition: node.getText(ctx.sourceFile),
    properties: membersToProperties(node.members, ctx.sourceFile),
    ...inheritsField(interfaceBaseTypes(node, ctx.sourceFile), 'extends'),
    ...definitionOpenMembers(node, node.members),
    ...callSignaturesField(node.members),
    ...(node.typeParameters?.length ? { generic: true } : {}),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  })
}

/** The `extends` list of an interface as named `TypeInfo`s, in source order. */
function interfaceBaseTypes(node: ts.InterfaceDeclaration, sourceFile: ts.SourceFile): TypeInfo[] {
  const bases: TypeInfo[] = []
  for (const clause of node.heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue
    for (const base of clause.types) bases.push({ kind: 'interface', raw: base.getText(sourceFile) })
  }
  return bases
}

/**
 * The constituents of an alias that inherits members: each leaf arm of an
 * intersection (`intersectionConstituents`), or the referenced type of a plain
 * alias (`type Props = Base`). Empty for every other alias (object literal,
 * union, primitive, ...).
 */
function aliasInheritedTypes(type: ts.TypeNode, sourceFile: ts.SourceFile): TypeInfo[] {
  const inner = unwrapParenthesizedType(type)
  return ts.isTypeReferenceNode(inner) ? [constituentTypeInfo(inner, sourceFile)] : intersectionConstituents(inner, sourceFile)
}

function inheritsField(types: TypeInfo[], inheritance: 'extends' | 'intersection'): { inherits?: TypeInfo[]; inheritance?: 'extends' | 'intersection' } {
  return types.length > 0 ? { inherits: types, inheritance } : {}
}

/** `TypeDefinition.openMembers` for a declaration with type parameters or a non-property member. */
function definitionOpenMembers(
  node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration,
  members: ts.NodeArray<ts.TypeElement> | null,
): { openMembers?: true } {
  if (node.typeParameters?.length) return { openMembers: true }
  return members ? openMembersField(members) : {}
}

function collectTypeAliasDefinition(
  node: ts.TypeAliasDeclaration,
  ctx: AnalyzerContext
): void {
  // Only object-type aliases carry structured fields; other aliases
  // (string-literal unions, etc.) have no field set to record.
  const literalMembers = typeLiteralMembers(node.type)
  const properties = literalMembers ? membersToProperties(literalMembers, ctx.sourceFile) : undefined
  const stringLiteralUnion = stringLiteralMembers(node.type)
  ctx.typeDefinitions.push({
    kind: 'type',
    name: node.name.text,
    definition: node.getText(ctx.sourceFile),
    properties,
    ...(literalMembers ? callSignaturesField(literalMembers) : { aliasType: typeNodeToTypeInfo(node.type, ctx.sourceFile) ?? undefined }),
    ...(node.typeParameters?.length ? { generic: true } : {}),
    ...inheritsField(aliasInheritedTypes(node.type, ctx.sourceFile), 'intersection'),
    ...(stringLiteralUnion ? { stringLiteralUnion } : {}),
    ...definitionOpenMembers(node, literalMembers),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  })
}

/**
 * The values of a type that is a string literal or a union of string
 * literals only, or `undefined` for any other type.
 */
function stringLiteralMembers(type: ts.TypeNode): string[] | undefined {
  if (ts.isParenthesizedTypeNode(type)) return stringLiteralMembers(type.type)
  if (ts.isLiteralTypeNode(type)) return ts.isStringLiteral(type.literal) ? [type.literal.text] : undefined
  if (!ts.isUnionTypeNode(type)) return undefined
  const values: string[] = []
  for (const member of type.types) {
    const nested = stringLiteralMembers(member)
    if (!nested) return undefined
    values.push(...nested)
  }
  return values
}

// =============================================================================
// Function Collection
// =============================================================================

/**
 * Extract a single JSX return expression from a function body.
 * Returns null if the body has multiple returns, conditional returns, or no JSX return.
 */
function extractSingleJsxReturn(
  body: ts.Block
): ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment | null {
  let jsxReturn: ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment | null = null
  let returnCount = 0

  function visit(node: ts.Node): void {
    // Don't descend into nested functions/arrows
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return
    if (ts.isReturnStatement(node)) {
      returnCount++
      if (node.expression) {
        const expr = unwrapJsxTransparent(node.expression)
        if (ts.isJsxElement(expr) || ts.isJsxSelfClosingElement(expr) || ts.isJsxFragment(expr)) {
          jsxReturn = expr
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(body, visit)

  // Only inline functions with exactly one return statement
  if (returnCount !== 1) return null
  return jsxReturn
}

export type JsxReturnNode = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment

/**
 * The branch structure extracted from a multi-return JSX body — an if/else-if
 * chain or a `switch`. Shared by the helper-function fold and (Stage 2 of
 * `spec/callback-fidelity.md`) the `.map()` callback-body fold.
 */
export interface MultiReturnJsxBranches {
  branches: Array<{
    condition: ts.Expression
    jsxReturn: JsxReturnNode | null
    /**
     * For a `switch` with fallthrough (`case 'a': case 'b': return X`), the
     * additional case expressions that share this branch's return. The fold
     * OR-joins them with `condition` into `disc === a || disc === b`. Only set
     * on switch-sourced branches.
     */
    extraCaseConditions?: ts.Expression[]
  }>
  fallback: JsxReturnNode | null
  switchDiscriminant?: ts.Expression
  /**
   * Leading `const` / `let` declarations before the branches, collected only
   * when the caller passes `allowPreamble` (the `.map()` body fold — Stage 2 of
   * `spec/callback-fidelity.md`). A JS-runtime adapter folds them into a
   * per-iteration preamble; a DSL adapter can't carry a loop-local into a
   * conditional branch template, so the `.map()` lowering refuses (BF021 +
   * `/* @client *\/`) rather than render wrong output. Empty for the
   * helper-function inliner, which passes no `allowPreamble` and still bails on
   * any variable statement.
   */
  preamble?: ts.VariableStatement[]
}

/**
 * A leading-`const` preamble is only safe to fold when every branch (and the
 * fallback) returns real JSX. If any returns `null`, the loop item can be null
 * and the compiler routes the loop through the anchored conditional-item
 * runtime (`mapArrayAnchored`), where a preamble local computed before the
 * conditional interacts badly with the per-item hydration anchor — observed as
 * a keyed-reactivity break on a real component (the pivot-table demo, whose
 * `.map()` body is `const f = …; if (!f) return null; return <div key={fid}>`
 * and which carries a workaround note about exactly this compiler behavior).
 * When unsafe, bail so the body falls through to the single-return path
 * unchanged. Stage 2 of `spec/callback-fidelity.md`.
 */
function preambleUnsafe(
  preamble: ts.VariableStatement[],
  branches: Array<{ jsxReturn: JsxReturnNode | null }>,
  fallback: JsxReturnNode | null,
): boolean {
  if (preamble.length === 0) return false
  return fallback === null || branches.some(b => b.jsxReturn === null)
}

/**
 * Extract conditional branches from a multi-return JSX helper function body.
 * Supports if/else if chains and switch statements where every branch
 * returns JSX or null. Returns null for unsupported patterns.
 */
export function extractMultiReturnJsxBranches(
  body: ts.Block,
  allowPreamble = false,
): MultiReturnJsxBranches | null {
  const branches: Array<{
    condition: ts.Expression
    jsxReturn: JsxReturnNode | null
    extraCaseConditions?: ts.Expression[]
  }> = []
  let fallback: JsxReturnNode | null = null
  const preamble: ts.VariableStatement[] = []

  const stmts = body.statements
  for (let i = 0; i < stmts.length; i++) {
    const stmt = stmts[i]

    // if (cond) return <jsx> — collect as a branch, continue to next statement
    if (ts.isIfStatement(stmt)) {
      // Walk this if/else if/else chain
      let current: ts.Statement = stmt
      while (ts.isIfStatement(current)) {
        const ifStmt = current
        // Reject branches with nested control flow — only accept
        // direct `return <jsx>` / `return null` (or a block with
        // exactly that as its only return).
        if (!isDirectReturnBlock(ifStmt.thenStatement)) return null
        const jsxReturn = findJsxReturnInBlock(ifStmt.thenStatement)
        const nullReturn = findNullReturnInBlock(ifStmt.thenStatement)
        if (!jsxReturn && !nullReturn) return null

        branches.push({ condition: ifStmt.expression, jsxReturn: jsxReturn ?? null })

        if (ifStmt.elseStatement) {
          if (ts.isIfStatement(ifStmt.elseStatement)) {
            current = ifStmt.elseStatement
            continue
          }
          // Final else block — chain is complete, return immediately
          // to prevent subsequent statements from overwriting fallback.
          if (!isDirectReturnBlock(ifStmt.elseStatement)) return null
          const elseJsx = findJsxReturnInBlock(ifStmt.elseStatement)
          if (elseJsx) {
            fallback = elseJsx
          } else if (!findNullReturnInBlock(ifStmt.elseStatement)) {
            return null
          }
          if (branches.length === 0) return null
          if (preambleUnsafe(preamble, branches, fallback)) return null
          return { branches, fallback, preamble }
        }
        break
      }
      continue
    }

    // switch (expr) { case ...: return <jsx> }
    if (ts.isSwitchStatement(stmt)) {
      // Reject mixed if+switch bodies — prior if branches would be
      // incorrectly treated as switch case expressions.
      if (branches.length > 0) return null

      // Only inline switches whose discriminant is side-effect-free
      // (identifier or property access). A call expression like
      // `switch(getValue())` would be re-evaluated per branch in the
      // generated nested ternary.
      if (!ts.isIdentifier(stmt.expression) && !ts.isPropertyAccessExpression(stmt.expression)) {
        return null
      }

      // Require an explicit default clause — without one, inlining
      // adds an implicit `else null` that changes runtime behavior.
      const hasDefault = stmt.caseBlock.clauses.some(c => ts.isDefaultClause(c))
      if (!hasDefault) return null

      // Case labels that fall through to the next clause's body — an empty
      // `case 'a':` immediately before `case 'b': return X` — share that
      // return. Accumulate their expressions and attach them to the branch of
      // the clause that finally carries the body. Stage 2 of
      // spec/callback-fidelity.md.
      let pendingCases: ts.Expression[] = []
      for (const clause of stmt.caseBlock.clauses) {
        if (ts.isCaseClause(clause) && clause.statements.length === 0) {
          pendingCases.push(clause.expression)
          continue
        }

        const jsxReturn = findJsxReturnInCaseClause(clause)
        const nullReturn = findNullReturnInCaseClause(clause)
        if (!jsxReturn && !nullReturn) return null
        // Reject clauses that carry extra statements around the return (a
        // local `const`, an expression statement, …): folding drops them, the
        // same branch-local-preamble gap as `isDirectReturnBlock`. A bare
        // `break` is fine. (#2377 review.)
        if (!caseClauseIsDirectReturn(clause)) return null

        if (ts.isCaseClause(clause)) {
          branches.push({
            condition: clause.expression,
            jsxReturn: jsxReturn ?? null,
            extraCaseConditions: pendingCases.length > 0 ? pendingCases : undefined,
          })
          pendingCases = []
        } else {
          // `default`. A fallthrough INTO default (`case 'a': default:`) would
          // need the accumulated cases to also hit the default body — an
          // unusual shape; bail rather than guess.
          if (pendingCases.length > 0) return null
          fallback = jsxReturn ?? null
        }
      }
      // Trailing empty case labels with no following body (`case 'z':` last,
      // no return anywhere after) — nothing to attach them to; bail.
      if (pendingCases.length > 0) return null

      if (branches.length === 0) return null
      if (preambleUnsafe(preamble, branches, fallback)) return null
      return { branches, fallback, switchDiscriminant: stmt.expression, preamble }
    }

    // Trailing return <jsx> or return null — this is the fallback
    if (ts.isReturnStatement(stmt) && stmt.expression) {
      const expr = unwrapJsxTransparent(stmt.expression)
      if (ts.isJsxElement(expr) || ts.isJsxSelfClosingElement(expr) || ts.isJsxFragment(expr)) {
        fallback = expr
      } else if (expr.kind === ts.SyntaxKind.NullKeyword) {
        // fallback stays null
      } else {
        return null
      }
      continue
    }

    // Leading `const`/`let` before any branch — collected as a preamble when
    // the caller allows it (the `.map()` body fold; Stage 2 of
    // spec/callback-fidelity.md). The JS-runtime fold emits it once per
    // iteration ahead of the conditional; a DSL target refuses (BF021 +
    // `/* @client */`) since it can't carry the loop-local into a branch
    // template. Without `allowPreamble`, or once branches have started, reject:
    // the helper-function inliner has no place to emit it, and a mid-chain
    // local referenced in a later condition/JSX would become undefined.
    if (ts.isVariableStatement(stmt)) {
      // Only `const` / `let` are collectable — a `var` hoists to the enclosing
      // function scope with different (redeclaration / TDZ-free) semantics that
      // the per-iteration preamble emit wouldn't preserve, so reject it.
      // (#2379 review.)
      const declFlags = stmt.declarationList.flags
      const isConstOrLet =
        (declFlags & ts.NodeFlags.Const) !== 0 || (declFlags & ts.NodeFlags.Let) !== 0
      if (allowPreamble && isConstOrLet && branches.length === 0 && fallback === null) {
        preamble.push(stmt)
        continue
      }
      return null
    }

    // Any other statement type → unsupported pattern
    return null
  }

  if (branches.length === 0) return null
  if (preambleUnsafe(preamble, branches, fallback)) return null
  return { branches, fallback, preamble }
}

/**
 * Check that a statement is a direct `return ...` or a block whose
 * only non-variable statements are a single return. Rejects nested
 * control flow (nested if/switch/for/while) that could cause
 * `findJsxReturnInBlock` to pick the wrong return.
 */
function isDirectReturnBlock(node: ts.Statement): boolean {
  if (ts.isReturnStatement(node)) return true
  if (ts.isBlock(node)) {
    let returnCount = 0
    for (const stmt of node.statements) {
      if (ts.isReturnStatement(stmt)) {
        returnCount++
        continue
      }
      // Any non-return statement — a local `const`/`let`, an expression
      // statement, or nested control flow (if/switch/for/while/try) — means
      // this is not a *direct* return block. Folding it into an
      // `IRConditional` branch would silently DROP the statement: the neutral
      // IR has no per-branch carrier for a local, so a branch-local
      // `const x = …; return <A>{x}</A>` renders `x` undefined (ReferenceError
      // at SSR/hydration). Bail so the caller falls back conservatively.
      // (#2377 review; Stage 2 of spec/callback-fidelity.md.)
      return false
    }
    return returnCount === 1
  }
  return false
}

function findNullReturnInBlock(node: ts.Statement): boolean {
  if (ts.isBlock(node)) {
    for (const stmt of node.statements) {
      if (ts.isReturnStatement(stmt) && stmt.expression) {
        const expr = unwrapJsxTransparent(stmt.expression)
        if (expr.kind === ts.SyntaxKind.NullKeyword) return true
      }
    }
  }
  if (ts.isReturnStatement(node) && node.expression) {
    const expr = unwrapJsxTransparent(node.expression)
    if (expr.kind === ts.SyntaxKind.NullKeyword) return true
  }
  return false
}

function findJsxReturnInCaseClause(
  clause: ts.CaseClause | ts.DefaultClause
): JsxReturnNode | null {
  for (const stmt of clause.statements) {
    if (ts.isReturnStatement(stmt) && stmt.expression) {
      return extractJsxFromExpression(stmt.expression)
    }
  }
  return null
}

/**
 * True when a `switch` case/default clause contains exactly one `return` and
 * nothing else that would be dropped by the fold (a trailing `break` is
 * allowed). Rejects clauses with a local `const`/`let`, an expression
 * statement, or nested control flow — those have no per-branch preamble
 * carrier in the folded `IRConditional`. (#2377 review; Stage 2 of
 * spec/callback-fidelity.md.)
 */
function caseClauseIsDirectReturn(clause: ts.CaseClause | ts.DefaultClause): boolean {
  let returnCount = 0
  let seenReturn = false
  for (const stmt of clause.statements) {
    if (ts.isReturnStatement(stmt)) {
      returnCount++
      seenReturn = true
      continue
    }
    if (ts.isBreakStatement(stmt)) {
      // A `break` BEFORE the return makes the return unreachable — at runtime
      // the case exits and the callback falls through to `undefined`, so
      // folding it as if it returned JSX would render the wrong branch. Only a
      // trailing break (after the return; dead but harmless) is allowed.
      // (#2378 review.)
      if (!seenReturn) return false
      continue
    }
    return false
  }
  return returnCount === 1
}

function findNullReturnInCaseClause(
  clause: ts.CaseClause | ts.DefaultClause
): boolean {
  for (const stmt of clause.statements) {
    if (ts.isReturnStatement(stmt) && stmt.expression) {
      const expr = unwrapJsxTransparent(stmt.expression)
      if (expr.kind === ts.SyntaxKind.NullKeyword) return true
    }
  }
  return false
}

/**
 * Detect a multi-return JSX helper: every top-level exit point is a
 * `return <jsx>` or `return null`, and at least one return is JSX. Used
 * to reclassify module-level PascalCase functions with a `switch` / if-else
 * chain body as verbatim helpers rather than components — otherwise the
 * component pipeline collapses multi-branch bodies into an empty output
 * and SSR throws `ReferenceError: <Name> is not defined`. (#932)
 *
 * Does not descend into nested function/arrow bodies.
 */
export function isMultiReturnJsxFunctionBody(body: ts.Block): boolean {
  let returnCount = 0
  let hasJsxReturn = false
  let allReturnsAreJsxOrNull = true

  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return
    if (ts.isReturnStatement(node)) {
      returnCount++
      if (!node.expression) {
        allReturnsAreJsxOrNull = false
        return
      }
      const expr = unwrapJsxTransparent(node.expression)
      const isJsx =
        ts.isJsxElement(expr) ||
        ts.isJsxSelfClosingElement(expr) ||
        ts.isJsxFragment(expr)
      const isNull = expr.kind === ts.SyntaxKind.NullKeyword
      if (isJsx) hasJsxReturn = true
      if (!isJsx && !isNull) allReturnsAreJsxOrNull = false
      return
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(body, visit)

  return returnCount > 1 && hasJsxReturn && allReturnsAreJsxOrNull
}

/**
 * `body` with each value reference to a branch local replaced by that local's
 * initializer. The walk is scope-aware, so a parameter or an inner binding of
 * the same name keeps its own references, and nothing inside a string,
 * template text, regex or comment is touched. A name inside an initializer
 * means what it meant at the declaration, so the locals are expanded among
 * themselves first, out of reach of the body's bindings.
 */
function inlineBranchLocals(
  body: string,
  node: ts.FunctionDeclaration,
  branchVars: ReadonlyMap<string, string>,
): string {
  // Destructured params (`({ size })`) shadow too.
  const paramNames = collectParamBindingNames(node.parameters)
  const names = new Set([...branchVars.keys()].filter(name => !paramNames.has(name)))
  if (names.size === 0) return body
  const locals = expandBranchLocals(branchVars)
  // The body parses only inside a function of its own kind (`await`, `yield`).
  const isAsync = node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)
  const header = `${isAsync ? 'async ' : ''}function${node.asteriskToken ? '*' : ''} () `
  const inlined = rewriteScopedValueRefs(header + body, names, name => `(${locals.get(name)!})`, { jsx: true })
  return inlined === null ? body : inlined.slice(header.length)
}

/** Each branch local's initializer with the other branch locals it reads expanded. */
function expandBranchLocals(branchVars: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const names = new Set(branchVars.keys())
  const expanded = new Map(branchVars)
  // A chain of locals is at most `names.size` long.
  for (let i = 1; i < names.size; i++) {
    for (const [name, text] of expanded) {
      expanded.set(name, rewriteScopedValueRefs(text, names, ref => `(${expanded.get(ref)!})`) ?? text)
    }
  }
  return expanded
}

function collectFunction(
  node: ts.FunctionDeclaration,
  ctx: AnalyzerContext,
  _isModule: boolean,
  isExported: boolean = false
): void {
  if (!node.name) return

  // Skip bodyless FunctionDeclarations:
  //   - TS ambient signatures: `declare function fn(): void` at top level
  //     or `function fn(): void` inside `declare global { ... }` /
  //     `declare module 'x' { ... }`
  //   - TS overload signatures: the bodyless sibling declarations of a
  //     function that has a real implementation (e.g.
  //       `function helper(x: string): string`
  //       `function helper(x: number): number`
  //       `function helper(x: any): any { return x }`
  //     — only the last has a body)
  // Emitting these as helpers produced `var X = X ?? function() ` (no body),
  // a runtime SyntaxError. Ambient names are tracked separately via
  // collectAmbientGlobals; overload signatures are merged into the
  // implementation by the JS engine and don't need their own emission.
  if (!node.body) return

  const name = node.name.text
  const params: ParamInfo[] = node.parameters.map((p) => ({
    name: p.name.getText(ctx.sourceFile),
    type: typeNodeToTypeInfo(p.type, ctx.sourceFile) ?? {
      kind: 'unknown',
      raw: 'unknown',
    },
    optional: !!p.questionToken,
    defaultValue: p.initializer ? ctx.getJS(p.initializer) : undefined,
    isRest: !!p.dotDotDotToken || undefined,
  }))
  let body = node.body ? ctx.getJS(node.body) : ''
  const typedBody = node.body ? node.body.getText(ctx.sourceFile) : undefined
  const returnType = typeNodeToTypeInfo(node.type, ctx.sourceFile)
  // Source-verbatim param signature for type-preserving `.tsx` emit.
  // `formatParamWithType` rebuilds the signature from `ParamInfo` and
  // strips `:unknown` (the analyzer can't distinguish explicit `:unknown`
  // from no annotation), so a type predicate like
  // `function isValidElement(element: unknown): element is {…}` would
  // lose its parameter annotation and produce TS7006 on emit (#1453).
  const typedParams = node.parameters.map(p => p.getText(ctx.sourceFile)).join(', ')
  const typedReturnType = node.type ? node.type.getText(ctx.sourceFile) : undefined

  // #1422: a function declaration nested inside an early-return `if`-block
  // is captured here with its body as raw text. Downstream
  // (`compute-scope`) hoists it to outer init scope when it references
  // any init-required name, so bare references to branch-local consts
  // resolve at outer scope — wrong-value (when sibling branches declare
  // the same name) or undefined (single-branch case). The
  // `_branchScopeVars` text-substitution in `jsx-to-ir.ts` already covers
  // raw-text capture inside the JSX return (ref callbacks, event
  // handlers, `{local()}` child positions) but doesn't reach function
  // declarations because they're collected in this analyzer pass before
  // Phase 1 runs. Substitute branch-local references in the body here
  // — same trade-off as #547 / #1410 / #1412 / #1415: substitution
  // duplicates the initializer per use site.
  if (node.body && ctx.conditionalReturns.length > 0) {
    body = inlineBranchLocals(body, node, collectEnclosingBranchVars(node, ctx))
  }

  // Read from the tree: markup-looking text in a string, template or regex
  // literal is not JSX, and a function mistaken for a JSX helper is neither
  // inlined nor refused when a template calls it (#4031).
  const containsJsx = !!node.body && containsJsxDeep(node.body)

  // Store JSX-returning functions for IR-level inlining (#569)
  let isJsxFunction = false
  if (containsJsx && node.body) {
    const jsxReturn = extractSingleJsxReturn(node.body)
    if (jsxReturn) {
      isJsxFunction = true
      ctx.jsxFunctions.set(name, {
        jsxReturn,
        params: node.parameters.map(p => p.name.getText(ctx.sourceFile)),
      })
    } else {
      const multi = extractMultiReturnJsxBranches(node.body)
      if (multi) {
        isJsxFunction = true
        ctx.jsxMultiReturnFunctions.set(name, {
          ...multi,
          params: node.parameters.map(p => p.name.getText(ctx.sourceFile)),
        })
      }
    }
  }

  const isAsync = node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) ?? false
  // Generator functions (`function*`) are tracked so a future `function → const`
  // rewrite (the failure mode behind #1130) preserves the modifier from IR
  // rather than reconstructing it from text.
  const isGenerator = !!node.asteriskToken
  // A body rewritten for branch-local names above no longer matches its tree.
  const returnParsed = plainReturnParsed(node, body, isJsxFunction, ctx)
  const freeIdentifiers = extractFreeIdentifiersFromNode(node)

  ctx.localFunctions.push({
    name,
    params,
    body,
    typedBody: typedBody !== body ? typedBody : undefined,
    typedParams,
    typedReturnType,
    returnType,
    containsJsx,
    isExported,
    isAsync: isAsync || undefined,
    isGenerator: isGenerator || undefined,
    declarationKind: 'function',
    isModule: _isModule || undefined,
    inComponentBody: inComponentBody(node, ctx),
    returnParsed,
    isJsxFunction: isJsxFunction || undefined,
    freeIdentifiers,
    assignedIdentifiers: assignedFreeIdentifiers(node, freeIdentifiers),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  })
}

/**
 * The free names `fn` writes, nested callbacks included, by the shared
 * scope-aware assignment-target rule (a nested binding that shadows the name
 * is not a write to it).
 */
function assignedFreeIdentifiers(fn: ts.FunctionDeclaration, free: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>()
  if (!fn.body) return ids
  for (const id of collectAssignmentTargets(fn.body, free)) ids.add(id.text)
  return ids
}

/**
 * The tree of the expression a parameterless, non-async, non-generator
 * function whose body is one `return <expr>` statement returns; `undefined`
 * for any other function, a body rewritten from its source (`body`), or an
 * expression the parser does not support.
 */
function plainReturnParsed(
  node: ts.FunctionDeclaration,
  body: string,
  isJsxFunction: boolean,
  ctx: AnalyzerContext,
): ParsedExpr | undefined {
  if (node.parameters.length > 0 || !node.body || isJsxFunction || node.asteriskToken) return undefined
  if (node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) || body !== ctx.getJS(node.body)) return undefined
  const [statement, ...rest] = node.body.statements
  if (!statement || rest.length > 0 || !ts.isReturnStatement(statement) || !statement.expression) return undefined
  const parsed = parseExpression(ctx.getJS(statement.expression))
  return parsed && parsed.kind !== 'unsupported' ? parsed : undefined
}

/** `FunctionInfo.inComponentBody`: `true` when `node` is nested inside the component function. */
function inComponentBody(node: ts.Node, ctx: AnalyzerContext): true | undefined {
  const component = ctx.componentNode
  if (!component) return undefined
  for (let current = node.parent; current; current = current.parent) {
    if (current === component) return true
  }
  return undefined
}

// =============================================================================
// Constant Collection
// =============================================================================

/**
 * Recursively flatten ternary (conditional) branches at the AST level,
 * returning leaf expressions as code strings.
 */
function extractValueBranches(node: ts.Expression, ctx: AnalyzerContext): string[] {
  if (ts.isParenthesizedExpression(node)) {
    return extractValueBranches(node.expression, ctx)
  }
  if (ts.isConditionalExpression(node)) {
    return [
      ...extractValueBranches(node.whenTrue, ctx),
      ...extractValueBranches(node.whenFalse, ctx),
    ]
  }
  return [ctx.getJS(node)]
}

export { extractFreeIdentifiersFromNode } from './free-identifiers.ts'

/**
 * Identifiers referenced in TYPE position anywhere under `node` (#2350) —
 * the mirror image of `extractFreeIdentifiersFromNode`, which explicitly
 * skips type nodes since they carry no runtime reference. Walks the whole
 * tree without stopping at type nodes; every `TypeReferenceNode`'s root
 * name is collected, which by plain `forEachChild` recursion also reaches
 * nested references (generic type arguments, array/union/tuple members,
 * function-type params/returns) without needing to special-case each shape.
 * Also collects `TypeQueryNode` (`typeof Foo`) root names — `Foo` there is
 * a VALUE reference in type position, so `moduleCaptureCheck`'s fallback to
 * `moduleBindings.imported`/`local` (added for the plain-value-import case,
 * Copilot review, PR #2351) resolves it the same way (Copilot review, PR
 * #2351).
 * A function-like node's own type parameters (`<T>`) are tracked and
 * excluded within its body/signature, same idea as the value walker's
 * arrow-parameter tracking — otherwise a generic named the same as a
 * module-scope type (`function useThing<SavedList>(x: SavedList)`) would
 * be misclassified as a reference to the import (Copilot review, PR
 * #2351). Doesn't exclude body-local type/interface declarations that
 * shadow a module-scope name — rare enough here that, per this file's
 * accepted-limitation policy, a redundant-but-harmless re-provisioned
 * import is an acceptable outcome (never a silent dangling reference).
 */
function extractFreeTypeIdentifiersFromNode(node: ts.Node): Set<string> {
  const ids = new Set<string>()
  const boundTypeParams = new Set<string>()
  function rootName(name: ts.EntityName): ts.Identifier {
    return ts.isQualifiedName(name) ? rootName(name.left) : name
  }
  function visit(n: ts.Node): void {
    if (ts.isTypeReferenceNode(n)) {
      const name = rootName(n.typeName).text
      if (!boundTypeParams.has(name)) ids.add(name)
      // Keep descending — nested references (`Promise<SavedList>`,
      // `Record<string, SavedList>`) live in this same node's type arguments.
    }
    if (ts.isTypeQueryNode(n)) {
      const name = rootName(n.exprName).text
      if (!boundTypeParams.has(name)) ids.add(name)
    }
    if (ts.isFunctionLike(n) && n.typeParameters && n.typeParameters.length > 0) {
      const names = n.typeParameters.map((p) => p.name.text)
      for (const p of names) boundTypeParams.add(p)
      ts.forEachChild(n, visit)
      for (const p of names) boundTypeParams.delete(p)
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return ids
}

/**
 * Check if a const initializer expression contains JSX at a non-root
 * position — ternary with JSX on either side, logical-AND / OR /
 * nullish-coalescing with JSX on either side, parenthesized wrappers
 * around any of the above. Used to qualify constants for `inlineableJsxConsts`
 * (#1409 follow-up): pure JSX literals already go through `jsxConstants`,
 * but ternary-typed JSX locals (`cond ? <jsx/> : null`) need the same
 * inline-at-use-site treatment so a downstream `{/* @client * /
 * cLocal}` doesn't leak the bare identifier into the emitted client
 * JS. The walk stops at function / arrow boundaries so JSX inside a
 * helper's body isn't mistaken for the initializer's own JSX.
 */
export function initializerShapeContainsJsx(node: ts.Node): boolean {
  let found = false
  function visit(n: ts.Node): void {
    if (found) return
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
      found = true
      return
    }
    if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n)) {
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

/**
 * True when `node` is a `.map()` or `.flatMap()` call whose callback
 * argument contains JSX. `initializerShapeContainsJsx` deliberately
 * stops at arrow boundaries, which means `const x = items.flatMap(
 * (item) => <div/>)` is not detected. This helper catches that
 * specific shape so the constant can be inlined at the use site
 * (#1554).
 */
function isMapLikeCallWithJsx(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false
  if (!ts.isPropertyAccessExpression(node.expression)) return false
  const method = node.expression.name.text
  if (method !== 'map' && method !== 'flatMap') return false
  const callback = node.arguments[0]
  if (!callback) return false
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return false
  return containsJsxDeep(callback.body)
}

function containsJsxDeep(node: ts.Node): boolean {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true
  let found = false
  node.forEachChild(child => { if (!found) found = containsJsxDeep(child) })
  return found
}

/**
 * Check if an AST node contains an arrow function or function expression.
 */
/**
 * Whether `init` (parentheses and type wrappers already removed) must be
 * parenthesised as the right operand of `??`: a binary expression
 * (`a || b`, `a = b`, a comma sequence), a conditional, an arrow or a
 * `yield`. Any of them would otherwise be a SyntaxError or swallow the `??`.
 */
function initializerNeedsGrouping(init: ts.Expression | undefined): true | undefined {
  if (init === undefined) return undefined
  const needs = ts.isBinaryExpression(init) || ts.isConditionalExpression(init)
    || ts.isArrowFunction(init) || ts.isYieldExpression(init)
  return needs || undefined
}

function nodeContainsArrow(node: ts.Node): boolean {
  let found = false
  function visit(n: ts.Node) {
    if (found) return
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) { found = true; return }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

/**
 * True when the VariableDeclaration's initializer is recognized as a
 * `createSignal(...)` / `createMemo(...)` / signal-tuple-ref /
 * signal-index-access call. Covers every shape `visitComponentBody`
 * routes through dedicated collectors so BF011 detection at module
 * scope catches the same surface area.
 */
function declarationIsReactiveFactoryCall(
  decl: ts.VariableDeclaration,
  ctx: AnalyzerContext,
): boolean {
  if (isSignalDeclaration(decl, ctx)) return true
  if (isMemoDeclaration(decl, ctx)) return true
  if (isSignalTupleDeclaration(decl)) return true
  if (isSignalIndexAccess(decl, ctx) !== null) return true
  return false
}

// =============================================================================
// Module-level `/* @client */` directive detection + collection
// =============================================================================

const BLOCK_COMMENT_RE = /\/\*([\s\S]*?)\*\//g

/**
 * Detect a leading `/* @client *​/` block comment on a VariableStatement.
 * Mirrors `hasLeadingClientDirective` in jsx-to-ir.ts (which targets
 * Expression nodes inside JSX). Reads the raw trivia between the
 * previous node's end and the statement's first token.
 */
function hasLeadingClientDirectiveOnStatement(
  stmt: ts.Statement,
  sourceFile: ts.SourceFile,
): boolean {
  const trivia = sourceFile.text.slice(stmt.pos, stmt.getStart(sourceFile))
  BLOCK_COMMENT_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = BLOCK_COMMENT_RE.exec(trivia)) !== null) {
    if (CLIENT_DIRECTIVE_INTERIOR_RE.test(m[1])) return true
  }
  return false
}

/**
 * Collect a module-level reactive declaration that the user opted into
 * with `/* @client *​/`. Reuses the existing in-component collectors and
 * marks the result with `isModule: true` so downstream codegen routes
 * it to module scope in the client bundle and skips it in SSR.
 */
function collectModuleScopeReactive(
  decl: ts.VariableDeclaration,
  ctx: AnalyzerContext,
  isExported: boolean,
): void {
  if (isSignalDeclaration(decl, ctx)) {
    collectSignal(decl, ctx)
    const sig = ctx.signals[ctx.signals.length - 1]
    sig.isModule = true
    sig.isExported = isExported || undefined
    return
  }
  if (isMemoDeclaration(decl, ctx)) {
    collectMemo(decl, ctx)
    const memo = ctx.memos[ctx.memos.length - 1]
    memo.isModule = true
    memo.isExported = isExported || undefined
    return
  }
  // tuple-ref (`const t = createSignal(0)`) and index-access
  // (`const c = createSignal(0)[0]`) shapes are not yet supported at
  // module scope — the flush logic they need is tightly coupled to
  // visitComponentBody. Emit BF011 so the user gets a diagnostic
  // rather than a silent drop.
  ctx.errors.push(createError(
    ErrorCodes.SIGNAL_OUTSIDE_COMPONENT,
    getSourceLocation(decl, ctx.sourceFile, ctx.filePath),
    {
      message: 'Module-level reactive declaration using tuple-ref or index-access pattern is not yet supported. ' +
        'Use the `const [getter, setter] = createSignal(...)` form with /* @client */ instead.',
    },
  ))
}

/**
 * Check if an AST node is a createContext() call or new WeakMap() expression.
 */
function getSystemConstructKind(node: ts.Node): 'createContext' | 'weakMap' | undefined {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'createContext') return 'createContext'
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'WeakMap') return 'weakMap'
  return undefined
}

/**
 * The CSR `template:` read of a destructured prop a signal seed or memo body
 * names (#2265): the template's read of the prop (`templatePropReads`), so a
 * memo over a bound prop reads the one value a direct read and an inlined
 * const read do (#3980); otherwise the live read every client site shares
 * (`livePropReadExpr`), so the module-scope arrow applies the prop's
 * destructure default too, including one that reads an earlier prop
 * (`{ off = false, on = off }` → `(_p.on ?? (_p.off ?? false))`, #3531).
 */
function destructuredPropTemplateRead(ctx: AnalyzerContext): (localName: string, callerKey: string) => string {
  const reserved = generatedPrefixSpellingSet(ctx.sourceFile)
  const reads = templatePropReads(ctx, reserved)
  const propsAlias = clientPropsAlias(reserved)
  const byName = new Map(ctx.propsParams.filter(p => !p.isRest).map(p => [p.name, p]))
  return (localName, callerKey) => reads.get(localName) ?? livePropReadExpr(byName.get(localName) ?? { name: localName, sourceName: callerKey }, undefined, false, undefined, propsAlias)
}

/**
 * A `(props)`-arg component's body-destructured pure aliases of `props.X`
 * (entries pushed by the body-destructure expansion). Defaults/expressions
 * disqualify (the local has its own value); a signal/memo/earlier non-alias
 * local with the same name acts as a shadow and also disqualifies.
 */
function bodyAliasPropNames(ctx: AnalyzerContext): Set<string> {
  const shadowedByNonAlias = new Set<string>()
  for (const s of ctx.signals) {
    shadowedByNonAlias.add(s.getter)
    const second = signalSecondBinding(s)
    if (second) shadowedByNonAlias.add(second)
  }
  for (const m of ctx.memos) shadowedByNonAlias.add(m.name)
  const aliases = new Set<string>()
  for (const c of ctx.localConstants) {
    const isPureAlias = typeof c.value === 'string' && c.value === `${ctx.propsObjectName}.${c.name}`
    if (isPureAlias) aliases.add(c.name)
    else shadowedByNonAlias.add(c.name)
  }
  return new Set([...aliases].filter(n => !shadowedByNonAlias.has(n)))
}

/** A destructured-arg component's const whose template text waits for the completed body. */
interface DeferredConstTemplateValue {
  text: string
  node: ts.Node
  propNames: Set<string>
  propAliases: Map<string, string> | undefined
}

/**
 * Queue the client template text of a destructured-arg component's const:
 * each prop read rewritten to the template's read of the prop
 * (`templatePropReads`, #3980), else the bare `_p.<key>`. Written once the
 * whole body is walked, so the spelling is the one the template's prop
 * bindings are planned from.
 */
function deferConstTemplateValue(constant: ConstantInfo, d: DeferredConstTemplateValue, ctx: AnalyzerContext): void {
  ctx.templatePropReadWriters.push(() => {
    const reserved = generatedPrefixSpellingSet(ctx.sourceFile)
    const reads = templatePropReads(ctx, reserved)
    const propsAlias = clientPropsAlias(reserved)
    const read = (localName: string, callerKey: string): string => reads.get(localName) ?? propReadBase({ name: localName, sourceName: callerKey }, propsAlias)
    const rewritten = rewriteBarePropRefs(d.text, d.node, d.propNames, undefined, d.propAliases, read)
    if (rewritten !== undefined) constant.templateValue = rewritten
  })
}

/**
 * Queue the client template text of a signal seed or memo body: `text` (the
 * source of `node`) with each read of a props binding the template reads live
 * (`templatePropReadParams`) rewritten to that read, or undefined when it
 * reads none, handed to `write` by `writeTemplatePropReads`. In a
 * `(props)`-arg component such a binding is a body destructure binding holding
 * its prop (`const { b: local = d } = props`), so a memo over it reads the
 * default just as markup does. The set is decided once the whole body is
 * walked: a binding written later no longer holds its prop, and a local
 * function or constant declared later keeps its own meaning.
 */
function deferTemplatePropRead(text: string, node: ts.Node, ctx: AnalyzerContext, write: (text: string | undefined) => void): void {
  ctx.templatePropReadWriters.push(() => {
    const readable = templatePropReadParams(ctx)
    if (readable.length === 0) return
    const propNames = new Set(readable.map(p => p.name))
    write(rewriteBarePropRefs(text, node, propNames, undefined, buildPropAliasMap(readable), destructuredPropTemplateRead(ctx)))
  })
}

/** Run the writers `deferTemplatePropRead` queued, against the walked body. */
function writeTemplatePropReads(ctx: AnalyzerContext): void {
  for (const write of ctx.templatePropReadWriters) write()
  ctx.templatePropReadWriters.length = 0
}

/**
 * The default-value-shaped fields a binding element's own `initializer`
 * contributes to a `ParamInfo` — `defaultValue`'s source text, `parsed`'s
 * structured mirror (from the initializer's OWN AST node, no re-parse),
 * and `defaultContainsArrow`. Shared by the parameter-destructured path
 * (`extractProps`'s Pattern 1, below) and the BODY-destructure-from-props
 * path (`collectConstant`'s object-binding-pattern branch, #2943) so "what
 * does this default look like structurally" has one implementation, not
 * two independently-drifting ones.
 */
function bindingElementDefaultFields(
  initializer: ts.Expression | undefined,
  ctx: AnalyzerContext,
  earlier: ReadonlyMap<string, PropDefaultRead> = new Map(),
): Pick<ParamInfo, 'defaultValue' | 'defaultLoc' | 'parsed' | 'defaultContainsArrow' | 'defaultFreeIdentifiers' | 'defaultParts'> {
  if (!initializer) return { defaultValue: undefined, defaultLoc: undefined, defaultContainsArrow: undefined }
  const defaultValue = ctx.getJS(initializer)
  const defaultLoc = getSourceLocation(initializer.parent, ctx.sourceFile, ctx.filePath)
  recordDestructureDefaultWrites(initializer, defaultLoc, earlier, ctx)
  const parsedDefault = tsNodeToParsedExpr(initializer)
  const defaultFreeIdentifiers = [...extractFreeIdentifiersFromNode(initializer)]
  const defaultParts = defaultPartsReadingEarlierBindings(initializer, defaultValue, earlier)
  return {
    defaultValue,
    defaultLoc,
    ...(parsedDefault && parsedDefault.kind !== 'unsupported' && { parsed: parsedDefault }),
    defaultContainsArrow: nodeContainsArrow(initializer) || undefined,
    ...(defaultFreeIdentifiers.length > 0 && { defaultFreeIdentifiers }),
    ...(defaultParts && { defaultParts }),
  }
}

function recordDestructureDefaultWrites(
  initializer: ts.Expression,
  loc: SourceLocation,
  earlier: ReadonlyMap<string, PropDefaultRead>,
  ctx: AnalyzerContext,
): void {
  if (earlier.size === 0) return
  const names = destructureDefaultWrites(initializer, new Set(earlier.keys()), ctx.componentBodyBlock)
  if (names.size === 0) return
  const binding = initializer.parent
  if (!ts.isBindingElement(binding) || !ts.isIdentifier(binding.name)) return
  const pattern = binding.parent
  const bodyPatternStart = ts.isVariableDeclaration(pattern.parent)
    ? getSourceLocation(pattern, ctx.sourceFile, ctx.filePath)
    : undefined
  const bodyBindings = bodyPatternStart && pattern.elements.flatMap(element =>
    ts.isBindingElement(element) && ts.isIdentifier(element.name) ? [element.name.text] : [],
  )
  const initializerUses = classifyValueUses(initializer) ?? new Map()
  for (const name of names) {
    (ctx.destructureDefaultWrites ??= []).push({
      name, loc, initializerName: binding.name.text, bodyBindings, initializerUses,
      bodyPatternStart: earlier.get(name)?.defaultValue !== undefined ? bodyPatternStart : undefined,
    })
  }
}

/**
 * A destructure default split at its reads of EARLIER bindings of the same
 * pattern (`ParamInfo.defaultParts`, #3531), or undefined when it reads none.
 * JS puts each earlier binding in scope for a later default
 * (`{ off = false, on = off }`), so a free `off` there is that binding, not an
 * outer name; a later binding is still in its TDZ and is left alone. The split
 * runs on the default's JS text with the same scope-aware walk the client
 * prop rewrite uses, so a nested callback parameter of the same name is not a
 * read.
 */
function defaultPartsReadingEarlierBindings(
  initializer: ts.Expression,
  defaultValue: string,
  earlier: ReadonlyMap<string, PropDefaultRead>,
): PropDefaultPart[] | undefined {
  if (earlier.size === 0) return undefined
  const names = new Set([...extractFreeIdentifiersFromNode(initializer)].filter(n => earlier.has(n)))
  if (names.size === 0) return undefined
  const pieces = splitScopedValueRefs(defaultValue, names)
  if (pieces === null || !pieces.some(p => p.kind === 'ref')) return undefined
  return pieces.map((piece): PropDefaultPart =>
    piece.kind === 'text'
      ? { kind: 'text', text: piece.text }
      : { kind: 'param', param: earlier.get(piece.name)! },
  )
}

/**
 * Whether `decl` is a component-body object destructure of the props object
 * (`const { x } = props`) — the one decision both `visitComponentBody` and
 * `collectConstant` use to expand it into per-name prop reads.
 *
 * The initializer may also be a component-scope `const` alias of the props
 * object (`const p = props; const { x } = p`, transitively). Anything else
 * is NOT the props object. The alias is resolved from real bindings: the
 * alias declaration and the destructure must both be direct statements of
 * the component body (no nested block can shadow the alias between them),
 * and the alias must be declared before the destructure. A `let` alias is
 * refused, since a reassignment can make it name another object. Any alias
 * is refused when the props parameter itself is assigned anywhere in the
 * body (`props = …`): the alias keeps the object it captured, so it may no
 * longer be what `props` names.
 */
function destructuresPropsObject(
  decl: ts.VariableDeclaration,
  ctx: AnalyzerContext,
): decl is ts.VariableDeclaration & { name: ts.ObjectBindingPattern; initializer: ts.Expression } {
  if (!ts.isObjectBindingPattern(decl.name) || !decl.initializer || ctx.propsObjectName === null) return false
  return isPropsObjectReference(decl.initializer, decl, ctx, new Set())
}

function isPropsObjectReference(
  expr: ts.Expression,
  use: ts.VariableDeclaration,
  ctx: AnalyzerContext,
  visiting: Set<ts.VariableDeclaration>,
): boolean {
  if (!ts.isIdentifier(expr)) return false
  if (expr.text === ctx.propsObjectName) return true
  const body = ctx.componentBodyBlock
  if (body === null || !isComponentBodyStatementDeclaration(use, body)) return false
  // A const alias keeps the object it captured, but the props parameter can
  // be reassigned after the capture. Then the alias is not the props object.
  if (assignsIdentifier(body, ctx.propsObjectName)) return false
  const alias = componentConstDeclaration(expr.text, body)
  if (alias === null || alias.pos >= use.pos || visiting.has(alias) || !alias.initializer) return false
  visiting.add(alias)
  return isPropsObjectReference(alias.initializer, alias, ctx, visiting)
}

/**
 * Whether anything under `root` writes the identifier `name`, by the shared
 * assignment-target rule (`isAssignmentTargetIdentifier`): an assignment or
 * compound assignment, `++` / `--`, a destructuring-assignment target or a
 * `for (… of / in …)` head. Conservative: a nested binding that shadows
 * `name` counts too.
 */
function assignsIdentifier(root: ts.Node, name: string | null): boolean {
  if (name === null) return false
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    if (ts.isIdentifier(node) && node.text === name && isAssignmentTargetIdentifier(node)) {
      found = true
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return found
}

/** Whether `decl` belongs to a variable statement that is a direct child of `body`. */
function isComponentBodyStatementDeclaration(decl: ts.VariableDeclaration, body: ts.Block): boolean {
  const statement = decl.parent?.parent
  return statement !== undefined && ts.isVariableStatement(statement) && statement.parent === body
}

/** The `const <name> = …` declaration among `body`'s direct statements, or null. */
function componentConstDeclaration(name: string, body: ts.Block): ts.VariableDeclaration | null {
  for (const stmt of body.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const d of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || d.name.text !== name) continue
      return (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0 ? d : null
    }
  }
  return null
}

/**
 * The rest element of a component-body destructure of the props object
 * (`const { label, ...rest } = props`): it binds the component's rest props
 * exactly as a signature rest (`({ label, ...rest })`) does, so it is
 * recorded the same way: `restPropsName`, and the closed-type keys it
 * holds (`restPropsExpandedKeys`), which are the props type's keys minus the
 * ones the destructure takes. `restPropsOmittedKeys` records those taken
 * keys for a backend that runs the body as JS. A component already holding
 * a rest binding keeps it.
 */
function collectBodyRestBinding(pattern: ts.ObjectBindingPattern, ctx: AnalyzerContext): void {
  const restElement = pattern.elements.find(el => el.dotDotDotToken)
  if (!restElement || !ts.isIdentifier(restElement.name) || ctx.restPropsName !== null) return
  const restName = restElement.name.text
  const taken: string[] = []
  for (const el of pattern.elements) {
    if (el.dotDotDotToken) continue
    const key = bindingElementKey(el)
    if (key !== null) taken.push(key)
  }
  ctx.restPropsName = restName
  ctx.restPropsOmittedKeys = taken
  const param = ctx.componentNode?.parameters[0]
  const allKeys = param?.type ? collectTypeKeys(param.type, ctx) : null
  if (allKeys) ctx.restPropsExpandedKeys = allKeys.filter(k => !taken.includes(k))
  respellBodyRestMemberReads(restName, taken, ctx)
}

/**
 * Respell each member read of a props-object body rest (`const { label,
 * ...rest } = props`, `rest.id`) as the read of the props object it is
 * (#3854): the rest holds the props object's keys minus the ones the
 * destructure takes, so `rest.id` reads `props.id`; a read of a taken key
 * (`rest.label`) is refused ({@link refuseTakenKeyRestRead}). Every backend
 * then reads it as it reads the props object: a template binds each
 * declared prop as its own variable, while its rest bag holds only the keys
 * the props type does not declare, so the read can't go to the bag.
 *
 * Decided here, where the rest is recorded, and spelled through `getJS`
 * (`addSourceReplacement`): every expression, const and handler built from
 * the source afterwards carries the respelled read. Only a read the rest
 * binding reaches is respelled: not one a nested binding of the same name
 * shadows (`items.map(rest => rest.id)`, `walkWithScope`), not an
 * assignment target, and not a key the props type does not declare (that
 * one stays a read of the rest bag, which holds it). A read where a nested
 * binding shadows the props object's name is refused
 * ({@link refuseRestReadUnderShadowedProps}).
 */
function respellBodyRestMemberReads(restName: string, taken: readonly string[], ctx: AnalyzerContext): void {
  const body = ctx.componentBodyBlock
  const propsName = ctx.propsObjectName
  if (body === null || propsName === null) return
  const declared = new Set([...ctx.restPropsExpandedKeys, ...taken])
  for (const stmt of body.statements) {
    walkWithScope(stmt, (ident, parent, shadowed, isShadowed) => {
      if (shadowed || ident.text !== restName || parent === undefined) return
      const key = restMemberReadKey(ident, parent)
      if (key === null || !declared.has(key) || isWrittenAccess(parent)) return
      if (taken.includes(key)) {
        refuseTakenKeyRestRead(parent, restName, key, ctx)
        return
      }
      if (isShadowed(propsName)) {
        refuseRestReadUnderShadowedProps(parent, propsName, ctx)
        return
      }
      addSourceReplacement(ctx.typeExcludeRanges, { start: parent.getStart(ctx.sourceFile), end: parent.getEnd(), replacement: propsMemberRead(propsName, key) })
    })
  }
}

/**
 * BF101 for a read through a props-object body rest of a key the same
 * destructure takes (`const { label, ...rest } = props`, `rest.label`):
 * the rest never holds it, so the read is always `undefined`. No backend
 * spells a bare `undefined` read the way JS renders it, so the read is
 * refused rather than respelled ({@link respellBodyRestMemberReads}).
 */
function refuseTakenKeyRestRead(access: ts.Node, restName: string, key: string, ctx: AnalyzerContext): void {
  ctx.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `\`${access.getText(ctx.sourceFile)}\` reads '${key}' through the rest \`${restName}\`, but the same destructure takes '${key}', so the rest never holds it and the read is always undefined.`,
    loc: getSourceLocation(access, ctx.sourceFile, ctx.filePath),
    suggestion: { message: `Read the destructured '${key}' binding instead, or drop the read.` },
  })
}

/**
 * BF101 for a read through a props-object body rest where a nested binding
 * shadows the props object's name (`rows.map(props => rest.id)`): the read
 * would be respelled `props.id`, which there names the nested binding, and
 * no other spelling reaches the component's prop on every backend
 * ({@link respellBodyRestMemberReads}).
 */
function refuseRestReadUnderShadowedProps(access: ts.Node, propsName: string, ctx: AnalyzerContext): void {
  ctx.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `\`${access.getText(ctx.sourceFile)}\` reads the component's props through a rest, inside a binding that shadows the props object's name \`${propsName}\`, so the read has no spelling that reaches the component's prop.`,
    loc: getSourceLocation(access, ctx.sourceFile, ctx.filePath),
    suggestion: { message: `Rename the inner \`${propsName}\` binding, or read the value into a const outside it.` },
  })
}

/** The key `parent` reads off `ident` (`ident.key`, `ident?.key`, `ident['key']`), or null when `parent` is no such read. */
function restMemberReadKey(ident: ts.Identifier, parent: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(parent) && parent.expression === ident && ts.isIdentifier(parent.name)) return parent.name.text
  if (ts.isElementAccessExpression(parent) && parent.expression === ident && ts.isStringLiteralLike(parent.argumentExpression)) {
    return parent.argumentExpression.text
  }
  return null
}

/** Whether the member access `access` is written (`a.b = 1`, `a.b += 1`, `a.b++`, `delete a.b`) rather than read. */
function isWrittenAccess(access: ts.Node): boolean {
  const parent = access.parent
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind
    return parent.left === access && op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment
  }
  if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) {
    return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken
  }
  return ts.isDeleteExpression(parent)
}

/** `props.key`, or `props["key"]` for a key that is not an identifier. */
function propsMemberRead(propsName: string, key: string): string {
  return isIdentifierName(key) ? `${propsName}.${key}` : `${propsName}[${JSON.stringify(key)}]`
}

/** The property key a binding element reads (`{ a }`, `{ a: b }`, `{ 'a-b': c }`), or null for a computed key. */
function bindingElementKey(el: ts.BindingElement): string | null {
  const name = el.propertyName ?? el.name
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text
  return null
}

/**
 * A component-body object destructure. One of the props object (or a
 * component-scope `const` alias of it) — `collectConstant` expands it into
 * one entry per destructured name. A top-level `const` one of another const
 * object — {@link collectConstDestructure}. Any other top-level one binds
 * names nothing declares, so it is refused ({@link refuseBodyDestructure}).
 */
function collectBodyDestructure(decl: ts.VariableDeclaration, flags: ts.NodeFlags, isTopLevel: boolean, ctx: AnalyzerContext): void {
  if (destructuresPropsObject(decl, ctx)) {
    refuseNestedPropsBindings(decl.name, decl, ctx)
    collectConstant(decl, ctx, false, (flags & ts.NodeFlags.Let) !== 0 ? 'let' : 'const')
  } else if (isTopLevel && !((flags & ts.NodeFlags.Const) !== 0 && collectConstDestructure(decl, ctx))) {
    refuseBodyDestructure(decl, flags, ctx)
  }
}

/** A nested pattern has no shared binding for its intermediate object or its leaves. */
function refuseNestedPropsBindings(
  pattern: ts.ObjectBindingPattern,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration,
  ctx: AnalyzerContext,
): void {
  for (const element of pattern.elements) {
    if (ts.isIdentifier(element.name)) continue
    ctx.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `The destructure \`${declaration.getText(ctx.sourceFile)}\` has no compiled form: nested props bindings are unsupported.`,
      loc: getSourceLocation(element, ctx.sourceFile, ctx.filePath),
      suggestion: { message: 'Bind the outer prop and read its fields explicitly.' },
    })
  }
}

/**
 * BF101 for a component-body object destructure no backend binds (#3854):
 * a `let` one, one whose source is not an identifier naming a const object
 * (`getConf()`, `props.nested`, an imported name), or one with an element
 * that has no const form (a rest element, a non-literal default, a computed
 * key). The compiler rebuilds the body from what it collects, so such a
 * statement used to be dropped, leaving its names unbound in every output.
 */
function refuseBodyDestructure(decl: ts.VariableDeclaration, flags: ts.NodeFlags, ctx: AnalyzerContext): void {
  ctx.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `The destructure \`${decl.getText(ctx.sourceFile)}\` has no compiled form: ${bodyDestructureRefusalReason(decl, flags, ctx)}.`,
    loc: getSourceLocation(decl, ctx.sourceFile, ctx.filePath),
    suggestion: {
      message:
        'Destructure the props object or a `const` object declared before it, with plain or literal-defaulted elements; or read the values directly (`const a = getConf().a`).',
    },
  })
}

/** Why {@link refuseBodyDestructure} refuses `decl`, for its message. */
function bodyDestructureRefusalReason(decl: ts.VariableDeclaration, flags: ts.NodeFlags, ctx: AnalyzerContext): string {
  if ((flags & ts.NodeFlags.Const) === 0) return 'only a `const` destructure is collected'
  let source: ts.Expression | undefined = decl.initializer
  while (source && ts.isParenthesizedExpression(source)) source = source.expression
  if (!source || !ts.isIdentifier(source)) return 'its source is not a plain name'
  if (!isConstObjectSource(source.text, decl, ctx)) return `\`${source.text}\` is not the props object or a \`const\` object declared before it`
  return 'an element is a rest element, has a non-literal default, or has a computed key'
}

/**
 * A component-body `const` object destructure of a const object or of the
 * rest props (`const conf = { tone: 'info' }; const { tone } = conf`,
 * `const { tone } = rest`, `const { a: { b } } = MODULE_CONF`). It binds
 * each name to the path it reads off the source, so it is collected as one
 * const per binding, exactly as if the source had written
 * `const tone = conf.tone`: every backend then reads it through the same
 * const handling as any other computed const, instead of reading a name
 * nothing declares.
 *
 * The source is an identifier the destructure statement sees as a const
 * object: the rest props binding, a component-body `const` declared before
 * the statement, or a module `const` no component binding shadows. A binding
 * element may rename (`{ tone: t }`), nest an object pattern, or default to
 * a literal (`{ tone = 'x' }` reads `conf.tone === undefined ? 'x' :
 * conf.tone`). False, collecting nothing, for any other source or a
 * statement with any other element (a rest element, a computed key, an
 * array pattern, a non-literal default); the caller refuses it.
 */
function collectConstDestructure(decl: ts.VariableDeclaration, ctx: AnalyzerContext): boolean {
  if (!ts.isObjectBindingPattern(decl.name) || !decl.initializer) return false
  let source: ts.Expression = decl.initializer
  while (ts.isParenthesizedExpression(source)) source = source.expression
  if (!ts.isIdentifier(source) || !isConstObjectSource(source.text, decl, ctx)) return false
  // A rest a body destructure of the props object binds holds the props
  // object's keys minus the ones that destructure takes: its key reads are
  // the props object's, and a taken key reads `undefined`.
  const bodyRest = source.text === ctx.restPropsName && ctx.restPropsOmittedKeys && ctx.propsObjectName
  const path = bodyRest ? ctx.propsObjectName! : source.text
  const bindings: ConstDestructureBinding[] = []
  if (!collectConstDestructureBindings(decl.name, path, bindings)) return false
  const loc = getSourceLocation(decl, ctx.sourceFile, ctx.filePath)
  for (const { name, key, value: read, fallback } of bindings) {
    const value = bodyRest && ctx.restPropsOmittedKeys!.includes(key) ? (fallback ?? 'undefined') : read
    ctx.localConstants.push({
      name,
      value,
      parsed: parseExpression(`(${value})`),
      declarationKind: 'const',
      isExported: false,
      type: null,
      loc,
      freeIdentifiers: new Set([path]),
      origin: { phase: 'hydrate', scope: 'init', effect: 'pure' },
    })
  }
  return true
}

/**
 * Whether `name`, read by the destructure `use`, names a const object (see
 * {@link collectConstDestructure}): the rest props, a component-body `const`
 * declared before `use`, or a module `const` that no component binding
 * shadows.
 */
function isConstObjectSource(name: string, use: ts.VariableDeclaration, ctx: AnalyzerContext): boolean {
  if (name === ctx.restPropsName) return true
  const body = ctx.componentBodyBlock
  if (body === null || !isComponentBodyStatementDeclaration(use, body)) return false
  const local = componentConstDeclaration(name, body)
  if (local !== null) return local.pos < use.pos && ts.isIdentifier(local.name)
  if (componentBodyBindsName(name, body) || ctx.propsObjectName === name) return false
  if (ctx.propsObjectName === null && ctx.propsParams.some(p => p.name === name)) return false
  return ctx.localConstants.some(c => c.isModule && c.name === name && (c.declarationKind ?? 'const') === 'const')
}

/** Whether a direct statement of `body` declares `name` (any binding form, `let` included). */
function componentBodyBindsName(name: string, body: ts.Block): boolean {
  for (const stmt of body.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === name) return true
    if (!ts.isVariableStatement(stmt)) continue
    for (const d of stmt.declarationList.declarations) {
      if (bindingNameDeclares(d.name, name)) return true
    }
  }
  return false
}

function bindingNameDeclares(binding: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(binding)) return binding.text === name
  return binding.elements.some(el => !ts.isOmittedExpression(el) && bindingNameDeclares(el.name, name))
}

/** One const a {@link collectConstDestructure} binding element binds. */
interface ConstDestructureBinding {
  name: string
  /** What it reads off the source path. */
  value: string
  /** The key of the destructure's own element it sits under. */
  key: string
  /** The source text of its literal default, if any. */
  fallback?: string
}

/**
 * The `{ name, value }` const each element of `pattern` binds, read off
 * `path` (see {@link collectConstDestructure}), with the key of `pattern`'s
 * own element it sits under. False when an element has no such const form.
 */
function collectConstDestructureBindings(
  pattern: ts.ObjectBindingPattern,
  path: string,
  out: ConstDestructureBinding[],
  topKey?: string,
): boolean {
  for (const el of pattern.elements) {
    const key = el.dotDotDotToken ? null : bindingElementKey(el)
    if (key === null) return false
    const access = isIdentifierName(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`
    if (ts.isObjectBindingPattern(el.name) && !el.initializer) {
      if (!collectConstDestructureBindings(el.name, access, out, topKey ?? key)) return false
      continue
    }
    if (!ts.isIdentifier(el.name)) return false
    const fallback = el.initializer ? literalDefaultText(el.initializer) : undefined
    if (fallback === null) return false
    const value = fallback === undefined ? access : `${access} === undefined ? ${fallback} : ${access}`
    out.push({ name: el.name.text, value, key: topKey ?? key, ...(fallback !== undefined && { fallback }) })
  }
  return true
}

/** Whether `key` is spelled as an identifier, so `obj.key` reads it. */
function isIdentifierName(key: string): boolean {
  const chars = [...key]
  return chars.length > 0 && chars.every((ch, i) => {
    const code = ch.codePointAt(0)!
    return i === 0 ? ts.isIdentifierStart(code, ts.ScriptTarget.Latest) : ts.isIdentifierPart(code, ts.ScriptTarget.Latest)
  })
}

/** The source text of a literal default (`'x'`, `1`, `-1`, `true`, `null`), or null for any other one. */
function literalDefaultText(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return JSON.stringify(node.text)
  if (ts.isNumericLiteral(node)) return node.text
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return `-${node.operand.text}`
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return 'true'
  if (node.kind === ts.SyntaxKind.FalseKeyword) return 'false'
  if (node.kind === ts.SyntaxKind.NullKeyword) return 'null'
  return null
}

/** {@link propDefaultReadOf} for a body destructure's binding (`const { label: text = 'x' } = props`). */
function bodyBindingRead(
  localName: string,
  sourceKey: string,
  defaultFields: Pick<ParamInfo, 'defaultValue' | 'defaultContainsArrow' | 'defaultParts'> | undefined,
): PropDefaultRead {
  return propDefaultReadOf({
    name: localName,
    ...(sourceKey !== localName && { sourceName: sourceKey }),
    ...defaultFields,
  })
}

/** The fields a later default's `param` part needs to read `p` (`PropDefaultRead`). */
function propDefaultReadOf(p: PropDefaultRead): PropDefaultRead {
  return {
    name: p.name,
    ...(p.sourceName !== undefined && { sourceName: p.sourceName }),
    ...(p.defaultValue !== undefined && { defaultValue: p.defaultValue }),
    ...(p.defaultContainsArrow && { defaultContainsArrow: p.defaultContainsArrow }),
    ...(p.defaultParts && { defaultParts: p.defaultParts }),
  }
}

function collectConstant(
  node: ts.VariableDeclaration,
  ctx: AnalyzerContext,
  _isModule: boolean,
  declarationKind: 'const' | 'let' = 'const',
  isExported: boolean = false
): void {
  // Body-level destructure from `props` — e.g.
  //   const { org, projectNumber } = props
  // The standard collector below only handles plain identifier names. Without
  // expanding the destructure here, downstream emit drops it entirely (the
  // user's source destructure isn't preserved verbatim — emit-stage rebuilds
  // declarations from `localConstants`). Expand into one `localConstants`
  // entry per destructured name, valued `props.X`, so the late-stage
  // props-object rename turns them into `const X = _p.X` in the init body.
  if (!_isModule && ctx.propsObjectName !== null && destructuresPropsObject(node, ctx)) {
    // Always the props object's own name, even when the destructure reads
    // it through a `const` alias (`const p = props; const { x } = p`), so
    // every downstream `props.X` recognizer sees one spelling.
    const propsName = ctx.propsObjectName
    // Bindings already destructured by this pattern, by local name: a later
    // default reads them (`const { off = false, on = off } = props`, #3531).
    const earlier = new Map<string, PropDefaultRead>()
    collectBodyRestBinding(node.name, ctx)
    for (const el of node.name.elements) {
      if (!ts.isBindingElement(el) || !ts.isIdentifier(el.name) || el.dotDotDotToken) continue
      const localName = el.name.text
      const sourceKey = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : localName
      // Shared with the #2943 `ParamInfo` overlay below so "what does this
      // default look like" (source text, `defaultContainsArrow`) has one
      // computation, not two independently-drifting ones.
      const defaultFields = el.initializer ? bindingElementDefaultFields(el.initializer, ctx, earlier) : undefined
      earlier.set(localName, bodyBindingRead(localName, sourceKey, defaultFields))
      const baseValue = `${propsName}.${sourceKey}`
      // Parenthesize an arrow/function-expression default (#2940) — `??`
      // binds tighter than an arrow head, so a bare `props.fmt ?? (v) =>
      // ...` is a SyntaxError in the emitted JS. Same rule
      // `propReadFallback` already applies to every other live prop read.
      const value = defaultFields?.defaultValue !== undefined
        ? `${baseValue} ?? ${coalesceDefaultText(defaultFields.defaultValue, defaultFields.defaultContainsArrow)}`
        : baseValue
      const freeIdentifiers = el.initializer ? extractFreeIdentifiersFromNode(el.initializer) : new Set([propsName])
      // Structured parse of `value`, same as the plain-identifier branch
      // below (#2724 review finding): without this, a RENAMED destructure
      // (`const { items: rows } = props`) left `parsed` undefined forever,
      // so `isArrayExprDirectPropRef`'s member-access recognition (which
      // reads `.parsed`, not `.name`) never saw it — `rows` stayed
      // classified `isStaticArray: true` even though it's `props.items`
      // itself. Since #2835, the name-only branch reads `boundPropNames`
      // (empty for a whole-`props`-param component) rather than the
      // type-member-name set, so this `.parsed` is the only path for the
      // un-renamed case too, not just the rename case. `parseExpression`
      // naturally keeps a defaulted destructure (`value` ends in
      // `?? <default>`) OUT of the
      // `kind: 'member'` shape (it parses as a logical-or instead), which
      // is what keeps that case correctly static per #2806.
      const parsed = parseExpression(`(${value.trim()})`)
      ctx.localConstants.push({
        name: localName,
        value,
        parsed,
        declarationKind,
        isExported,
        type: null,
        loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
        freeIdentifiers,
        containsArrow: defaultFields?.defaultContainsArrow,
        // Body-level destructure-from-props is collected only when
        // _isModule === false; binding lives in init scope.
        origin: { phase: 'hydrate', scope: 'init', effect: 'pure' },
        propsDestructure: { sourceKey },
      })

      // #2943: a BODY destructure's default (`const { label = 'none' } =
      // props`) has no other way to reach `ParamInfo.defaultValue` —
      // `extractPropsFromTypeMembers` builds `propsParams` purely from the
      // TYPE annotation, which has no notion of a body-level default. Every
      // downstream consumer that reads `ParamInfo.defaultValue`/`.optional`
      // (each adapter's "does this attribute need a presence guard"
      // classification, `extractSsrDefaults`'s SSR-stash seed, the
      // CSR-fresh-mount `template:` lambda) needs the default visible here,
      // on the SAME shared `ParamInfo` the parameter-destructured form
      // already populates via `bindingElementDefaultFields` above — not on
      // a second, parallel structure only the CSR lambda used to consult.
      //
      // A `let` binding or one `markMutatedConstants` later flags as
      // mutated is still a perfectly valid default AT its declaration —
      // this is a static, compile-time fact about the source, not a
      // liveness question, so (unlike `resolveBodyPropAliases`'s
      // `requireLiveRewriteSafe` gate) nothing here excludes them.
      if (el.initializer && defaultFields) {
        const existing = ctx.propsParams.find(p => !p.isRest && p.sourceName === undefined && p.name === sourceKey)
        if (localName === sourceKey) {
          // Unrenamed: overlay onto the type-member entry `sourceKey`
          // already has (or synthesize one for an untyped `props` param,
          // matching the parameter-destructured form's own `unknown`
          // fallback for an unannotated `{ x = 1 }`). Never clobber a
          // default some earlier binding element already established.
          if (existing) {
            if (existing.defaultValue === undefined) Object.assign(existing, { optional: true, ...defaultFields })
          } else {
            ctx.propsParams.push({ name: localName, type: { kind: 'unknown', raw: 'unknown' }, optional: true, ...defaultFields })
          }
        } else if (!ctx.propsParams.some(p => p.name === localName)) {
          // Renamed (`const { label: text = 'none' } = props`): ADD a
          // second entry rather than replacing `sourceKey`'s — a bare
          // `props.label` read elsewhere in the same component is still a
          // real, separately-classified binding (no default, needs its own
          // presence guard / stash entry), and `text` needs `sourceName` so
          // every `sourceName ?? name` consumer resolves the caller-facing
          // key correctly.
          ctx.propsParams.push({
            name: localName,
            type: existing?.type ?? { kind: 'unknown', raw: 'unknown' },
            optional: true,
            sourceName: sourceKey,
            ...defaultFields,
          })
        }
      }
    }
    return
  }

  if (!ts.isIdentifier(node.name)) return

  // Skip if it's a signal, memo, captured effect disposer, or one of the
  // signal AST-shape variants (index-access / tuple-ref). The primary path
  // in visitComponentBody catches these first, but the belt-and-suspenders
  // check guards direct callers (e.g., the module-level path at line 366)
  // from double-collecting.
  if (isSignalDeclaration(node, ctx) || isMemoDeclaration(node, ctx)) return
  if (isSignalTupleDeclaration(node)) return
  if (isSignalIndexAccess(node, ctx) !== null) return
  if (isEffectDisposerCapture(node, ctx)) return

  const isModule = _isModule
  const name = node.name.text
  const initializer = constantInitializer(node, declarationKind, ctx)
  let value = initializer
    ? ctx.getJS(initializer)
    : undefined
  // The source text, types included, for `.tsx` output: the applied arrow
  // `initializer` stands for evaluates to the same value.
  const typedValue = node.initializer
    ? node.initializer.getText(ctx.sourceFile)
    : undefined

  // Detect JSX initializers and store AST nodes for IR-level inlining (#547)
  let isJsx = false
  let isJsxFunction = false
  if (initializer) {
    let init: ts.Expression = initializer
    while (ts.isParenthesizedExpression(init)) init = init.expression
    if (ts.isJsxElement(init) || ts.isJsxSelfClosingElement(init) || ts.isJsxFragment(init)) {
      isJsx = true
      ctx.jsxConstants.set(name, init)
    } else if (initializerShapeContainsJsx(init)) {
      // Non-root JSX initializer (ternary / `&&` / `||` / `??` whose
      // operand is JSX). Stored here so `transformExpressionInner` can
      // inline at the use site instead of leaving the bare identifier
      // in the emitted client JS — the same way pure-JSX literals are
      // inlined via `jsxConstants`, but routed through the JSX-
      // expression dispatcher so the conditional / binary shape lowers
      // to IRConditional (with `clientOnly` preserved when applicable)
      // (#1409 follow-up).
      ctx.inlineableJsxConsts.set(name, init)
    } else if (isMapLikeCallWithJsx(init)) {
      // .map() / .flatMap() calls whose callbacks contain JSX (#1554).
      // The callback arrow blocks `initializerShapeContainsJsx` (by
      // design — arbitrary nested arrows shouldn't be inlined), but
      // map/flatMap callbacks ARE the JSX-bearing content. Inline at
      // the use site so `transformMapCall` compiles the JSX.
      //
      // NOT marked `isJsx = true`: that would unconditionally suppress
      // the const from init emission, breaking cases where the variable
      // is also referenced outside JSX-child position (e.g.
      // `children.length`). Instead, rely on the natural
      // `usedIdentifiers` gate in `classifyConstant` — when the
      // variable is only used as a JSX child, the inlining removes it
      // from the reference graph, so the classifier skips it without
      // `isJsx`.
      ctx.inlineableJsxConsts.set(name, init)
    }

    // Detect arrow function constants with JSX return (#569)
    if (ts.isArrowFunction(init)) {
      const arrowBody = init.body
      if (ts.isBlock(arrowBody)) {
        const jsxReturn = extractSingleJsxReturn(arrowBody)
        if (jsxReturn) {
          isJsxFunction = true
          ctx.jsxFunctions.set(name, {
            jsxReturn,
            params: init.parameters.map(p => p.name.getText(ctx.sourceFile)),
          })
        } else {
          const multi = extractMultiReturnJsxBranches(arrowBody)
          if (multi) {
            isJsxFunction = true
            ctx.jsxMultiReturnFunctions.set(name, {
              ...multi,
              params: init.parameters.map(p => p.name.getText(ctx.sourceFile)),
            })
          }
        }
      } else {
        // Implicit return: () => <div>...</div>
        let body: ts.Expression = arrowBody
        while (ts.isParenthesizedExpression(body)) body = body.expression
        if (ts.isJsxElement(body) || ts.isJsxSelfClosingElement(body) || ts.isJsxFragment(body)) {
          isJsxFunction = true
          ctx.jsxFunctions.set(name, {
            jsxReturn: body,
            params: init.parameters.map(p => p.name.getText(ctx.sourceFile)),
          })
        }
      }
    }
  }

  // Extract structured branch info from ternary initializers
  let valueBranches: string[] | undefined
  if (initializer) {
    let inner: ts.Expression = initializer
    while (ts.isParenthesizedExpression(inner)) inner = inner.expression
    if (ts.isConditionalExpression(inner)) {
      valueBranches = extractValueBranches(initializer, ctx)
    }
  }

  // Get type from annotation or infer
  let type: TypeInfo | null = null
  if (node.type) {
    type = typeNodeToTypeInfo(node.type, ctx.sourceFile)
  } else if (value) {
    type = inferConstantType(value)
  }

  const freeIdentifiers = initializer
    ? extractFreeIdentifiersFromNode(initializer)
    : undefined

  // Compute AST-derived flags for Phase 2 optimization
  const containsArrow = initializer ? nodeContainsArrow(initializer) : false
  let unwrappedInitializer: ts.Expression | undefined = initializer
  while (unwrappedInitializer && (ts.isParenthesizedExpression(unwrappedInitializer) || ts.isAsExpression(unwrappedInitializer) || ts.isSatisfiesExpression(unwrappedInitializer))) {
    unwrappedInitializer = unwrappedInitializer.expression
  }
  const isFunctionValue = unwrappedInitializer !== undefined &&
    (ts.isArrowFunction(unwrappedInitializer) || ts.isFunctionExpression(unwrappedInitializer))
  const systemConstructKind = initializer ? getSystemConstructKind(initializer) : undefined

  // Pre-transform bare prop refs for template inlining (#807). Two
  // distinct cases:
  //
  //  1) Destructured-arg components — `function Foo({ org }: Props)`.
  //     There's no `props` object (`propsObjectName` is undefined); the
  //     bare names came directly from the param destructure, so every
  //     `propsParams` name is fair game for rewriting.
  //
  //  2) `(props)`-arg components that ALSO body-destructure props — i.e.
  //     `function Foo(props: Props) { const { org } = props; ... }`. Here
  //     bare `org` references in dependant consts (e.g.
  //     `const cacheKey = ` desk-${org}` `) need to become `_p.X` for the
  //     standalone template AND in the init body, otherwise the minifier
  //     collapses const declarations and TDZ-throws on the bare ref.
  //     CRITICAL: only the BODY-DESTRUCTURED prop names are eligible — a
  //     plain `(props)`-arg component without body destructure (e.g.
  //     `function Cmd(props) { const handleMount = (el) => { const value
  //     = ...; el.setAttribute('data-value', value) } }`) must NOT have
  //     its nested-scope local bindings rewritten just because the local
  //     name happens to match a prop key. `rewriteBarePropRefs` is not
  //     scope-aware, so we have to gate eligibility upstream.
  let templateValue: string | undefined
  let deferredTemplateValue: DeferredConstTemplateValue | undefined
  if (value && ctx.propsParams.length > 0 && initializer) {
    if (!ctx.propsObjectName) {
      // Case 1: destructured-arg — all propsParams are bare locals. Each
      // read is the template's read of the prop (`templatePropReads`), which
      // the completed body decides (a body binding declared later can make a
      // default unbindable), so the rewrite is deferred to it. Local →
      // caller-facing key (#2524 CSR half): only these entries carry
      // `sourceName`.
      const propNames = new Set(ctx.propsParams.map(p => p.name))
      deferredTemplateValue = { text: value, node: initializer, propNames, propAliases: buildPropAliasMap(ctx.propsParams) }
    } else {
      // Case 2: `(props)`-arg — a default-free `props.X` read of each
      // body-destructured pure alias (`bodyAliasPropNames`).
      const propNames = bodyAliasPropNames(ctx)
      const rewritten = propNames.size > 0 ? rewriteBarePropRefs(value, initializer, propNames) : undefined
      if (rewritten !== undefined) {
        // Also rewrite the init-body source so the eventual `const cacheKey
        // = ` desk-${_p.org}` ` form survives minifier const-chain collapse
        // without TDZ-throwing on a bare `${org}`.
        templateValue = rewritten
        value = rewritten
      }
    }
  }

  // Structure a module-scope constant's value for adapters (Roadmap A). Only
  // module consts are carried — they're the ones adapters resolve as
  // compile-time records (e.g. a `strokePaths` icon map). Parse the
  // PARENTHESISED value so a bare object literal (`{ … }`), which TS reads as
  // a block at statement position, resolves to an `object-literal` instead of
  // failing. Best-effort and inert for inlined JSX (no usable value tree).
  //
  // Carried for component-scope consts too (#2018 P5): the Go constructor
  // lowerers (`lowerCtorExpr`, helper inlining) read this single generic tree —
  // which now models the multi-param-arrow and regex shapes the former
  // Go-only `parsed2` carried — to inline a derived component const's value
  // (`base || '/'`) recursively. Best-effort; an unrepresentable shape leaves
  // `parsed` undefined and consumers fall back to the string.
  const parsed =
    value && !isJsx && !isJsxFunction
      ? parseExpression(`(${value.trim()})`)
      : undefined

  const constant: ConstantInfo = {
    name,
    value,
    parsed,
    typedValue: typedValue !== value ? typedValue : undefined,
    typeAnnotation: node.type ? node.type.getText(ctx.sourceFile) : undefined,
    valueBranches,
    declarationKind,
    isExported,
    isModule: isModule || undefined,
    type,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    freeIdentifiers,
    valueUses: classifyValueUses(initializer),
    isJsx,
    isJsxFunction: isJsxFunction || undefined,
    containsArrow: containsArrow || undefined,
    needsOperandGrouping: initializerNeedsGrouping(unwrappedInitializer),
    isFunctionValue: isFunctionValue || undefined,
    callsFunctionLiteral: callsFunctionLiteralFlag(initializer),
    systemConstructKind,
    objectAccessors: objectAccessors(unwrappedInitializer, isModule),
    templateValue,
    origin: {
      phase: isModule ? 'compile' : 'hydrate',
      scope: isModule ? 'module' : 'init',
      effect: 'pure',
    },
  }
  recordIdentityCandidate(constant, initializer, ctx.checker)
  ctx.localConstants.push(constant)
  if (deferredTemplateValue) deferConstTemplateValue(constant, deferredTemplateValue, ctx)
  recordModuleArraySpread(constant, initializer, ctx.moduleArraySpreads)
}

/**
 * The initializer a const is recorded with. `const B = (() => ({ k: V }))()`
 * holds what `const B = { k: V }` holds, so the const is recorded as
 * initialized by the arrow's body and every consumer decides on the body (a
 * template folds `B.k`, #4022). Only a body that evaluates to the same value
 * each time (`repeatableAppliedArrowValue`), and only for a `const`.
 */
function constantInitializer(node: ts.VariableDeclaration, declarationKind: 'const' | 'let', ctx: AnalyzerContext): ts.Expression | undefined {
  if (!node.initializer || declarationKind !== 'const') return node.initializer
  return repeatableAppliedArrowValue(node.initializer, ctx.sourceFile) ?? node.initializer
}

/**
 * `ConstantInfo.objectAccessors`: the methods and getters a read of the
 * object literal reaches, the last entry of a key winning. A spread or a
 * computed key can override any earlier entry, so it forgets them all. A
 * member that can only give nothing (no `return` value, or only `false`,
 * `null`, `undefined` or `''`) is left out: an empty server render of it is
 * what JavaScript shows. So is an async or generator method.
 */
function objectAccessors(initializer: ts.Expression | undefined, isModule: boolean): ObjectAccessor[] | undefined {
  if (isModule || !initializer || !ts.isObjectLiteralExpression(initializer)) return undefined
  const members = new Map<string, ObjectAccessor>()
  for (const property of initializer.properties) {
    const key = property.name
    if (!key || ts.isComputedPropertyName(key)) {
      members.clear()
      continue
    }
    const name = key.text
    // A setter beside a getter leaves the getter as what a read runs.
    if (ts.isSetAccessorDeclaration(property) && members.get(name)?.kind === 'getter') continue
    members.delete(name)
    const member = accessorOf(property, name)
    if (member) members.set(name, member)
  }
  return members.size > 0 ? [...members.values()] : undefined
}

function accessorOf(property: ts.ObjectLiteralElementLike, name: string): ObjectAccessor | null {
  const isGetter = ts.isGetAccessorDeclaration(property)
  if (!isGetter && !ts.isMethodDeclaration(property)) return null
  if (ts.isMethodDeclaration(property) && (property.asteriskToken || property.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword))) return null
  const body = property.body
  if (!body || !returnsSomething(body)) return null
  const only = body.statements.length === 1 ? body.statements[0] : undefined
  const returns = only && ts.isReturnStatement(only) && only.expression ? tsNodeToParsedExpr(only.expression) : undefined
  return { name, kind: isGetter ? 'getter' : 'method', returns }
}

/** Whether a `return` of the function body can give something a template would have to show. */
function returnsSomething(node: ts.Node): boolean {
  if (ts.isFunctionLike(node)) return false
  if (ts.isReturnStatement(node)) return node.expression !== undefined && !isNothingLiteral(node.expression)
  return ts.forEachChild(node, child => returnsSomething(child) || undefined) ?? false
}

function isNothingLiteral(node: ts.Expression): boolean {
  return node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(node) && node.text === 'undefined') || (ts.isStringLiteral(node) && node.text === '')
}

/** `ConstantInfo.callsFunctionLiteral` for the recorded initializer (`constantInitializer`). */
function callsFunctionLiteralFlag(initializer: ts.Expression | undefined): true | undefined {
  if (initializer === undefined || !callsFunctionLiteralInPlace(initializer)) return undefined
  return true
}

// =============================================================================
// Props Extraction
// =============================================================================

function extractProps(param: ts.ParameterDeclaration, ctx: AnalyzerContext): void {
  // Pattern 1: Destructured props - { prop1, prop2 }
  if (ts.isObjectBindingPattern(param.name)) {
    refuseNestedPropsBindings(param.name, param, ctx)
    ctx.propsDestructuring = { loc: getSourceLocation(param, ctx.sourceFile, ctx.filePath) }

    // Resolve each destructured binding's declared type from the param's type
    // annotation, so `{ value }: Props` keeps the same per-prop TypeInfo as the
    // `props: Props` path instead of degrading to `unknown` (which typed
    // adapters emit as `interface{}` + an unchecked assertion). See issue #2150.
    const memberTypes = param.type ? collectMemberTypes(param.type, ctx) : null
    // Bindings already destructured, by local name: a later default reads
    // them (`{ off = false, on = off }`, #3531).
    const earlier = new Map<string, PropDefaultRead>()

    for (const element of param.name.elements) {
      if (ts.isBindingElement(element) && ts.isIdentifier(element.name)) {
        const localName = element.name.text

        // Handle rest props: { ...props }
        if (element.dotDotDotToken) {
          ctx.restPropsName = localName
          continue
        }

        // Aliased bindings (`{ value: v }`) take their type from the source
        // property name, not the local alias.
        const sourcePropName =
          element.propertyName && ts.isIdentifier(element.propertyName)
            ? element.propertyName.text
            : localName
        const member = memberTypes?.get(sourcePropName)
        const resolvedType: TypeInfo = member?.type ?? { kind: 'unknown', raw: 'unknown' }

        const info: ParamInfo = {
          name: localName,
          type: resolvedType,
          ...unresolvedDeclaredType(member),
          ...propLiteralKeys(param.type, sourcePropName, ctx),
          // The type's `?` and a destructure default (`{ x = 1 }`) both mean
          // the caller may omit the prop.
          optional: !!member?.optional || !!element.initializer,
          ...bindingElementDefaultFields(element.initializer, ctx, earlier),
          // Only aliased bindings carry the source key — see ParamInfo.sourceName.
          ...(sourcePropName !== localName && { sourceName: sourcePropName }),
        }
        ctx.propsParams.push(info)
        earlier.set(localName, propDefaultReadOf(info))
      }
    }

    // Compute restPropsExpandedKeys when rest props exist with a type annotation
    if (ctx.restPropsName && param.type) {
      const allKeys = collectTypeKeys(param.type, ctx)
      if (allKeys) {
        const destructuredKeys = new Set(ctx.propsParams.map(p => p.name))
        ctx.restPropsExpandedKeys = allKeys.filter(k => !destructuredKeys.has(k))
      }
    }
  }

  // Pattern 2: Props object - props: Type (SolidJS-style)
  if (ts.isIdentifier(param.name)) {
    ctx.propsObjectName = param.name.text
    ctx.propsObjectTypeOpen = isOpenPropsType(param.type, ctx)

    // Extract properties from the type annotation
    if (param.type) {
      extractPropsFromType(param.type, ctx)
    }
  }

  // Get props type annotation
  if (param.type) {
    ctx.propsType = propsTypeInfo(param.type, ctx.sourceFile)
  }
}

/**
 * The props parameter's `TypeInfo`. `typeNodeToTypeInfo` lowers an inline
 * intersection (`Base & { label: string }`) to `unknown` carrying its
 * constituents in `inherits`; on the props type itself it is recorded as an
 * `object` (the #3938 shape, unchanged here). Nested
 * intersections (a member typed `A & B`) keep `kind: 'unknown'` (#3949).
 * Every other annotation lowers as before.
 */
function propsTypeInfo(typeNode: ts.TypeNode, sourceFile: ts.SourceFile): TypeInfo | null {
  const info = typeNodeToTypeInfo(typeNode, sourceFile)
  if (!info?.inherits) return info
  return { kind: 'object', raw: info.raw, inherits: info.inherits, inheritance: info.inheritance }
}

/** Whether a props object typed `annotation` may hold keys its type does not declare (`collectTypeKeys`). */
function isOpenPropsType(annotation: ts.TypeNode | undefined, ctx: AnalyzerContext): boolean {
  return annotation === undefined || collectTypeKeys(annotation, ctx) === null
}

/**
 * Collect all property key names from a type node.
 * Returns null for open types (extends HTMLAttributes, index signatures, etc.)
 * where static key enumeration is not possible.
 */
function collectTypeKeys(annotation: ts.TypeNode, ctx: AnalyzerContext): string[] | null {
  const typeNode = unwrapParenthesizedType(annotation)
  const literalMembers = typeLiteralMembers(typeNode)
  if (literalMembers) return collectKeysFromMembers(literalMembers, ctx)

  if (ts.isTypeReferenceNode(typeNode)) {
    const typeName = typeNode.typeName.getText(ctx.sourceFile)
    const typeDecl = findTypeDeclaration(typeName, ctx.sourceFile)
    if (!typeDecl) return null // External type — open

    if (ts.isInterfaceDeclaration(typeDecl)) {
      // Interface with extends clause is considered open
      if (typeDecl.heritageClauses && typeDecl.heritageClauses.length > 0) return null
      return collectKeysFromMembers(typeDecl.members, ctx)
    }
    // An alias of an object literal enumerates its keys; any other alias
    // body (an intersection, a union, ...) is considered open.
    const aliasMembers = typeLiteralMembers(typeDecl.type)
    if (aliasMembers) return collectKeysFromMembers(aliasMembers, ctx)
  }

  return null
}

function collectKeysFromMembers(
  members: ts.NodeArray<ts.TypeElement>,
  ctx: AnalyzerContext
): string[] | null {
  const keys: string[] = []
  for (const member of members) {
    // Index signatures make the type open
    if (ts.isIndexSignatureDeclaration(member)) return null
    if (ts.isPropertySignature(member) && member.name) {
      keys.push(member.name.getText(ctx.sourceFile))
    }
  }
  return keys
}

/**
 * Decide whether a member's `TypeInfo` is admissible for
 * `collectMemberTypes`'s destructured-parameter resolution (#2677 —
 * widened from the original string/number/boolean-only gate).
 *
 * #2150 originally restricted the gate to string/number/boolean, because a
 * non-primitive `TypeInfo` there used to mean "the typed adapters will emit
 * an unchecked scalar assertion (`in.X.(int)`) that panics" for a shape the
 * template layer had no representation for. That reasoning does NOT extend
 * to a rich type with a CATALOGUED lowering (#2274: `Date` → the `date`
 * helper): its propsParams `TypeInfo` is consumed only as call-site
 * evidence for `resolveReceiverType` (rich-type-evidence.ts) — never
 * emitted as a concrete field type (`typeInfoToGo`'s `interface` case falls
 * through to `interface{}` for an unbacked host name exactly as `unknown`
 * already did) — so there is no assertion to panic. Gating on
 * `CATALOGUED_RICH_TYPE_NAMES` specifically (not `HOST_RICH_TYPE_NAMES`
 * wholesale) keeps an un-catalogued rich type (`Map`, `Set`, …) at
 * `unknown`, i.e. avoids resurrecting the #2150 mistake for a shape no
 * lowering plugin exists for yet.
 *
 * Nor does it extend to a STRUCTURAL shape (`kind: 'array'` /
 * `kind: 'object'`) any more. `typeNodeToTypeInfo` already builds these
 * fully recursively (`elementType`, `properties`) — the same walk the
 * `props`-object form (`extractPropsFromTypeMembers`) always got — and
 * go-template's `emitSynthPropStructs` (#2674/#2676) synthesizes a real,
 * json-tagged Go struct for any anonymous object type it reaches through
 * `ir.metadata.propsParams[].type`, array-element positions included. A
 * structural `TypeInfo` is representable today, so admitting it here no
 * longer resurrects #2150 either — it lets `propsParams[].type` carry the
 * SAME shape the props-object form already resolved, closing the
 * asymmetry #2677 reports (`{ items }: { items: {...}[] }` degrading to
 * `unknown` while `(props: { items: {...}[] })` resolved fully).
 *
 * `array`/`object` admit only when EVERY reachable leaf resolves — an
 * array's element type and an object's every property type must pass this
 * same check, recursively. A same-file object type referenced by name
 * (`Item` in `items: Item[]`) is checked through its declaration's members
 * (`LocalObjectMemberTypes`) the same way an inline object literal's are.
 * A leaf typed `T | null` / `T | undefined` inside the shape resolves when
 * `T` does (`isNilUnionOfResolvable`). Any other union, a function, or any
 * other named type reachable ANYWHERE inside the shape declines the WHOLE
 * member (not just that one leaf): `collectMemberTypes` is an all-or-nothing gate per
 * member, so a partially-resolvable structural type must still decline —
 * per-field graceful degradation is `typeInfoToGo`'s job downstream, not
 * this gate's.
 *
 * The `object` arm requires `properties` to be PRESENT, not merely falsy-
 * coalesced to `[]` — an absent-members claim and a zero-members claim are
 * different things, and `.every()` on a defaulted-to-`[]` array would admit
 * both identically (vacuously `true`), which is the #2150 failure mode
 * wearing a different hat: a concrete representation with no evidence
 * behind it. `typeNodeToTypeInfo`'s `object` arm DOES omit `properties`
 * entirely in its `synthetic` mode (the checker-driven `tsTypeToTypeInfo`
 * path, used for e.g. `createMemo` inference off a resolved `ts.Type`,
 * which has no source positions for `membersToProperties`' `getText()`).
 * This gate's only caller (`collectMemberTypes`'s `fromMembers`) always
 * calls the NON-synthetic 2-arg form, so `properties` is in practice always
 * at least `[]` here today — but `isResolvableMemberType` is a module-level
 * function, not a closure scoped to that one caller, so it guards the
 * general case rather than trust a caller-specific invariant. A genuinely
 * EMPTY object literal (`{}`, real zero members) DOES resolve — an empty
 * synthesized struct is exactly as faithful a representation as the type
 * itself claims, nothing is being guessed.
 */
function isResolvableMemberType(
  info: TypeInfo,
  localObjectMembers?: LocalObjectMemberTypes,
  visiting: ReadonlySet<string> = new Set(),
  nested = false,
): boolean {
  const recurse = (t: TypeInfo): boolean => isResolvableMemberType(t, localObjectMembers, visiting, true)
  switch (info.kind) {
    case 'primitive':
      return info.primitive === 'string' || info.primitive === 'number' || info.primitive === 'boolean'
    case 'interface': {
      if (CATALOGUED_RICH_TYPE_NAMES.has(baseTypeName(info.raw))) return true
      // A same-file object type referenced BY NAME (`initial: State`,
      // `items: Item[]`) is the same structural shape as its inline
      // spelling — see `LocalObjectMemberTypes`. A name already on the
      // resolution stack (a recursive type) declines rather than loop.
      if (!localObjectMembers || visiting.has(info.raw)) return false
      const members = localObjectMembers(info.raw)
      if (!members) return false
      const inner = new Set(visiting).add(info.raw)
      return members.every(t => isResolvableMemberType(t, localObjectMembers, inner, true))
    }
    case 'array':
      return !!info.elementType && recurse(info.elementType)
    case 'object':
      return info.properties !== undefined && info.properties.every(prop => recurse(prop.type))
    case 'union':
      // A field or element of a structural shape typed `T | null` /
      // `T | undefined` (`{ label?: string | null }`): the shape itself is
      // resolvable when `T` is, exactly as the `props`-object form already
      // resolves it. Every runtime carries `null` and `undefined` as values
      // (spec/js-undefined-value.md), and the field keeps its union type, so
      // a reader still sees that it may be nil. A top-level member typed
      // with a union still declines.
      return nested && isNilUnionOfResolvable(info, recurse)
    case 'unknown':
      // An inline intersection (`data: A & B`) whose every arm resolves: the
      // same type the `props`-object form (`props: { data: A & B }`) carries,
      // which a backend synthesizes from the arms' merged members.
      return info.inheritance === 'intersection' && !!info.inherits?.length && info.inherits.every(recurse)
    // Functions, other unions and other `unknown`s all decline — see docstring.
    default:
      return false
  }
}

/** A union of `null` / `undefined` with at least one other member, every other member resolvable. */
function isNilUnionOfResolvable(info: TypeInfo, resolves: (t: TypeInfo) => boolean): boolean {
  const isNil = (t: TypeInfo) => t.kind === 'primitive' && (t.primitive === 'null' || t.primitive === 'undefined')
  const members = info.unionTypes ?? []
  const present = members.filter(t => !isNil(t))
  return present.length > 0 && present.length < members.length && present.every(resolves)
}

/**
 * Member types of a same-file, non-generic object type declared by name —
 * an `interface` with no `extends` clause, or a `type X = { … }` alias —
 * or `null` when `name` isn't one (an import, a generic, a union alias, an
 * interface with heritage, or a declaration with a non-property member such
 * as a method or index signature). #3142 follow-up: `{ initial }: {
 * initial: State }` declined to `unknown` while the `props`-object form
 * (`props: { initial: State }`, `extractPropsFromTypeMembers`) resolved
 * `State` — the same destructured-vs-props-object asymmetry #2677 closed
 * for INLINE object shapes, left open for NAMED ones. A named same-file
 * object type is exactly as representable as its inline spelling: it lands
 * in `ir.metadata.typeDefinitions`, and typed adapters already emit a
 * struct for it (go-template's `typeDefinitionToGo`), so admitting it
 * resurrects neither #2150 concern.
 */
type LocalObjectMemberTypes = (name: string) => TypeInfo[] | null

function localObjectMemberTypesFor(ctx: AnalyzerContext): LocalObjectMemberTypes {
  // Each lookup walks the whole source file, and one props annotation can
  // reach the same name many times (`Item` from several `Item[]` members),
  // so answer each name once per annotation.
  const cache = new Map<string, TypeInfo[] | null>()
  const lookup = (name: string): TypeInfo[] | null => {
    // Exactly one declaration, or decline: two `interface State` blocks
    // merge into one type, and checking either half alone could admit a
    // shape whose other half carries a member this gate would refuse.
    const decls = findTypeDeclarations(name, ctx.sourceFile)
    if (decls.length !== 1) return null
    const decl = decls[0]
    if (decl.typeParameters?.length) return null
    let members: ts.NodeArray<ts.TypeElement>
    if (ts.isInterfaceDeclaration(decl)) {
      if (decl.heritageClauses?.length) return null
      members = decl.members
    } else {
      const aliasMembers = typeLiteralMembers(decl.type)
      if (!aliasMembers) return null
      members = aliasMembers
    }
    const types: TypeInfo[] = []
    for (const member of members) {
      if (!ts.isPropertySignature(member) || !member.type) return null
      const info = typeNodeToTypeInfo(member.type, ctx.sourceFile)
      if (!info) return null
      types.push(info)
    }
    return types
  }
  return (name) => {
    if (!cache.has(name)) cache.set(name, lookup(name))
    return cache.get(name) ?? null
  }
}

/**
 * Build a property-name -> { type, optional } map from a props type
 * annotation, for destructured params (`{ value }: Props`) so they carry the
 * same per-prop TypeInfo and optionality the props-object path
 * (`props: Props`) already resolves (#2150, #2259). Returns null for
 * external/unresolvable types.
 *
 * Scope:
 * - Optionality is collected for EVERY member — it feeds the type's `?` into
 *   `propsParams[].optional` alongside a destructure default. Optional
 *   members resolve like required ones: typed adapters no longer need them
 *   degraded to `unknown` -> `interface{}` for attribute omission, because
 *   #2252's nullish-flip machinery supplies the nillable representation
 *   exactly where absence is semantically observable (#2259).
 * - A member resolves a type when it is a PRIMITIVE (string/number/boolean),
 *   a CATALOGUED rich type (`Date`), or a STRUCTURAL shape (array/object,
 *   inline or a same-file object type referenced by name) built entirely
 *   out of those, recursively (#2677), a field of one possibly typed
 *   `T | null` / `T | undefined`. Other unions, functions, and other named
 *   types (imports, generics, `Map`, `Set`, …) are left as `unknown` — see
 *   `isResolvableMemberType`'s own docstring for why the structural cases
 *   are safe to admit and why those three still are not.
 */
/**
 * A destructured binding's member type: `type` when it resolves to a
 * concrete representation (`isResolvableMemberType`), and the declared
 * type as written (`declared`), which `ParamInfo.declaredType` carries when
 * `type` does not resolve.
 */
interface DestructuredMemberType {
  type: TypeInfo | null
  declared: TypeInfo | null
  optional: boolean
}

/** `ParamInfo.declaredType` for a member whose declared type did not resolve to `type`. */
function unresolvedDeclaredType(member: DestructuredMemberType | undefined): Pick<ParamInfo, 'declaredType'> {
  return member && !member.type && member.declared ? { declaredType: member.declared } : {}
}

/** Upper bound on alias / intersection hops a type walk follows, a guard against a cycle. */
const MAX_TYPE_HOPS = 8

/**
 * `ParamInfo.literalKeys` for the member `name` of a props type node: the
 * member's declared type node, found through a type literal, a same-file
 * interface or type alias, or an intersection of those (`{ name: N } &
 * IconProps`), read by {@link literalKeyDomain}. Empty when the member is
 * not found or its type is not such a union.
 */
function propLiteralKeys(typeNode: ts.TypeNode | undefined, name: string, ctx: AnalyzerContext): Pick<ParamInfo, 'literalKeys'> {
  const memberType = typeNode ? memberTypeNode(typeNode, name, ctx, 0) : null
  const literalKeys = memberType ? literalKeyDomain(memberType, ctx) : null
  return literalKeys ? { literalKeys } : {}
}

function memberTypeNode(typeNode: ts.TypeNode, name: string, ctx: AnalyzerContext, hops: number): ts.TypeNode | null {
  if (hops > MAX_TYPE_HOPS) return null
  if (ts.isParenthesizedTypeNode(typeNode)) return memberTypeNode(typeNode.type, name, ctx, hops + 1)
  if (ts.isIntersectionTypeNode(typeNode)) {
    for (const part of typeNode.types) {
      const found = memberTypeNode(part, name, ctx, hops + 1)
      if (found) return found
    }
    return null
  }
  const members = typeLiteralMembers(typeNode)
  if (members) return memberSignatureType(members, name, ctx)
  if (!ts.isTypeReferenceNode(typeNode)) return null
  const decl = findTypeDeclaration(typeNode.typeName.getText(ctx.sourceFile), ctx.sourceFile)
  if (!decl) return null
  if (ts.isInterfaceDeclaration(decl)) return memberSignatureType(decl.members, name, ctx)
  return memberTypeNode(decl.type, name, ctx, hops + 1)
}

function memberSignatureType(members: ts.NodeArray<ts.TypeElement>, name: string, ctx: AnalyzerContext): ts.TypeNode | null {
  for (const member of members) {
    if (ts.isPropertySignature(member) && member.name.getText(ctx.sourceFile) === name) return member.type ?? null
  }
  return null
}

/**
 * The string literals, `null` and `undefined` a type node admits when it
 * admits nothing else (`'ok' | 'err' | undefined`, or a same-file alias of
 * such a union), or null.
 */
function literalKeyDomain(typeNode: ts.TypeNode, ctx: AnalyzerContext, hops = 0): ParamInfo['literalKeys'] | null {
  if (hops > MAX_TYPE_HOPS) return null
  if (ts.isParenthesizedTypeNode(typeNode)) return literalKeyDomain(typeNode.type, ctx, hops + 1)
  if (ts.isTypeReferenceNode(typeNode)) {
    const decl = findTypeDeclaration(typeNode.typeName.getText(ctx.sourceFile), ctx.sourceFile)
    return decl && ts.isTypeAliasDeclaration(decl) ? literalKeyDomain(decl.type, ctx, hops + 1) : null
  }
  if (!ts.isUnionTypeNode(typeNode)) return literalTypeKey(typeNode)
  const keys: string[] = []
  const nullish = new Set<'null' | 'undefined'>()
  for (const part of typeNode.types) {
    const inner = literalKeyDomain(part, ctx, hops + 1)
    if (!inner) return null
    keys.push(...inner.keys)
    for (const n of inner.nullish) nullish.add(n)
  }
  return { keys, nullish: [...nullish] }
}

/** {@link literalKeyDomain} for one non-union, non-reference type node: a string literal, `null` or `undefined`. */
function literalTypeKey(typeNode: ts.TypeNode): ParamInfo['literalKeys'] | null {
  if (typeNode.kind === ts.SyntaxKind.UndefinedKeyword) return { keys: [], nullish: ['undefined'] }
  if (!ts.isLiteralTypeNode(typeNode)) return null
  if (typeNode.literal.kind === ts.SyntaxKind.NullKeyword) return { keys: [], nullish: ['null'] }
  return ts.isStringLiteral(typeNode.literal) ? { keys: [typeNode.literal.text], nullish: [] } : null
}

function collectMemberTypes(
  annotation: ts.TypeNode,
  ctx: AnalyzerContext
): Map<string, DestructuredMemberType> | null {
  const typeNode = unwrapParenthesizedType(annotation)
  const localObjectMembers = localObjectMemberTypesFor(ctx)
  const fromMembers = (
    members: ts.NodeArray<ts.TypeElement>
  ): Map<string, DestructuredMemberType> => {
    const map = new Map<string, DestructuredMemberType>()
    for (const member of members) {
      if (ts.isPropertySignature(member) && member.name) {
        const info = member.type ? typeNodeToTypeInfo(member.type, ctx.sourceFile) : null
        map.set(member.name.getText(ctx.sourceFile), {
          type: info && isResolvableMemberType(info, localObjectMembers) ? info : null,
          declared: info,
          optional: !!member.questionToken,
        })
      }
    }
    return map
  }

  const literalMembers = typeLiteralMembers(typeNode)
  if (literalMembers) return fromMembers(literalMembers)

  if (ts.isTypeReferenceNode(typeNode)) {
    const typeName = typeNode.typeName.getText(ctx.sourceFile)
    const typeDecl = findTypeDeclaration(typeName, ctx.sourceFile)
    if (!typeDecl) return null
    if (ts.isInterfaceDeclaration(typeDecl)) {
      return fromMembers(typeDecl.members)
    }
    const aliasMembers = typeLiteralMembers(typeDecl.type)
    if (aliasMembers) return fromMembers(aliasMembers)
  }

  return null
}

/**
 * Extract props parameters from a type annotation.
 * Supports type literals and type references to local interfaces.
 */
function extractPropsFromType(annotation: ts.TypeNode, ctx: AnalyzerContext): void {
  const typeNode = unwrapParenthesizedType(annotation)
  // Type literal: { prop1: Type1; prop2?: Type2 }
  const literalMembers = typeLiteralMembers(typeNode)
  if (literalMembers) {
    extractPropsFromTypeMembers(literalMembers, ctx)
    return
  }

  // Type reference: PropsType or Interface name
  if (ts.isTypeReferenceNode(typeNode)) {
    const typeName = typeNode.typeName.getText(ctx.sourceFile)

    // Find the type definition in the same file
    const typeDecl = findTypeDeclaration(typeName, ctx.sourceFile)
    if (typeDecl) {
      const members = ts.isInterfaceDeclaration(typeDecl) ? typeDecl.members : typeLiteralMembers(typeDecl.type)
      if (members) extractPropsFromTypeMembers(members, ctx)
    }
  }
}

/**
 * Extract props from interface/type members.
 */
function extractPropsFromTypeMembers(
  members: ts.NodeArray<ts.TypeElement>,
  ctx: AnalyzerContext
): void {
  for (const member of members) {
    if (ts.isPropertySignature(member) && member.name) {
      const propName = member.name.getText(ctx.sourceFile)
      const isOptional = !!member.questionToken
      const propType = member.type
        ? typeNodeToTypeInfo(member.type, ctx.sourceFile)
        : { kind: 'unknown' as const, raw: 'unknown' }

      const literalKeys = member.type ? literalKeyDomain(member.type, ctx) : null
      ctx.propsParams.push({
        name: propName,
        type: propType ?? { kind: 'unknown', raw: 'unknown' },
        ...(literalKeys && { literalKeys }),
        optional: isOptional,
        defaultValue: undefined,
      })
    }
  }
}

/**
 * Every type declaration (interface or type alias) named `typeName` in the
 * source file, in source order. More than one means interface declaration
 * merging (or a name reused in nested scopes).
 */
function findTypeDeclarations(
  typeName: string,
  sourceFile: ts.SourceFile
): Array<ts.InterfaceDeclaration | ts.TypeAliasDeclaration> {
  const result: Array<ts.InterfaceDeclaration | ts.TypeAliasDeclaration> = []

  function visit(node: ts.Node): void {
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && node.name.text === typeName) {
      result.push(node)
      return
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(sourceFile, visit)
  return result
}

/**
 * Find a type declaration (interface or type alias) by name in the source
 * file — the LAST one when the name is declared more than once.
 */
function findTypeDeclaration(
  typeName: string,
  sourceFile: ts.SourceFile
): ts.InterfaceDeclaration | ts.TypeAliasDeclaration | undefined {
  return findTypeDeclarations(typeName, sourceFile).at(-1)
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * The type of an untyped signal seed or memo body: what
 * {@link guessTypeFromText} reads off the ends of its text, except where the
 * parsed tree proves that wrong. `'n=' + tags().length` is guessed a number
 * and `rows().filter(r => tags().includes(r)).join()` a boolean, from an
 * inner operand; both are strings (#4159). `!tags().length` is guessed a
 * number and is a boolean, and `['y', 'z'].length + 1` is guessed an array
 * and is a number.
 *
 * The guess is kept everywhere else, right or not: a type changes how the
 * template adapters lower the value, so only a proven contradiction overrides
 * it.
 */
function inferTypeFromValue(value: string): TypeInfo {
  const guess = guessTypeFromText(value)
  // `Boolean(x.length)` ends in `)`, so the text guess reads nothing off it.
  if (guess.kind === 'unknown' && isBooleanConversion(value)) {
    return { kind: 'primitive', raw: 'boolean', primitive: 'boolean' }
  }
  const checked = guess.kind === 'array' ? 'array' : guess.primitive
  if (checked !== 'array' && checked !== 'number' && checked !== 'boolean') return guess
  const proven = disprovenTypeGuess(value, checked)
  return proven ? { kind: 'primitive', raw: proven, primitive: proven } : guess
}

/**
 * The type of an untyped const: the text guess, with an `array` guess replaced
 * by a proven number or boolean (`['y'].length > 0`). No string replaces it: a
 * local const typed a string is emitted as a template variable, which nothing
 * declares for one the adapter cannot lower.
 */
function inferConstantType(value: string): TypeInfo {
  const guess = guessTypeFromText(value)
  if (guess.kind !== 'array') return guess
  const proven = disprovenTypeGuess(value, 'array')
  if (proven !== 'number' && proven !== 'boolean') return guess
  return { kind: 'primitive', raw: proven, primitive: proven }
}

function guessTypeFromText(value: string): TypeInfo {
  const trimmed = value.trim()

  // Handle ?? fallback: infer type from the right-hand side
  const nullishMatch = trimmed.match(/^.+\?\?\s*(.+)$/)
  if (nullishMatch) {
    return guessTypeFromText(nullishMatch[1])
  }

  // Trailing method/property accesses that transform the operand type.
  // Without these, `createSignal((props.todos ?? []).length)` would fall
  // through to "unknown" and adapters would either pick `interface{}`
  // or copy the underlying array's element type — both worse than the
  // actual `number`. The accessor is the rightmost suffix, so a single
  // regex on the tail is enough; we don't need to fully parse the LHS.
  //
  //   .length / .size       → number
  //   .some(...) / .every(...) / .includes(...)           → boolean
  //   .indexOf(...) / .findIndex(...) / .lastIndexOf(...) → number
  //   .join(...)             → string
  //   .at(...) / .find(...) → unknown (element type; can't recover here)
  if (/\.(length|size)\s*$/.test(trimmed)) {
    return { kind: 'primitive', raw: 'number', primitive: 'number' }
  }
  if (/\.(some|every|includes)\s*\([\s\S]*\)\s*$/.test(trimmed)) {
    return { kind: 'primitive', raw: 'boolean', primitive: 'boolean' }
  }
  if (/\.(indexOf|findIndex|findLastIndex|lastIndexOf)\s*\([\s\S]*\)\s*$/.test(trimmed)) {
    return { kind: 'primitive', raw: 'number', primitive: 'number' }
  }
  // .join() always returns a string in JS, regardless of element type.
  if (/\.join\s*\([\s\S]*\)\s*$/.test(trimmed)) {
    return { kind: 'primitive', raw: 'string', primitive: 'string' }
  }

  // Number
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { kind: 'primitive', raw: 'number', primitive: 'number' }
  }

  // Boolean
  if (trimmed === 'true' || trimmed === 'false') {
    return { kind: 'primitive', raw: 'boolean', primitive: 'boolean' }
  }

  // String
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    return { kind: 'primitive', raw: 'string', primitive: 'string' }
  }

  // Array
  if (trimmed.startsWith('[')) {
    return { kind: 'array', raw: 'unknown[]' }
  }

  // Object
  if (trimmed.startsWith('{')) {
    return { kind: 'object', raw: 'object' }
  }

  // Null/undefined
  if (trimmed === 'null') {
    return { kind: 'primitive', raw: 'null', primitive: 'null' }
  }
  if (trimmed === 'undefined') {
    return { kind: 'primitive', raw: 'undefined', primitive: 'undefined' }
  }

  return { kind: 'unknown', raw: 'unknown' }
}

/**
 * Identifiers that appear as a direct call (`name(...)`) in `code`,
 * collected off a real TS parse — never a regex over the raw text, which
 * false-matches inside comments and string literals (the repo-wide
 * "no regex over JS syntax" rule). A doc comment mentioning
 * `otherSignal()` inside a memo body must NOT become a dependency
 * (phantom `internalValue`/`controlledValue` deps on slider's
 * `percentage`, #2581 review). A raw token scan is not enough either:
 * without a parser driving `reScanTemplateToken`, everything between a
 * substitution's closing `}` and the next backtick is mis-lexed as code
 * (and the template tail swallows real code after it), so a read
 * following a `${...}` template — xyflow's `visibleClass` reading
 * `animated()` after the `${BF_FLOW_EDGE_SELECTED}` line — would vanish.
 */
function collectCalledIdentifiers(code: string): Set<string> {
  const called = new Set<string>()
  const sf = ts.createSourceFile('__deps__.tsx', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX)
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      called.add(node.expression.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return called
}

function extractDependencies(code: string, ctx: AnalyzerContext): string[] {
  const called = collectCalledIdentifiers(code)
  const deps: string[] = []

  // Find signal getter calls: signalName()
  for (const signal of ctx.signals) {
    if (called.has(signal.getter)) {
      deps.push(signal.getter)
    }
  }

  // Find memo calls: memoName()
  for (const memo of ctx.memos) {
    if (called.has(memo.name)) {
      deps.push(memo.name)
    }
  }

  return deps
}

// =============================================================================
// Validation
// =============================================================================

function validateContext(ctx: AnalyzerContext): void {
  // Check for 'use client' directive if any browser-only API is used.
  // Browser-only APIs include signals AND context/portal runtime hooks:
  // their implementations live in `@barefootjs/client/runtime` and require
  // compiler emission to run correctly.
  if (!ctx.hasUseClientDirective) {
    // Env signals (`createSearchParams()`, #2057) are exempt: reading the
    // request query is SSR-safe and hydrates without `use client`, exactly as
    // the pre-#2057 bare `searchParams()` import did (it was not a signal).
    const usesBrowserOnlyApi =
      ctx.signals.some(s => !s.envReader) || importsBrowserOnlyClientApi(ctx)
    if (usesBrowserOnlyApi) {
      ctx.errors.push(
        createError(ErrorCodes.MISSING_USE_CLIENT, {
          file: ctx.filePath,
          start: { line: 1, column: 0 },
          end: { line: 1, column: 0 },
        })
      )
    }
  }

  // A same-scope statement (typically a `for`/`while` loop) may mutate a
  // `localConstants` binding after its declaration — flag those bindings so
  // downstream inlining never re-embeds their stale initializer text (#2910).
  markMutatedConstants(ctx)
  markWrittenBindings(ctx)
  markMutatedModuleConstants(ctx)
  markArraysWrittenThroughReference(ctx)
  // A module const's spread of a literal array const reads as the elements
  // it copies (#3979); after the marks above, which decide what is literal.
  expandModuleArraySpreads(ctx.moduleArraySpreads, ctx.localConstants, node => ctx.getJS(node))
  // A const whose initializer allocates and reads nothing reactive is read
  // as the binding, never re-evaluated at a prop read (#3868).
  markIdentityBoundConstants(ctx)
  writeTemplatePropReads(ctx)

  // BF052: init statements that write to an identifier with no visible
  // declaration cause a ReferenceError in ESM strict mode. Flag them
  // at compile time instead of shipping broken client JS. (#933)
  validateInitStatementReferences(ctx)

  // BF110: flag tuple-destructures that would have been silent runtime
  // failures before factory inlining landed (#931).
  validateReactiveFactoryCalls(ctx)

  // BF115/BF116: flag a RECOGNISED createSignal/createMemo call used with a
  // destructure arity or argument count it doesn't support — the gap
  // validateReactiveFactoryCalls above doesn't cover, since it exists to
  // validate an unrecognised callee and skips createSignal/createMemo
  // unconditionally (#3159).
  validateReactiveFactoryArity(ctx)

  // BF013: flag a reactive primitive invoked through a namespace import
  // that the analyzer could not resolve (#2771) — same "silently dropped,
  // ReferenceError at hydrate" failure shape as BF011.
  validateNamespaceQualifiedPrimitives(ctx)

  // BF003: a `"use client"` file may not import a component from a
  // non-`"use client"` source file (#1501). Server-side knowledge must
  // not transitively cross into the client bundle, and hydration-marker
  // emission requires both sides of the boundary to be compile-aware.
  validateClientImports(ctx)
}

// =============================================================================
// BF003 — Cross-file "use client" import validation
// =============================================================================

/**
 * Enforce the one-way directionality: a `"use client"` file cannot import
 * a JSX-component binding from a file that lacks the `"use client"`
 * directive. The rule is component-scoped — non-JSX value imports
 * (utility functions, constants, etc.) are not flagged, since they have
 * no hydration-marker emission and no server-only-rendering surface that
 * the directive guards.
 *
 * Resolution is best-effort:
 *   - Relative imports (`./foo`, `../foo`) resolve against the file's
 *     directory with the usual `.tsx`/`.ts`/`index.*` extension fallback.
 *   - npm packages (`@barefootjs/...`, bare specifiers) and unresolved
 *     aliased paths (`@/...` without tsconfig paths support) are skipped:
 *     the BF051 check covers the framework-package shape, and aliased
 *     resolution requires shared-program / tsconfig wiring that isn't
 *     guaranteed at this layer.
 *
 * The check fires only on imports whose binding appears as a JSX tag
 * identifier in the current file. This matches the spec language
 * ("Client component cannot import server component") and avoids
 * false-positives on legitimate utility-function imports from
 * non-`"use client"` modules.
 */
function validateClientImports(ctx: AnalyzerContext): void {
  if (!ctx.hasUseClientDirective) return
  if (ctx.imports.length === 0) return

  const jsxComponentTags = collectJsxComponentTags(ctx.sourceFile)
  if (jsxComponentTags.size === 0) return

  // Dedup synchronous fs.stat / readFile across imports within this
  // analyzer call. Same-source imports (`import { A } from './x'` +
  // `import { B } from './x'`) and index.tsx-resolution probes share
  // the cache via the resolved absolute path.
  const resolveCache = new Map<string, string | null>()
  const directiveCache = new Map<string, boolean>()

  for (const imp of ctx.imports) {
    if (imp.isTypeOnly) continue
    if (!isResolvableComponentSource(imp.source)) continue

    const usedAsComponent = imp.specifiers.some(s => {
      if (s.isNamespace) return false
      const local = s.alias ?? s.name
      return jsxComponentTags.has(local)
    })
    if (!usedAsComponent) continue

    let resolvedPath = resolveCache.get(imp.source)
    if (resolvedPath === undefined) {
      resolvedPath = resolveRelativeImportToFile(imp.source, ctx.filePath)
      resolveCache.set(imp.source, resolvedPath)
    }
    if (!resolvedPath) continue

    let hasDirective = directiveCache.get(resolvedPath)
    if (hasDirective === undefined) {
      hasDirective = fileHasUseClientDirective(resolvedPath)
      directiveCache.set(resolvedPath, hasDirective)
    }
    if (hasDirective) continue

    const usedNames = imp.specifiers
      .filter(s => !s.isNamespace && jsxComponentTags.has(s.alias ?? s.name))
      .map(s => s.alias ?? s.name)
    const suggestionTarget = path.relative(path.dirname(ctx.filePath), resolvedPath)

    ctx.errors.push(clientImportingServerError(usedNames, imp.source, imp.loc, suggestionTarget))
  }
}

/** The one BF003 diagnostic, shared by the per-file check above and the
 *  corpus check below so both report the same text. */
function clientImportingServerError(
  usedNames: string[],
  source: string,
  loc: SourceLocation,
  suggestionTarget: string,
): CompilerError {
  return createError(ErrorCodes.CLIENT_IMPORTING_SERVER, loc, {
    severity: 'error',
    message: `Client component cannot import '${usedNames.join("', '")}' from '${source}' — the target file lacks the "use client" directive.`,
    suggestion: {
      message: `Add "use client" at the top of ${suggestionTarget}, or move the component into the importing file.`,
    },
  })
}

/**
 * One component file as the corpus check sees it: where it is, whether it
 * carries `"use client"`, the component names it exports, whether it has a
 * default export, and the component imports its JSX uses
 * (`ComponentFileScan.componentImports`).
 */
export interface ClientImportCorpusRow {
  absPath: string
  isClient: boolean
  exportedComponents: readonly string[]
  hasDefaultExport: boolean
  componentImports: readonly ComponentImportRef[]
}

/**
 * Where a non-relative specifier points, as the build tool resolves it:
 * the `absPath` of the corpus row the import lands on, or `null` when the
 * specifier does not identify one (a package, an alias nobody configured,
 * a file outside the corpus).
 */
export type CorpusImportResolver = (source: string, importerPath: string) => string | null

/**
 * BF003 for imports `validateClientImports` cannot resolve: a `"use client"`
 * file that imports a no-directive component through a non-relative
 * specifier (`@/components/Card`, `@ui/components/ui/card`).
 *
 * A single-file compile cannot tell where such a specifier points: the
 * alias is bundler or tsconfig configuration. So the build tool resolves
 * it (`resolveImport`) against the corpus it discovered, and an import is
 * reported only when that resolution names a no-directive file that
 * exports the imported binding. A specifier the resolver cannot place is
 * never reported: a build error needs the actual import target, not a
 * file that shares its name.
 *
 * Relative imports are skipped: the per-file check already reports them.
 */
export function findAliasedClientImportsOfServerComponents(
  rows: readonly ClientImportCorpusRow[],
  resolveImport: CorpusImportResolver,
): CompilerError[] {
  const byPath = new Map(rows.map(row => [row.absPath, row]))
  const targetOf = (ref: ComponentImportRef, importer: ClientImportCorpusRow) => {
    if (isResolvableComponentSource(ref.source)) return null
    const resolved = resolveImport(ref.source, importer.absPath)
    const target = resolved === null ? undefined : byPath.get(resolved)
    if (!target || target === importer || target.isClient) return null
    return exportsImportedBinding(target, ref) ? target : null
  }

  const errors: CompilerError[] = []
  for (const row of rows) {
    if (!row.isClient) continue
    for (const { ref, target, names } of aliasedServerImports(row, targetOf)) {
      const suggestionTarget = path.relative(path.dirname(row.absPath), target.absPath)
      errors.push(clientImportingServerError(names, ref.source, ref.loc, suggestionTarget))
    }
  }
  return errors
}

/**
 * Whether `target` exports what `ref` imports. A default import matches the
 * module's default export whatever the importer calls it
 * (`import FeatureCard from '@/components/card'`).
 */
function exportsImportedBinding(target: ClientImportCorpusRow, ref: ComponentImportRef): boolean {
  if (ref.importedName === 'default') return target.hasDefaultExport
  return target.exportedComponents.includes(ref.importedName)
}

/** One import declaration of `row` that reaches a no-directive file, with the tags it binds. */
interface AliasedServerImport {
  ref: ComponentImportRef
  target: ClientImportCorpusRow
  names: string[]
}

/** `row`'s aliased imports of no-directive components, one entry per import declaration. */
function aliasedServerImports(
  row: ClientImportCorpusRow,
  targetOf: (ref: ComponentImportRef, importer: ClientImportCorpusRow) => ClientImportCorpusRow | null,
): AliasedServerImport[] {
  const byDeclaration = new Map<string, AliasedServerImport>()
  for (const ref of row.componentImports) {
    const target = targetOf(ref, row)
    if (!target) continue
    const key = `${ref.loc.start.line}:${ref.loc.start.column}`
    const entry = byDeclaration.get(key)
    if (entry) entry.names.push(ref.localName)
    else byDeclaration.set(key, { ref, target, names: [ref.localName] })
  }
  return [...byDeclaration.values()]
}

function isResolvableComponentSource(source: string): boolean {
  // Relative imports — the only specifier shape we can resolve without
  // a program / tsconfig paths context. Aliased imports (`@/...`,
  // workspace packages) are intentionally skipped: those resolve via
  // bundler / shared-program configuration that this layer doesn't
  // currently consume. Worst case here is a false negative; BF003 is
  // additive on top of the existing same-file destructure path.
  return source.startsWith('./') || source.startsWith('../')
}

function collectJsxComponentTags(sourceFile: ts.SourceFile): Set<string> {
  const tags = new Set<string>()
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = node.tagName
      if (ts.isIdentifier(tagName)) {
        const first = tagName.text.charAt(0)
        // PascalCase tags reference component bindings; intrinsic
        // elements (lowercase) are not import targets.
        if (first >= 'A' && first <= 'Z') {
          tags.add(tagName.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return tags
}

// =============================================================================
// Cross-file @client signal scanning
// =============================================================================

/**
 * Regex that matches `/* @client *​/ export const [name1, name2] = createSignal(...)`
 * or `/* @client *​/ export const name = createMemo(...)` in a single line.
 * Captures the binding names.
 */
const CLIENT_EXPORT_SIGNAL_RE =
  /\/\*\s*@client\s*\*\/\s*\n?\s*export\s+const\s+\[([$\w]+)(?:\s*,\s*([$\w]+))?\]\s*=\s*createSignal\b/g
const CLIENT_EXPORT_MEMO_RE =
  /\/\*\s*@client\s*\*\/\s*\n?\s*export\s+const\s+([$\w]+)\s*=\s*createMemo\b/g

/**
 * Scan imported modules for exported `@client` signal/memo bindings.
 * For each relative import in `ctx.imports`, resolve the file path,
 * read it, and regex-scan for `/* @client *​/ export const [getter, setter]
 * = createSignal(...)` patterns. Imported names that match are added to
 * `ctx.importedClientSignalNames`.
 *
 * Uses the same `resolveRelativeImportToFile` + `fs.readFileSync`
 * pattern as the BF003 cross-file directive check.
 */
function scanImportedClientSignals(ctx: AnalyzerContext): void {
  for (const imp of ctx.imports) {
    if (imp.isTypeOnly) continue
    if (!imp.source.startsWith('./') && !imp.source.startsWith('../')) continue

    const resolvedPath = resolveRelativeImportToFile(imp.source, ctx.filePath)
    if (!resolvedPath) continue

    let content: string
    try {
      content = fs.readFileSync(resolvedPath, 'utf8')
    } catch {
      continue
    }

    const exportedClientNames = new Set<string>()
    CLIENT_EXPORT_SIGNAL_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = CLIENT_EXPORT_SIGNAL_RE.exec(content)) !== null) {
      if (m[1]) exportedClientNames.add(m[1])
      if (m[2]) exportedClientNames.add(m[2])
    }
    CLIENT_EXPORT_MEMO_RE.lastIndex = 0
    while ((m = CLIENT_EXPORT_MEMO_RE.exec(content)) !== null) {
      if (m[1]) exportedClientNames.add(m[1])
    }

    if (exportedClientNames.size === 0) continue

    for (const spec of imp.specifiers) {
      if (spec.isDefault || spec.isNamespace) continue
      const importedName = spec.name
      if (exportedClientNames.has(importedName)) {
        ctx.importedClientSignalNames.add(spec.alias ?? importedName)
      }
    }
  }
}

/**
 * Resolve a relative import specifier (`./Zebra`, `../shared/types`) against
 * the importing file's own absolute path to an on-disk source file, trying
 * each of BarefootJS's known extensions and `index.*` forms. Exported (#2992)
 * so an adapter can resolve — and read — a sibling component file on demand,
 * instead of depending on that file having already been compiled and
 * registered a cross-file lookup earlier in the same build.
 */
export function resolveRelativeImportToFile(source: string, fromFile: string): string | null {
  const baseDir = path.dirname(fromFile)
  const candidate = path.resolve(baseDir, source)
  // Source already carries an extension (`./x.tsx`) — try the candidate
  // as-is before falling through to the extension-fallback list, which
  // would otherwise probe `x.tsx.tsx` / `x.tsx.ts` and silently miss.
  const KNOWN_EXTS = ['.tsx', '.ts', '.jsx', '.js']
  const sourceHasExt = KNOWN_EXTS.some(ext => source.endsWith(ext))
  const candidates = sourceHasExt
    ? [candidate]
    : [
        candidate + '.tsx',
        candidate + '.ts',
        candidate + '.jsx',
        candidate + '.js',
        path.join(candidate, 'index.tsx'),
        path.join(candidate, 'index.ts'),
        path.join(candidate, 'index.jsx'),
        path.join(candidate, 'index.js'),
      ]
  for (const c of candidates) {
    try {
      const stat = fs.statSync(c)
      if (stat.isFile()) return c
    } catch {
      // not found — try next
    }
  }
  return null
}

export function fileHasUseClientDirective(filePath: string): boolean {
  let content: string
  try {
    content = fs.readFileSync(filePath, 'utf8')
  } catch {
    // Unreadable — silent skip rather than false-firing BF003.
    return true
  }
  // Match the analyzer's own directive detection on this file: any
  // ExpressionStatement whose expression is the string literal
  // `'use client'` counts, regardless of whether it sits at the
  // directive-prologue position. Enforcing top-of-file placement here
  // would make BF003 fire on files the analyzer itself classifies as
  // client (see use-client-directive-position.test.ts for the pinned
  // permissive-detection behavior).
  const sf = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX,
  )
  let found = false
  function visit(node: ts.Node): void {
    if (found) return
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)) {
      if (node.expression.text === USE_CLIENT_DIRECTIVE) {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/**
 * Flag every `localConstants` entry a same-scope init statement mutates
 * after its declaration (#2910) — see `ConstantInfo.mutatedAfterDeclaration`
 * for why this matters and who reads it. Runs once, after the whole
 * component (and module-level) body has been walked, since the mutating
 * statement is a SEPARATE statement from the declaration and may follow it
 * by any number of lines.
 *
 * Deliberately keyed off BOTH `mutatedIdentifiers` (in-place writes) and
 * `assignedIdentifiers` (whole-binding reassignment, e.g. a `let` later
 * written to): both leave `ConstantInfo.value` stale, and
 * `expandDynamicPropValue` inlines `value` for `let` bindings exactly the
 * same way it does for `const`.
 */
function markMutatedConstants(ctx: AnalyzerContext): void {
  if (ctx.initStatements.length === 0 || ctx.localConstants.length === 0) return

  const mutatedNames = new Set<string>()
  for (const stmt of ctx.initStatements) {
    if (stmt.mutatedIdentifiers) for (const name of stmt.mutatedIdentifiers) mutatedNames.add(name)
    if (stmt.assignedIdentifiers) for (const name of stmt.assignedIdentifiers) mutatedNames.add(name)
  }
  if (mutatedNames.size === 0) return

  for (const constant of ctx.localConstants) {
    if (mutatedNames.has(constant.name)) constant.mutatedAfterDeclaration = true
  }
}

type BindingWriteSite = ReturnType<typeof collectModuleReferenceWrites>['sites'][number]

function isAggregateLet(constant: ConstantInfo): boolean {
  return constant.declarationKind === 'let' && isAggregateLiteral(constant)
}

/**
 * Flag every array const, a literal or a copy (`LIST.slice()`), that the file
 * writes or lets escape under any name (`const a = HEAD; a[0] = 'x'`,
 * `fill(HEAD)`). The marks above follow a copy only under its own name.
 */
function markArraysWrittenThroughReference(ctx: AnalyzerContext): void {
  const arrays = ctx.localConstants.filter(c => c.parsed?.kind === 'array-literal' || c.parsed?.kind === 'array-method')
  if (arrays.length === 0) return
  const { sites } = collectModuleReferenceWrites(ctx.sourceFile, ctx.componentNode?.body, arrays, isNonReferenceIdentifierPosition)
  for (const { origin, kind, node } of sites) {
    // `concat` only reads the array passed to it.
    if (kind === 'escape' && isConcatArgument(node)) continue
    const written = arrays.find(c => c === origin)
    if (written) markWrittenThroughReference(written)
  }
}

function isConcatArgument(node: ts.Node): boolean {
  const callee = argumentCall(node as ts.Expression)?.expression
  return !!callee && ts.isPropertyAccessExpression(callee) && callee.name.text === 'concat'
}

/** Module initialization is outside the component's init statements. */
function markMutatedModuleConstants(ctx: AnalyzerContext): void {
  const constants = ctx.localConstants.filter(c => c.isModule || isAggregateLet(c))
  const { sourceFile } = ctx
  preserveModuleUsing(sourceFile, constants)
  const { sites, emissions, capture } = collectModuleReferenceWrites(sourceFile, ctx.componentNode?.body, constants, isNonReferenceIdentifierPosition)
  for (const site of sites) {
    markBindingWriteSite(site)
    if (site.eager && site.origin.isModule) emissions.add(site.node)
  }
  const statements = [...capture(emissions)].filter(node => !isGeneratedComponent(node))
  if (statements.length) ctx.moduleWriteStatements = statements.map(node => moduleWriteStatement(node, ctx))
}

function isGeneratedComponent(node: ts.Node): boolean {
  return isComponentFunction(node) || ts.isVariableDeclaration(node) && isArrowComponentFunction(node)
}

function moduleWriteStatement(node: ts.Node, ctx: AnalyzerContext) {
  const variable = ts.isVariableDeclaration(node)
  const prefix = variable ? moduleDeclarationPrefix(node) : ''
  return {
    moduleDeclaration: keepsModuleScope(node) ? true as const : undefined,
    preferStructured: variable ? ts.isIdentifier(node.name) && (node.parent.flags & ts.NodeFlags.BlockScoped) !== 0
      : ts.isFunctionDeclaration(node) && !node.asteriskToken,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    tsx: tsxSourceText(prefix + node.getText(ctx.sourceFile)),
    untypedTsx: tsxSourceText(prefix + reconstructWithoutTypes(node, ctx.sourceFile, ctx.typeExcludeRanges)),
  }
}

function moduleDeclarationPrefix(decl: ts.VariableDeclaration): string {
  const list = decl.parent
  const exported = ts.isVariableStatement(list.parent) && list.parent.modifiers?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword)
  const keyword = list.getFirstToken()!.getText()
  return `${exported ? 'export ' : ''}${(list.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing ? 'await using' : keyword} `
}

function preserveModuleUsing(sourceFile: ts.SourceFile, constants: ConstantInfo[]): void {
  const bindings = new Map(constants.filter(constant => constant.isModule).map(constant => [constant.name, constant]))
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Using)) continue
    const { declarations, flags } = statement.declarationList
    const keyword = (flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing ? 'await using' : 'using'
    for (const { name } of declarations) {
      const constant = ts.isIdentifier(name) ? bindings.get(name.text) : undefined
      if (constant) constant.declarationKind = keyword
    }
  }
}

function keepsModuleScope(node: ts.Node): boolean {
  return ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node) ||
    ts.isVariableDeclaration(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node)
}

function markBindingWriteSite(site: BindingWriteSite): void {
  const constant = site.origin
  if (isAggregateLiteral(constant) || site.direct && site.kind !== 'escape') {
    if (constant.isModule) markModuleWrite(constant, site)
    else constant.reassigned = true
  }
}

function markModuleWrite(constant: ConstantInfo, site: BindingWriteSite): void {
  const assigned = site.kind === 'assignment'
  if (constant.declarationKind === 'let' && (assigned || isAggregateLet(constant))) {
    constant.moduleReassigned = true
  }
  if (site.eager || (constant.declarationKind === 'const' && assigned)) {
    constant.mutatedAfterDeclaration = true
  }
  if (site.eager && assigned && isInModuleControlFlow(site.node)) {
    constant.moduleReassignedInControlFlow = true
  }
}

function isInModuleControlFlow(target: ts.Node): boolean {
  const statement = ts.findAncestor(target, node => ts.isSourceFile(node.parent))
  return !!statement && (ts.isIterationStatement(statement, false) || ts.isIfStatement(statement) ||
    ts.isSwitchStatement(statement) || ts.isTryStatement(statement))
}

/**
 * Flag the component-scope bindings the component writes anywhere in its
 * body, nested functions and markup included (`collectAssignmentTargets`),
 * which `markMutatedConstants` does not see: it reads only the top-level
 * statements, up to the first nested function.
 *
 *   - Every written binding gets `reassigned` (`ParamInfo` and
 *     `ConstantInfo` alike), so it fails `keepsDeclaredValue`: it is a local
 *     the component owns, never rewritten into a live prop read (`++start`
 *     would become `++(_p.start ?? 0)`, a SyntaxError).
 *   - A `localConstants` binding a write changes during render (a markup
 *     expression, not an event handler) gets `mutatedAfterDeclaration`, like
 *     a top-level statement's write: its declared value is no longer what a
 *     later read sees, so nothing inlines it (`{++nextId}` would become
 *     `++(0)`). A write in an event handler or another callback leaves the
 *     declared value in place for render, so the binding stays inlinable.
 */
function markWrittenBindings(ctx: AnalyzerContext): void {
  const body = ctx.componentNode?.body
  if (!body) return
  const params = ctx.propsObjectName === null ? ctx.propsParams.filter(p => !p.isRest) : []
  const names = new Set<string>([...params.map(p => p.name), ...ctx.localConstants.map(c => c.name)])
  if (names.size === 0) return

  const { written, writingInitializers } = collectBindingWrites(ctx, body, names)
  for (const p of params) {
    if (written.has(p.name)) p.reassigned = true
  }
  for (const c of ctx.localConstants) {
    const when = written.get(c.name)
    if (when) c.reassigned = true
    else if (!c.isModule && c.declarationKind === 'let') c.reassigned = false
    // A const whose initializer writes (`const label = ++start`) must run
    // once, where it is declared: inlining its value anywhere else would
    // repeat the write, or carry it into the template's module scope.
    if (when === 'render' || writingInitializers.has(c.name)) c.mutatedAfterDeclaration = true
  }
}

/**
 * Every write `markWrittenBindings` acts on, by binding: whether one runs
 * during render, and which top-level declarations' initializers write. A
 * markup write is reported (BF065) on the way.
 */
function collectBindingWrites(
  ctx: AnalyzerContext,
  body: ts.Node,
  names: ReadonlySet<string>,
): { written: Map<string, 'render' | 'deferred'>; writingInitializers: Set<string | undefined> } {
  const written = new Map<string, 'render' | 'deferred'>()
  const writingInitializers = new Set<string | undefined>()
  const roots: readonly ts.Node[] = ts.isBlock(body) ? body.statements : [body]
  for (const root of roots) {
    for (const id of collectAssignmentTargets(root, names)) {
      const when = writeTiming(id, root)
      if (when === 'markup') reportMarkupWrite(ctx, id)
      if (when === 'statement') writingInitializers.add(declaredByInitializer(id, root))
      if (written.get(id.text) !== 'render') written.set(id.text, when === 'deferred' ? 'deferred' : 'render')
    }
  }
  return { written, writingInitializers }
}

/**
 * When the write `id` (inside the component-body statement `root`) runs:
 * `'markup'` while a markup expression renders, `'statement'` while a
 * top-level statement runs (init runs it too), `'deferred'` later.
 * `markupTiming` decides a write that markup reaches; any other write keeps
 * the statement rule (`statementTiming`).
 */
function writeTiming(id: ts.Identifier, root: ts.Node): 'markup' | 'statement' | 'deferred' {
  const inMarkup = markupTiming(id, root)
  return inMarkup === 'outside' ? statementTiming(id, root) : inMarkup
}

/**
 * The one compositional rule for a write markup reaches. From the write
 * site, climb to the nearest enclosing function literal F:
 *
 *   - none before a markup expression (`JsxExpression` / spread attribute):
 *     the write runs while that expression renders — `'markup'`, an
 *     event-handler attribute included (`onClick={(++id, () => {})}`);
 *   - F found: follow how F's value is used (`valueUseOf`: parentheses,
 *     casts, a conditional's branches, `&&` / `||` / `??`, a comma's last
 *     operand, object / array literal members — not a spread, which runs
 *     getters or iterates), then
 *       - the callee of a call (an IIFE, `(c ? f : g)()`): F runs when that
 *         call is evaluated — the same rule from the call;
 *       - directly a JSX attribute's value (a child prop, a context value's
 *         `setApi`, an event handler): handed on, it runs when the receiver
 *         calls it — `'deferred'`;
 *       - an argument of a call: `'deferred'` only when that call is, by the
 *         same value walk and through further wrapper calls, an
 *         event-handler attribute's value (`onClick={wrap(() => ++n)}`,
 *         `onInput={debounce(…)}`); otherwise the callee may run it while
 *         rendering (`Array.from(xs, () => ++n)`, `.map`, `.replace`), so
 *         the same rule from the call;
 *       - anything else (stored in a variable, a JSX child): the same rule
 *         from where its value lands, so unknown use inside markup refuses.
 *
 * `'outside'` when the climb reaches the component-body statement without
 * meeting markup.
 */
function markupTiming(site: ts.Node, root: ts.Node): 'markup' | 'deferred' | 'outside' {
  for (let n: ts.Node = site; n !== root && n.parent; n = n.parent) {
    const parent = n.parent
    if (ts.isJsxExpression(parent) || ts.isJsxSpreadAttribute(parent)) return 'markup'
    if (isFunctionScope(parent)) return functionUseTiming(parent, root)
  }
  return 'outside'
}

function functionUseTiming(fn: ts.Node, root: ts.Node): 'markup' | 'deferred' | 'outside' {
  const { use, dropped } = valueWalk(fn)
  // A setter an object spread meets is neither copied nor called.
  if (dropped) return 'deferred'
  const parent = use.parent
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) return 'deferred'
  if (ts.isCallExpression(parent) && parent.expression !== use && isEventHandlerValue(parent)) return 'deferred'
  return markupTiming(ts.isCallExpression(parent) ? parent : use, root)
}

/** Whether `call` is, through value-passing wrappers and further calls, an event-handler attribute's value. */
function isEventHandlerValue(call: ts.CallExpression): boolean {
  const use = valueUseOf(call)
  const parent = use.parent
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) {
    return ts.isIdentifier(parent.parent.name) && isEventHandlerName(parent.parent.name.text)
  }
  return ts.isCallExpression(parent) && parent.expression !== use && isEventHandlerValue(parent)
}

/**
 * The outermost expression that carries `node`'s value unchanged: through
 * parentheses, casts, a conditional's branches (not its condition), `&&` /
 * `||` / `??`, a comma's last operand, object / array literal members, and a
 * spread that copies it (`spreadPassesOn`).
 */
function valueUseOf(node: ts.Node): ts.Node {
  return valueWalk(node).use
}

/**
 * `valueUseOf`'s walk. `dropped`: the value is a setter an object spread
 * meets, which the spread neither copies nor calls.
 */
function valueWalk(node: ts.Node): { use: ts.Node; dropped: boolean } {
  let v = node
  let member: ts.Node | undefined
  for (;;) {
    const p = v.parent
    if (!p) return { use: v, dropped: false }
    if (ts.isSpreadAssignment(p) || ts.isSpreadElement(p)) {
      const spread = spreadPassesOn(p, v, member)
      if (spread === 'dropped') return { use: v, dropped: true }
      if (spread === 'consumed') return { use: v, dropped: false }
    } else if (!passesValueOn(v)) {
      return { use: v, dropped: false }
    }
    if (ts.isObjectLiteralExpression(p)) member = v
    v = p
  }
}

/**
 * What a spread does with its operand `v`, per JavaScript:
 *
 *   - an object spread copies the operand literal's data properties and
 *     methods (`'passes'`), calls its getters (`'consumed'`: the rule
 *     applies from the spread site) and skips its setters (`'dropped'`);
 *     `member` is the operand member the walk came through;
 *   - an array or argument spread of an array literal copies its elements
 *     (`'passes'`); of anything else it runs the operand's iterator, which may
 *     run any function in it (`'consumed'`).
 */
function spreadPassesOn(
  p: ts.SpreadAssignment | ts.SpreadElement,
  v: ts.Node,
  member: ts.Node | undefined,
): 'passes' | 'consumed' | 'dropped' {
  if (ts.isSpreadElement(p)) return ts.isArrayLiteralExpression(v) ? 'passes' : 'consumed'
  if (!ts.isObjectLiteralExpression(v)) return 'consumed'
  if (member && ts.isGetAccessorDeclaration(member)) return 'consumed'
  if (member && ts.isSetAccessorDeclaration(member)) return 'dropped'
  return 'passes'
}

function passesValueOn(v: ts.Node): boolean {
  const p = v.parent
  if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p)) return true
  if (ts.isNonNullExpression(p) || ts.isTypeAssertionExpression(p)) return true
  if (ts.isConditionalExpression(p)) return p.condition !== v
  if (ts.isBinaryExpression(p)) return isValuePassingOperator(p, v)
  if (ts.isPropertyAssignment(p)) return p.initializer === v
  return ts.isObjectLiteralExpression(p) || ts.isArrayLiteralExpression(p)
}

function isValuePassingOperator(p: ts.BinaryExpression, v: ts.Node): boolean {
  const op = p.operatorToken.kind
  if (op === ts.SyntaxKind.CommaToken) return p.right === v
  return op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken
}

/**
 * The statement rule for a write no markup reaches: a top-level statement
 * runs during render (`'statement'`) unless a function encloses the write
 * that is not invoked where it stands (`isInvokedInPlace`) — `'deferred'`.
 * That only decides whether a later read may inline the binding's declared
 * value (`mutatedAfterDeclaration`).
 */
function statementTiming(id: ts.Identifier, root: ts.Node): 'statement' | 'deferred' {
  for (let n: ts.Node = id; n !== root && n.parent; n = n.parent) {
    if (isFunctionScope(n.parent) && !isInvokedInPlace(n.parent)) return 'deferred'
  }
  return 'statement'
}

/**
 * The name a top-level declaration binds when the write `id` sits in its
 * initializer (`const label = ++start` → `label`), or undefined.
 */
function declaredByInitializer(id: ts.Identifier, root: ts.Node): string | undefined {
  for (let n: ts.Node = id; n !== root && n.parent; n = n.parent) {
    const parent = n.parent
    if (ts.isVariableDeclaration(parent) && parent.initializer === n && ts.isIdentifier(parent.name)) return parent.name.text
  }
  return undefined
}

/**
 * BF065: a client component's markup writes a component binding while it
 * renders (`{++nextId}`, a `.map()` row that increments a counter). A
 * callback the markup hands on (an event handler, a child prop, a context
 * value) is not: it runs when called. The client renders markup in two places that
 * cannot share that write: the client template, which runs at module scope
 * with no binding to write, and init, which re-evaluates only reactive
 * positions. A client-side mount would lose the written value, so the
 * shape is refused rather than rendered empty. A server-only component has
 * no client side and renders it as JavaScript does.
 */
function reportMarkupWrite(ctx: AnalyzerContext, id: ts.Identifier): void {
  if (!ctx.hasUseClientDirective) return
  ctx.errors.push(
    createError(ErrorCodes.STAGE_WRITE_IN_MARKUP, getSourceLocation(id, ctx.sourceFile, ctx.filePath), {
      message:
        `The markup writes '${id.text}' while it renders. The client template cannot write a component binding, ` +
        'so a client-side mount would lose the written value.',
      suggestion: {
        message:
          `Compute the value before the return (\`const label = ++${id.text}\`) and render that, ` +
          'or keep the value in a signal and update it from an event handler.',
      },
    }),
  )
}

function validateInitStatementReferences(ctx: AnalyzerContext): void {
  if (ctx.initStatements.length === 0) return

  const resolved = collectResolvedNames(ctx)
  for (const stmt of ctx.initStatements) {
    if (!stmt.assignedIdentifiers) continue
    for (const name of stmt.assignedIdentifiers) {
      if (resolved.has(name)) continue
      ctx.errors.push(
        createError(ErrorCodes.UNDECLARED_INIT_STATEMENT_REFERENCE, stmt.loc, {
          message:
            `Init statement assigns to '${name}' but no declaration is in scope. ` +
            `Declare it at module scope (e.g., \`let ${name} = undefined\`) or ` +
            `inside the component function before assigning.`,
          suggestion: {
            message:
              `Writing to an undeclared identifier throws ReferenceError in ESM ` +
              `strict mode at runtime, silently breaking hydration.`,
          },
        })
      )
    }
  }
}

function collectResolvedNames(ctx: AnalyzerContext): Set<string> {
  const names = new Set<string>()
  for (const c of ctx.localConstants) names.add(c.name)
  for (const f of ctx.localFunctions) names.add(f.name)
  for (const s of ctx.signals) {
    names.add(s.getter)
    const second = signalSecondBinding(s)
    if (second) names.add(second)
  }
  for (const m of ctx.memos) names.add(m.name)
  for (const p of ctx.propsParams) names.add(p.name)
  if (ctx.propsObjectName) names.add(ctx.propsObjectName)
  if (ctx.restPropsName) names.add(ctx.restPropsName)
  for (const imp of ctx.imports) {
    for (const spec of imp.specifiers) {
      names.add(spec.alias ?? spec.name)
    }
  }
  // TS ambient declarations (`declare var X`, `declare global { var X }`)
  // — runtime contracts the author has asserted. See collectAmbientGlobals.
  for (const name of ctx.ambientGlobals) names.add(name)
  return names
}

// Identifiers from `@barefootjs/client` whose implementations live in the
// DOM runtime (`@barefootjs/client/runtime`). Source files importing any of
// these must be marked with `'use client'` so the compiler rewires them.
//
// Exported so the CLI's skip-gate (`detectMissingUseClient` in
// `@barefootjs/cli/lib/build`) can raise BF001 against the same trigger
// set the analyzer uses, instead of maintaining a drifting copy.
export const BROWSER_ONLY_CLIENT_APIS = new Set([
  'useContext',
  'provideContext',
  'createPortal',
  'isSSRPortal',
  'findSiblingSlot',
])

function importsBrowserOnlyClientApi(ctx: AnalyzerContext): boolean {
  for (const imp of ctx.imports) {
    if (imp.source !== '@barefootjs/client') continue
    if (imp.isTypeOnly) continue
    for (const spec of imp.specifiers) {
      // A per-specifier type-only import (`import { type onMount }`) is not
      // a browser-only API use — it has no runtime binding (#2432).
      if (spec.isTypeOnly) continue
      const importedName = spec.name
      if (BROWSER_ONLY_CLIENT_APIS.has(importedName)) return true
    }
  }
  return false
}

// =============================================================================
// List Exported Components
// =============================================================================

/**
 * Returns all exported component names in the file.
 * Useful for files with multiple components (e.g., icon.tsx).
 */
export function listComponentFunctions(
  source: string,
  filePath: string
): string[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  )

  return listComponentFunctionsFromSourceFile(sourceFile)
}

/**
 * One parse, two structural facts about a component file — the component
 * names it exports (today's `listComponentFunctions` result) and the
 * PascalCase JSX tags it instantiates (`collectJsxComponentTags`'s
 * out-edges). Used by `@barefootjs/vite`'s `discoverComponents` to build the
 * component-instantiation graph that decides which SERVER files also need a
 * client bundle because they transitively own a `'use client'` descendant
 * (issue #2767) — a property no single-file compile can answer, since it
 * depends on the whole discovered corpus.
 */
export interface ComponentFileScan {
  /** Component names this file exports (same result as `listComponentFunctions`). */
  exports: string[]
  /** PascalCase JSX tag identifiers this file references. */
  referencedComponents: string[]
  /**
   * The imports behind those tags: one entry per imported binding the
   * file's JSX uses as a component. Type-only and namespace imports are
   * left out. Feeds `findAliasedClientImportsOfServerComponents`.
   */
  componentImports: ComponentImportRef[]
  /**
   * Whether the file carries `"use client"`, by the compiler's own rule
   * (any top-level `'use client'` expression statement), so a build tool's
   * corpus view and the per-file compile classify a file the same way.
   */
  isClient: boolean
  /** Whether the module has a default export (`export default …`, `export { X as default }`). */
  hasDefaultExport: boolean
}

/** An imported binding a file's JSX uses as a component tag. */
export interface ComponentImportRef {
  /** The tag name in this file (`Card` in `import { Box as Card }`). */
  localName: string
  /** The name the source module exports it under (`Box` above); `default` for a default import. */
  importedName: string
  /** The module specifier as written. */
  source: string
  /** The import declaration. */
  loc: SourceLocation
}

export function scanComponentFile(source: string, filePath: string): ComponentFileScan {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  )

  const tags = collectJsxComponentTags(sourceFile)
  return {
    exports: listComponentFunctionsFromSourceFile(sourceFile),
    referencedComponents: [...tags],
    componentImports: collectComponentImports(sourceFile, filePath, tags),
    isClient: sourceFileHasUseClientDirective(sourceFile),
    hasDefaultExport: sourceFile.statements.some(isDefaultExportStatement),
  }
}

function isDefaultExportStatement(stmt: ts.Statement): boolean {
  if (ts.isExportAssignment(stmt)) return !stmt.isExportEquals
  if (ts.isExportDeclaration(stmt)) {
    const clause = stmt.exportClause
    return !!clause && ts.isNamedExports(clause) && clause.elements.some(e => e.name.text === 'default')
  }
  const modifiers = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined
  return !!modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
}

function collectComponentImports(
  sourceFile: ts.SourceFile,
  filePath: string,
  tags: ReadonlySet<string>,
): ComponentImportRef[] {
  const refs: ComponentImportRef[] = []
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const clause = stmt.importClause
    if (!clause || clause.isTypeOnly) continue
    const source = stmt.moduleSpecifier.text
    const loc = getSourceLocation(stmt, sourceFile, filePath)
    if (clause.name && tags.has(clause.name.text)) {
      refs.push({ localName: clause.name.text, importedName: 'default', source, loc })
    }
    const bindings = clause.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) continue
    for (const element of bindings.elements) {
      if (element.isTypeOnly || !tags.has(element.name.text)) continue
      refs.push({
        localName: element.name.text,
        importedName: element.propertyName?.text ?? element.name.text,
        source,
        loc,
      })
    }
  }
  return refs
}

function listComponentFunctionsFromSourceFile(sourceFile: ts.SourceFile): string[] {
  const componentNames: string[] = []

  // 'use client' directive detection (controls whether multi-return JSX
  // PascalCase functions are treated as components or as verbatim helpers).
  // See #932.
  const hasUseClient = sourceFileHasUseClientDirective(sourceFile)
  const namedExports = collectNamedExports(sourceFile)

  function collectComponents(node: ts.Node): void {
    // Exported function declaration
    if (isComponentFunction(node)) {
      // In non-"use client" files, PascalCase functions whose body is a
      // multi-return JSX dispatch (switch / if-else chain) are preserved
      // verbatim as helpers rather than compiled as standalone components
      // (see #932 — the component pipeline drops their body). Skip them
      // here so `compileMultipleComponents` does not emit a broken file
      // for them. Only applies to *internal* helpers; anything exported
      // (inline or via `export { Name }`) is part of the file's public
      // API and must stay on the component-compilation path.
      const hasInlineExport = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
      const hasNamedExport = namedExports.has(node.name.text)
      const isExported = hasInlineExport || hasNamedExport
      if (
        !hasUseClient &&
        !isExported &&
        node.body &&
        isMultiReturnJsxFunctionBody(node.body)
      ) {
        // fall through to forEachChild
      } else {
        componentNames.push(node.name.text)
      }
    }

    // Exported arrow function component
    if (isArrowComponentFunction(node)) {
      componentNames.push(node.name.text)
    }

    ts.forEachChild(node, collectComponents)
  }

  ts.forEachChild(sourceFile, collectComponents)

  return componentNames
}

// =============================================================================
// Reactive Factory Pre-pass (#931)
// =============================================================================

// Names of reactive primitives that a factory body must contain for the
// factory to qualify for inlining. Identifier resolution happens at the
// source text level, so these are matched as bare identifiers.
//
// Exported so the CLI's skip-gate (`detectMissingUseClient` in
// `@barefootjs/cli/lib/build`) reuses the canonical list — keeps the
// "imports reactive primitive without 'use client'" BF001 surface
// from drifting out of sync with the analyzer's call-site detection.
export const REACTIVE_PRIMITIVES = new Set([
  'createSignal', 'createMemo', 'createEffect',
  'createDisposableEffect', 'onMount', 'onCleanup',
])

interface PrescanResult {
  factories: Map<string, ReactiveFactoryInfo>
  /** Factories recognized but declined for inlining (#2325). */
  declined: Map<string, DeclinedReactiveFactory>
  /** Module-scope helpers whose body wraps a reactive primitive but whose
   *  shape is not an inlinable factory (#2325). */
  reactiveShaped: Set<string>
  /** Imported destructured-callee names whose helper file was resolved,
   *  read, and found reactive-free / factory-free (#2325, filled by
   *  `prescanImportedReactiveFactories`). */
  cleanFactoryImports: Set<string>
  sourceFile: ts.SourceFile
}

/**
 * Scan a source string for module-level function declarations that match
 * the reactive-factory shape (single `return [a, b, ...]` / `return { a, b
 * }` exit + at least one reactive primitive call in the body). Returns a
 * map from factory name to its metadata, and the parsed source file for
 * call-site rewriting. Also resolves factories defined in a relative-
 * imported helper file (#2325, see `prescanImportedReactiveFactories`) —
 * every `analyzeComponent` caller gets cross-file resolution with no call-
 * site changes elsewhere.
 */
function prescanReactiveFactoriesInSource(
  source: string,
  filePath: string
): PrescanResult {
  const sourceFile = ts.createSourceFile(
    filePath + '.prescan',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  )
  const factories = new Map<string, ReactiveFactoryInfo>()
  const declined = new Map<string, DeclinedReactiveFactory>()
  const reactiveShaped = new Set<string>()
  const cleanFactoryImports = new Set<string>()

  function visitTop(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      const det = detectReactiveFactory(node, sourceFile, filePath)
      if (!det) return
      switch (det.kind) {
        case 'factory':
          factories.set(node.name.text, det.info)
          break
        case 'declined':
          declined.set(node.name.text, det.declined)
          break
        case 'reactive-shaped':
          reactiveShaped.add(node.name.text)
          break
      }
    }
    // Not recursing into function bodies: factory helpers are at module
    // scope only for this round (issue #931 "In scope" §1).
  }

  ts.forEachChild(sourceFile, visitTop)

  const result: PrescanResult = { factories, declined, reactiveShaped, cleanFactoryImports, sourceFile }
  prescanImportedReactiveFactories(sourceFile, filePath, result)
  return result
}

/**
 * #2332 — portable component-relative import specifier for a resolved
 * absolute helper-import target. Same `'.'`/`'./'` prefix convention as the
 * CLI's buildRelativeImportRewriter (packages/cli/src/lib/build.ts); strips
 * the resolved extension to match the codebase's extensionless-import
 * style. Unlike `buildRelativeImportRewriter`, this normalizes
 * `path.relative`'s separators to POSIX (`/`) — a backslash-separated
 * specifier is not valid ESM syntax, so on win32 `path.relative`'s native
 * output would inject a broken import rather than merely an unconventional
 * one (Copilot review, PR #2338).
 */
function toComponentRelativeSpecifier(resolvedAbs: string, componentFilePath: string): string {
  let rel = path.relative(path.dirname(componentFilePath), resolvedAbs).split(path.sep).join('/')
  rel = rel.replace(/\.(tsx|ts|jsx|js)$/, '')
  if (rel === '') rel = '.'
  if (!rel.startsWith('.')) rel = './' + rel
  return rel
}

/**
 * localName -> identity of what the entry file's own top-level named
 * imports bind, for the satisfied-import dedupe check (#2332, type-only
 * imports included #2350): if the component file already imports the exact
 * binding a factory needs to re-provision, injecting it again would be a
 * duplicate declaration rather than a shadow, so that case is skipped
 * instead of injected. `targetKey` is the resolved absolute path for
 * relative sources (or `unresolved:<source>` when probing fails) and the
 * raw specifier for bare sources. `isTypeOnly` matters at the call site: an
 * existing type-only import satisfies a factory's type-only need but NOT a
 * value need (it has no runtime binding) — treating it as satisfying both
 * would silently skip re-provisioning a value the inlined body actually
 * calls, the same dangling-reference failure #2341 BUG-2 already covers.
 */
function buildEntryImportIndex(
  sf: ts.SourceFile,
  filePath: string
): Map<string, { targetKey: string; exportedName: string; isTypeOnly: boolean }> {
  const index = new Map<string, { targetKey: string; exportedName: string; isTypeOnly: boolean }>()
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt)) continue
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const src = stmt.moduleSpecifier.text
    const targetKey = src.startsWith('./') || src.startsWith('../')
      ? (resolveRelativeImportToFile(src, filePath) ?? 'unresolved:' + src)
      : src
    const wholeTypeOnly = stmt.importClause?.isTypeOnly === true
    const namedBindings = stmt.importClause?.namedBindings
    if (namedBindings && ts.isNamedImports(namedBindings)) {
      for (const el of namedBindings.elements) {
        index.set(el.name.text, {
          targetKey,
          exportedName: (el.propertyName ?? el.name).text,
          isTypeOnly: wholeTypeOnly || el.isTypeOnly,
        })
      }
    }
  }
  return index
}

/**
 * Every value-binding name anywhere in the entry file (imports, variable
 * declarations at any depth, function/class/enum names, function
 * parameters) — used by the #2332 re-provisioned-import collision check
 * (BF113). Deliberately over-broad: the inlined factory body lands INSIDE a
 * component function, where any nested binding (params, destructures,
 * locals) would silently shadow a top-level import injected by this round.
 * A scan limited to top-level bindings would miss that, so any hit anywhere
 * in the file declines re-provisioning with a loud BF113 rather than
 * risking a silent shadow — matching `moduleCaptureCheck`'s stated failure-
 * direction philosophy (loud build error over silent runtime break).
 */
function collectEntryBindingNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && node.importClause) {
      if (node.importClause.name) names.add(node.importClause.name.text)
      const namedBindings = node.importClause.namedBindings
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        // Type-only specifiers still occupy the identifier at the TS level.
        for (const el of namedBindings.elements) names.add(el.name.text)
      }
      if (namedBindings && ts.isNamespaceImport(namedBindings)) {
        names.add(namedBindings.name.text)
      }
    }
    if (ts.isVariableDeclaration(node)) {
      const out: string[] = []
      addBindingNames(node.name, out)
      for (const n of out) names.add(n)
    }
    if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) &&
      node.name
    ) {
      names.add(node.name.text)
    }
    if ((ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && node.name) {
      names.add(node.name.text)
    }
    if (ts.isFunctionLike(node)) {
      for (const p of node.parameters) {
        const out: string[] = []
        addBindingNames(p.name, out)
        for (const n of out) names.add(n)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return names
}

// One `export ... from` hop is followed when resolving a re-exported name
// (#2341 BUG-2) — a visited-set guards against cycles regardless, so
// raising this later is safe without further changes.
const MAX_REEXPORT_HOPS = 1

/** A helper file's export surface, cached per absolute path for the
 *  lifetime of one `prescanImportedReactiveFactories` call (#2341 BUG-2). */
interface HelperFileInfo {
  sf: ts.SourceFile
  /** Module-scope function declarations exported under their external name
   *  (own `export function`, or a local `export { f as g }`). */
  exportedFns: Map<string, ts.FunctionDeclaration>
  /** `export { a as b } from 'src'` re-exports, keyed by the EXTERNAL name
   *  `b` — a barrel file's whole reason for existing (#2341 BUG-2). */
  reexports: Map<string, { source: string; innerName: string }>
  /** Any `export * from '...'` in this file — a named lookup that misses
   *  `exportedFns`/`reexports` might still resolve through one of these, so
   *  it can never be classified `'clean'`. (`export * as ns from` is a
   *  `NamespaceExport` clause and is excluded: a named lookup can never
   *  come through it.) */
  hasStarReexport: boolean
  moduleBindings: HelperModuleBindings
}
/** `'clean'` = read, parsed (or gate-skipped), and proven to define no
 *  reactive factory under any name reachable from it. `null` = unreadable. */
type LoadedHelper = HelperFileInfo | 'clean' | null
type ExportLookup =
  | { kind: 'fn'; fn: ts.FunctionDeclaration; file: HelperFileInfo; definingPath: string }
  | { kind: 'clean' } // proven non-reactive under this name → cleanFactoryImports
  | { kind: 'unknown' } // cannot prove → leave unclassified so the BF110 name heuristic still fires

/**
 * Cross-file half of the factory prescan (#2325 round 2): resolve factories
 * defined in a relative-imported helper file so `const { count } =
 * createCounter(0)` inlines the same way whether `createCounter` lives in
 * this file or in `./hooks`. Follows one `export ... from` hop so a barrel
 * `index.ts` re-exporting the real helper resolves to the file that
 * actually DEFINES it (#2341 BUG-2) — every classification (factory /
 * declined / reactive-shaped / clean) and every downstream anchor (module-
 * capture check, helper-import re-provisioning, `sourceFilePath`) is keyed
 * off that defining file, never the barrel. Mutates `result`'s maps in
 * place.
 *
 * Perf: gated on a candidate-callee set collected from the ALREADY-parsed
 * entry AST (no regex over source text, per CONTRIBUTING.md's "never parse
 * imports with regex" rule) — files with no tuple/object-destructured call
 * at all skip every filesystem access below. A second cheap gate (does the
 * helper file's raw text contain any `REACTIVE_PRIMITIVES` substring, or
 * any `export ... from` re-export text) skips the AST parse of helper files
 * that plainly define no factory and re-export nothing; this is a
 * skip-gate over content, not an import parse, so it doesn't run afoul of
 * that same rule.
 *
 * Name-collision precedence: a same-file factory/declined/reactive-shaped
 * entry always wins over a same-named cross-file import — every write
 * below is guarded on the name being unclaimed in all three buckets.
 */
function prescanImportedReactiveFactories(
  entrySourceFile: ts.SourceFile,
  filePath: string,
  result: PrescanResult
): void {
  // 1. Candidate gate: names destructured (tuple or object) from a direct
  //    call-expression initializer, anywhere in the file. Cheap AST walk,
  //    no filesystem access.
  const candidateCallees = new Set<string>()
  function collectCandidates(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      (ts.isArrayBindingPattern(node.name) || ts.isObjectBindingPattern(node.name)) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression)
    ) {
      candidateCallees.add(node.initializer.expression.text)
    }
    ts.forEachChild(node, collectCandidates)
  }
  collectCandidates(entrySourceFile)
  if (candidateCallees.size === 0) return

  // 2. Relative imports whose named specifiers overlap the candidate set.
  interface CandidateSpec {
    /** Name exported from the helper file. */
    exported: string
    /** Local (call-site) binding name — the key every result map uses. */
    local: string
  }
  const importsToCheck: { src: string; specs: CandidateSpec[] }[] = []
  for (const stmt of entrySourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const src = stmt.moduleSpecifier.text
    // Mirrors `scanImportedClientSignals`'s restriction to relative
    // specifiers — non-relative (bare/aliased) imports resolve through
    // bundler / tsconfig-paths configuration this layer doesn't consume.
    if (!src.startsWith('./') && !src.startsWith('../')) continue
    if (stmt.importClause?.isTypeOnly) continue
    const namedBindings = stmt.importClause?.namedBindings
    if (!namedBindings || !ts.isNamedImports(namedBindings)) continue

    const specs: CandidateSpec[] = []
    for (const el of namedBindings.elements) {
      if (el.isTypeOnly) continue
      const local = el.name.text
      if (!candidateCallees.has(local)) continue
      specs.push({ exported: (el.propertyName ?? el.name).text, local })
    }
    if (specs.length === 0) continue
    importsToCheck.push({ src, specs })
  }
  if (importsToCheck.length === 0) return

  // #2332 — computed once per entry file, shared across all helper files.
  const entryBindingNames = collectEntryBindingNames(entrySourceFile)
  const entryImportIndex = buildEntryImportIndex(entrySourceFile, filePath)
  // localName -> planned injection identity; a later factory requiring the
  // same name from a DIFFERENT (targetKey, exportedName) is a collision.
  // Deliberately isTypeOnly-agnostic: a value need and a type need for the
  // SAME (targetKey, exportedName) aren't a real collision (the eventual
  // value import satisfies both) — the final line-generation step below
  // drops the redundant type-only line rather than declining here.
  const plannedInjections = new Map<string, { targetKey: string; exportedName: string }>()

  // #2341 BUG-2 — one read+parse per helper file per entry file, memoized
  // across every spec/hop that touches it (a barrel is typically visited
  // once per re-exported name it satisfies).
  const helperCache = new Map<string, LoadedHelper>()

  function loadHelperFile(abs: string): LoadedHelper {
    const cached = helperCache.get(abs)
    if (cached !== undefined) return cached

    let content: string
    try {
      content = fs.readFileSync(abs, 'utf8')
    } catch {
      helperCache.set(abs, null)
      return null
    }

    // Cheap text-level skip-gate (not an import/JS parse — see docstring):
    // a file with no reactive-primitive substring AND no re-export gate
    // text (`export` ... `from`) can neither define a reactive factory nor
    // re-export one, so skip parsing it entirely. Substring checks only —
    // false positives merely cause an AST parse whose outcome is still
    // correct, they never cause a false 'clean'.
    const hasAnyPrimitiveText = [...REACTIVE_PRIMITIVES].some(p => content.includes(p))
    const hasReexportText = content.includes('export') && content.includes('from')
    if (!hasAnyPrimitiveText && !hasReexportText) {
      helperCache.set(abs, 'clean')
      return 'clean'
    }

    const sf = ts.createSourceFile(abs + '.prescan', content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

    // Map exported name -> module-scope FunctionDeclaration via the AST.
    const localFns = new Map<string, ts.FunctionDeclaration>()
    const exportedFns = new Map<string, ts.FunctionDeclaration>()
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
        localFns.set(stmt.name.text, stmt)
        const hasExportModifier = stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
        const hasDefaultModifier = stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword) ?? false
        if (hasExportModifier && !hasDefaultModifier) {
          exportedFns.set(stmt.name.text, stmt)
        }
      }
    }

    const reexports = new Map<string, { source: string; innerName: string }>()
    let hasStarReexport = false
    for (const stmt of sf.statements) {
      if (!ts.isExportDeclaration(stmt) || stmt.isTypeOnly) continue
      if (!stmt.moduleSpecifier) {
        // `export { f }` / `export { f as g }` — keyed by the EXTERNAL export name.
        if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
          for (const el of stmt.exportClause.elements) {
            if (el.isTypeOnly) continue
            const fn = localFns.get((el.propertyName ?? el.name).text)
            if (fn) exportedFns.set(el.name.text, fn)
          }
        }
        continue
      }
      if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        // `export { a as b } from 'src'` — keyed by the EXTERNAL name `b`.
        for (const el of stmt.exportClause.elements) {
          if (el.isTypeOnly) continue
          reexports.set(el.name.text, {
            source: stmt.moduleSpecifier.text,
            innerName: (el.propertyName ?? el.name).text,
          })
        }
      } else if (!stmt.exportClause) {
        // `export * from 'src'`. (`export * as ns from` carries a
        // NamespaceExport clause here, not `undefined` — excluded on
        // purpose: a named lookup can never come through it.)
        hasStarReexport = true
      }
    }

    // Module-scope bindings the helper file declares — an inlined factory
    // body must not reference any of these (#2325 §4h / BF112), since
    // inlining moves the body into the component file where they don't
    // exist.
    const moduleBindings = collectHelperModuleValueBindings(sf)

    const info: HelperFileInfo = { sf, exportedFns, reexports, hasStarReexport, moduleBindings }
    helperCache.set(abs, info)
    return info
  }

  /**
   * Resolve `exportedName` from the file at `abs`, following one
   * `export ... from` hop through a barrel re-export (#2341 BUG-2).
   * `visited` guards against self/indirect barrel cycles.
   */
  function lookupExportedFactory(
    abs: string,
    exportedName: string,
    visited: Set<string>,
    hopsLeft: number
  ): ExportLookup {
    if (visited.has(abs)) return { kind: 'unknown' }
    visited.add(abs)

    const file = loadHelperFile(abs)
    if (file === null) return { kind: 'unknown' }
    if (file === 'clean') return { kind: 'clean' }

    const fn = file.exportedFns.get(exportedName)
    if (fn) return { kind: 'fn', fn, file, definingPath: abs }

    const re = file.reexports.get(exportedName)
    if (re) {
      if (hopsLeft <= 0) return { kind: 'unknown' }
      // Non-relative re-export specifiers (`export { x } from 'pkg'`)
      // resolve through bundler/tsconfig-paths configuration this layer
      // doesn't consume — same restriction as direct imports.
      if (!re.source.startsWith('./') && !re.source.startsWith('../')) return { kind: 'unknown' }
      const target = resolveRelativeImportToFile(re.source, abs)
      if (!target) return { kind: 'unknown' } // unresolvable re-export target: never mark clean
      return lookupExportedFactory(target, re.innerName, visited, hopsLeft - 1)
    }

    // `export * from` might still reach this name through a file this
    // layer doesn't enumerate — never clean. Otherwise the file was fully
    // inspected and genuinely doesn't define or re-export this name.
    if (file.hasStarReexport) return { kind: 'unknown' }
    return { kind: 'clean' }
  }

  for (const { src, specs } of importsToCheck) {
    const resolved = resolveRelativeImportToFile(src, filePath)
    // Unresolvable — left alone here; the name-heuristic BF110 branch in
    // validateReactiveFactoryCalls handles it at validation time.
    if (!resolved) continue

    const alreadyKnown = (name: string): boolean =>
      result.factories.has(name) || result.declined.has(name) || result.reactiveShaped.has(name)

    for (const spec of specs) {
      if (alreadyKnown(spec.local)) continue

      const found = lookupExportedFactory(resolved, spec.exported, new Set<string>(), MAX_REEXPORT_HOPS)
      if (found.kind === 'clean') {
        result.cleanFactoryImports.add(spec.local)
        continue
      }
      if (found.kind === 'unknown') continue

      const { fn, file, definingPath } = found
      const helperSf = file.sf
      const moduleBindings = file.moduleBindings

      const det = detectReactiveFactory(fn, helperSf, definingPath)
      if (!det) {
        result.cleanFactoryImports.add(spec.local)
        continue
      }
      switch (det.kind) {
        case 'reactive-shaped':
          result.reactiveShaped.add(spec.local)
          break
        case 'declined':
          result.declined.set(spec.local, det.declined)
          break
        case 'factory': {
          // Module-capture check is anchored to the DEFINING file's own
          // module bindings, not the barrel's (#2341 BUG-2) — the barrel
          // itself contributes no bindings the inlined body could reference.
          const capture = moduleCaptureCheck(fn, det.info, moduleBindings, fn.name!.text)
          if (capture.captured.length > 0) {
            result.declined.set(spec.local, {
              code: 'BF112',
              detail: `'${capture.captured.join("', '")}'`,
              loc: det.info.loc,
            })
            break
          }
          // #2332 — re-provision the helper file's own named value imports
          // that the factory body references, instead of declining (type-
          // only refs included #2350 — same treatment, tagged `isTypeOnly`
          // so the line-generator below emits `import type { ... }`). Each
          // ref resolves to a component-relative specifier (or passes
          // through unchanged for bare/npm specifiers); a ref already
          // satisfied by an identical top-level import in the component
          // file is dropped rather than injected (would redeclare it). A
          // ref whose local name collides with a DIFFERENT existing/planned
          // binding declines with BF113 — `pending` is only merged into
          // `plannedInjections` on full factory success (§3.4), so a
          // factory that declines mid-loop reserves nothing.
          const required: RequiredFactoryImport[] = []
          const pending: Array<[string, { targetKey: string; exportedName: string }]> = []
          let declinedEntry: DeclinedReactiveFactory | null = null
          const allRefs = [
            ...capture.importedRefs.map((r) => ({ ...r, isTypeOnly: false })),
            ...capture.importedTypeRefs.map((r) => ({ ...r, isTypeOnly: true })),
          ]
          for (const ref of allRefs) {
            let specifier: string
            let targetKey: string
            if (ref.source.startsWith('./') || ref.source.startsWith('../')) {
              // Resolve from the DEFINING file's directory (#2341 BUG-2 —
              // `definingPath` is the file that actually declares this
              // import, which may differ from the barrel that was
              // imported). Unresolvable → same posture as a local
              // capture: nothing importable to re-provision (BF112).
              const abs = resolveRelativeImportToFile(ref.source, definingPath)
              if (!abs) {
                declinedEntry = {
                  code: 'BF112',
                  detail: `'${ref.localName}' (import '${ref.source}' did not resolve from the helper file)`,
                  loc: det.info.loc,
                }
                break
              }
              specifier = toComponentRelativeSpecifier(abs, filePath)
              targetKey = abs
            } else {
              specifier = ref.source // bare/npm specifier — unchanged (#2332 test 2)
              targetKey = ref.source
            }
            // Already satisfied by an identical top-level import in the
            // component file — injecting again would redeclare the binding.
            // A type-only need is satisfiable by ANY matching import (value
            // or type — a value import brings its type into scope too); a
            // value need can only be satisfied by an existing value import,
            // since a type-only import has no runtime binding (#2350).
            const existing = entryImportIndex.get(ref.localName)
            if (existing && existing.targetKey === targetKey && existing.exportedName === ref.exportedName &&
                (ref.isTypeOnly || !existing.isTypeOnly)) {
              continue
            }
            const planned = plannedInjections.get(ref.localName)
            const collides =
              (existing !== undefined) ||
              (planned !== undefined && (planned.targetKey !== targetKey || planned.exportedName !== ref.exportedName)) ||
              (planned === undefined && entryBindingNames.has(ref.localName))
            if (collides) {
              declinedEntry = {
                code: 'BF113',
                detail: `'${ref.localName}' from '${specifier}'`,
                loc: det.info.loc,
              }
              break
            }
            pending.push([ref.localName, { targetKey, exportedName: ref.exportedName }])
            required.push({ localName: ref.localName, exportedName: ref.exportedName, specifier, isTypeOnly: ref.isTypeOnly || undefined })
          }
          if (declinedEntry) {
            result.declined.set(spec.local, declinedEntry)
            break
          }
          for (const [name, id] of pending) plannedInjections.set(name, id)
          // #2341 BUG-2 — anchored to the file that actually defines the
          // factory, not the (possibly barrel) import path the component
          // used to reach it.
          det.info.sourceFilePath = definingPath
          if (required.length > 0) det.info.requiredImports = required
          result.factories.set(spec.local, det.info)
          break
        }
      }
    }
  }
}

/**
 * Value bindings at the helper file's module scope, split by whether they
 * have a re-importable module of their own (#2332).
 *
 * `local` bindings — top-level const/let/var, function/class/enum names,
 * plus default-import and namespace-import names — have no module a
 * component file could re-import them from, so an inlined factory body
 * referencing one unconditionally declines with BF112 (#2325 §4h): moving
 * the body into the component file would leave a dangling reference.
 *
 * `imported` bindings — the helper file's own named value imports — CAN be
 * re-provisioned: the component file can import the same binding under the
 * same specifier (#2332). These are collected here (keyed by the helper
 * file's local name) but are NOT captures; `moduleCaptureCheck` below
 * reports them separately from `local` hits so the caller can decide
 * whether to re-import rather than unconditionally decline.
 *
 * EXCEPT in both cases: imports from '@barefootjs/client' /
 * '@barefootjs/client/runtime'. Those are re-provisioned from usage by the
 * client-JS emitter regardless of where the call that used them textually
 * came from (`resolveFinalImports` / `detectUsedImports` regex-scan the
 * *generated* code, not the consumer's source imports — see #2325 spec C1),
 * so an inlined body calling `createSignal` is never a capture even though
 * the helper file itself imports it.
 *
 * `localTypes`/`importedTypes` are the type-position mirror of `local`/
 * `imported` (#2350): a factory body's return-type annotations, generic
 * type arguments, and local variable type annotations reference names too,
 * and those need the exact same capture-or-re-provision treatment — a type
 * declared directly in the helper file can't be re-imported (BF112,
 * folded into `local`'s capture handling since the failure mode is
 * identical), but a type the helper file itself imports (`import type {
 * X }` or the per-specifier `import { type X }`) can be re-provisioned as
 * `import type { X } from '<specifier>'` in the component file.
 */
interface HelperModuleBindings {
  /** Declared directly in the helper file — unconditional BF112 capture. */
  local: Set<string>
  /** Named value-import specifiers, keyed by helper-file local name —
   *  re-provisionable into the component file (#2332). */
  imported: Map<string, { source: string; exportedName: string }>
  /** Type/interface declared directly in the helper file — unconditional
   *  BF112 capture, same as `local` (#2350). */
  localTypes: Set<string>
  /** The helper file's own type-only named imports, keyed by local name —
   *  re-provisionable as `import type { X } from '<specifier>'` (#2350). */
  importedTypes: Map<string, { source: string; exportedName: string }>
}

function collectHelperModuleValueBindings(sf: ts.SourceFile): HelperModuleBindings {
  const local = new Set<string>()
  const localTypes = new Set<string>()
  const importedTypes = new Map<string, { source: string; exportedName: string }>()
  const imported = new Map<string, { source: string; exportedName: string }>()
  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      const out: string[] = []
      for (const decl of stmt.declarationList.declarations) {
        addBindingNames(decl.name, out)
      }
      for (const n of out) local.add(n)
      continue
    }
    if (
      (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt) || ts.isEnumDeclaration(stmt)) &&
      stmt.name
    ) {
      local.add(stmt.name.text)
      continue
    }
    if ((ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) && stmt.name) {
      localTypes.add(stmt.name.text)
      continue
    }
    if (ts.isImportDeclaration(stmt)) {
      if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue
      const src = stmt.moduleSpecifier.text
      if (src === '@barefootjs/client' || src === '@barefootjs/client/runtime') continue
      const wholeTypeOnly = stmt.importClause?.isTypeOnly === true
      // Default/namespace imports stay hard BF112 (#2332 scope decision):
      // no single named export to re-provision under one local name. A
      // type-only default/namespace import has the same problem, so it
      // goes to `localTypes` rather than `importedTypes`.
      if (stmt.importClause?.name) (wholeTypeOnly ? localTypes : local).add(stmt.importClause.name.text)
      const namedBindings = stmt.importClause?.namedBindings
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const el of namedBindings.elements) {
          const entry = { source: src, exportedName: (el.propertyName ?? el.name).text }
          if (wholeTypeOnly || el.isTypeOnly) importedTypes.set(el.name.text, entry)
          else imported.set(el.name.text, entry)
        }
      }
      if (namedBindings && ts.isNamespaceImport(namedBindings)) {
        (wholeTypeOnly ? localTypes : local).add(namedBindings.name.text)
      }
    }
  }
  return { local, imported, localTypes, importedTypes }
}

/**
 * Categorized free-identifier references of a reactive-factory body into
 * its own module scope (#2332, type positions added #2350): `captured` are
 * unconditional BF112 hits (helper-local bindings — the body would dangle
 * if inlined verbatim, value or type alike); `importedRefs`/
 * `importedTypeRefs` are references to the helper file's own named value/
 * type imports, which the caller may re-provision into the component file
 * instead of declining (§3.4 in the #2332 spec).
 */
interface ModuleCaptureResult {
  /** Free refs resolving to helper-local bindings (BF112), sorted. */
  captured: string[]
  /** Free refs resolving to the helper's own named value imports, sorted by localName. */
  importedRefs: Array<{ localName: string; source: string; exportedName: string }>
  /** Free type-position refs resolving to the helper's own named type imports, sorted by localName. */
  importedTypeRefs: Array<{ localName: string; source: string; exportedName: string }>
}

/**
 * Free identifiers of a reactive-factory body that resolve to bindings at
 * its own module scope (#2325 §4h / BF112, #2332, type positions #2350) —
 * references the inlined body would silently lose once spliced into the
 * component file, unless re-provisioned as an import. Returns `captured`
 * (unconditional BF112) and `importedRefs`/`importedTypeRefs`
 * (re-provisionable) separately, each sorted for stable diagnostic/
 * injection text.
 *
 * Known accepted limitation: `extractFreeIdentifiersFromNode` only scope-
 * tracks function parameters (arrow, `function`, method), not nested-block
 * declarations — a body-nested binding that
 * happens to shadow a helper-module binding could false-positive into
 * BF112 or `importedRefs`/`importedTypeRefs`. Acceptable: the failure
 * direction is always a loud build error (BF112/BF113) or a
 * redundant-but-harmless injected import, never a silent dangling
 * reference.
 */
function moduleCaptureCheck(
  fn: ts.FunctionDeclaration,
  info: ReactiveFactoryInfo,
  moduleBindings: HelperModuleBindings,
  selfName: string
): ModuleCaptureResult {
  if (!fn.body) return { captured: [], importedRefs: [], importedTypeRefs: [] }
  const free = extractFreeIdentifiersFromNode(fn.body)
  const freeTypes = extractFreeTypeIdentifiersFromNode(fn.body)
  const exclude = new Set<string>(info.params)
  for (const b of info.localBindings) exclude.add(b)
  for (const r of info.returnTupleIdentifiers) exclude.add(r)
  for (const p of REACTIVE_PRIMITIVES) exclude.add(p)
  exclude.add(selfName)
  // extractFreeTypeIdentifiersFromNode only tracks type parameters declared
  // BY nodes it walks — it never sees `fn` itself (only `fn.body`), so the
  // factory's own `<T>` list needs excluding here instead (Copilot review,
  // PR #2351: `function useThing<Item>(...)` shadowing a module-scope
  // `Item` type import).
  if (fn.typeParameters) for (const p of fn.typeParameters) exclude.add(p.name.text)

  const captured: string[] = []
  const importedRefs: ModuleCaptureResult['importedRefs'] = []
  const importedTypeRefs: ModuleCaptureResult['importedTypeRefs'] = []
  for (const id of free) {
    if (exclude.has(id)) continue
    if (moduleBindings.local.has(id)) {
      captured.push(id)
      continue
    }
    const imp = moduleBindings.imported.get(id)
    if (imp) importedRefs.push({ localName: id, source: imp.source, exportedName: imp.exportedName })
  }
  for (const id of freeTypes) {
    if (exclude.has(id)) continue
    if (free.has(id)) continue // already resolved above — same name, value position wins
    if (moduleBindings.localTypes.has(id) || moduleBindings.local.has(id)) {
      captured.push(id)
      continue
    }
    const typeImp = moduleBindings.importedTypes.get(id)
    if (typeImp) {
      importedTypeRefs.push({ localName: id, source: typeImp.source, exportedName: typeImp.exportedName })
      continue
    }
    // A name used ONLY in type position can still resolve to the helper's
    // own VALUE import (e.g. a class referenced purely as `(): Foo`) —
    // re-provision it as a normal value import, which brings the type into
    // scope too, instead of missing it entirely (Copilot review, PR #2351).
    const valueImp = moduleBindings.imported.get(id)
    if (valueImp) importedRefs.push({ localName: id, source: valueImp.source, exportedName: valueImp.exportedName })
  }
  captured.sort()
  importedRefs.sort((a, b) => (a.localName < b.localName ? -1 : 1))
  importedTypeRefs.sort((a, b) => (a.localName < b.localName ? -1 : 1))
  return { captured, importedRefs, importedTypeRefs }
}

/**
 * Classification result for a module-level function that might be a
 * reactive-factory helper (#2325). `null` means the function has no
 * reactive-primitive call anywhere in its body, so it isn't reactive-
 * related at all — every other case implies at least one such call.
 */
type FactoryDetection =
  | { kind: 'factory'; info: ReactiveFactoryInfo }
  | { kind: 'declined'; declined: DeclinedReactiveFactory }
  | { kind: 'reactive-shaped' } // wraps a reactive primitive but shape unsupported
  | null

function detectReactiveFactory(
  node: ts.FunctionDeclaration,
  sourceFile: ts.SourceFile,
  filePath: string
): FactoryDetection {
  if (!node.body || !node.name) return null

  // Body must contain at least one reactive primitive call so that the
  // factory is actually the right thing to inline (not just a helper that
  // happens to look similar). Checked FIRST: a function with zero reactive
  // calls is not reactive-related in any way, so it is out of scope for
  // every diagnostic below, not just "not a factory".
  let hasReactiveCall = false
  function checkForReactive(n: ts.Node): void {
    if (hasReactiveCall) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) &&
        REACTIVE_PRIMITIVES.has(n.expression.text)) {
      hasReactiveCall = true
      return
    }
    ts.forEachChild(n, checkForReactive)
  }
  checkForReactive(node.body)
  if (!hasReactiveCall) return null

  const loc = getSourceLocation(node, sourceFile, filePath)

  // Count `return`s ANYWHERE in the body, stopping at nested function-like
  // boundaries (ts.isFunctionLike — functions, arrows, methods, accessors,
  // and constructors; broader than isMultiReturnJsxFunctionBody's #932
  // three-kind check, which only needs to catch JSX-returning callbacks and
  // was never exercised against class/object methods) — a return inside a
  // nested callback OR a class/object method declared in the factory body
  // belongs to that inner scope, not this factory (Copilot review, PR
  // #2342: the narrower check would misclassify a factory with, e.g., a
  // helper class whose method contains a `return` as having multiple
  // returns, declining it unnecessarily). A return nested in if/try/loop
  // blocks DOES count, so guard-clause factories are declassified instead
  // of splicing an early `return` into the component's init function
  // (#2341 BUG-3).
  let totalReturnCount = 0
  function countReturns(n: ts.Node): void {
    if (ts.isFunctionLike(n)) return
    if (ts.isReturnStatement(n)) { totalReturnCount++; return }
    ts.forEachChild(n, countReturns)
  }
  ts.forEachChild(node.body, countReturns)

  // Require exactly one top-level `return`, whose argument (after unwrapping
  // parens / `as const` / type-assertion) is a tuple (array literal) or a
  // shorthand-object literal.
  let returnExpr: ts.Expression | null = null
  let returnCount = 0
  for (const stmt of node.body.statements) {
    if (!ts.isReturnStatement(stmt)) continue
    returnCount++
    if (!stmt.expression) return { kind: 'reactive-shaped' }
    let expr: ts.Expression = stmt.expression
    while (ts.isParenthesizedExpression(expr)) expr = expr.expression
    // Accept `... as const` / `<const>...`
    if (ts.isAsExpression(expr)) expr = expr.expression
    if (ts.isTypeAssertionExpression(expr)) expr = expr.expression
    returnExpr = expr
  }
  // `totalReturnCount === 1 && returnCount === 1` jointly guarantee the
  // single return is a direct child of `node.body` (top-level returns are a
  // subset of total) — so a guard-clause / try-catch / loop return
  // declassifies the factory instead of silently producing an inert
  // component (#2341 BUG-3).
  if (totalReturnCount !== 1 || returnCount !== 1 || !returnExpr) return { kind: 'reactive-shaped' }

  const returnTupleIdentifiers: string[] = []
  let returnKind: 'tuple' | 'object'

  if (ts.isArrayLiteralExpression(returnExpr)) {
    returnKind = 'tuple'
    // Every element must be a plain identifier (no spreads, computed,
    // call expressions). Otherwise the caller-side rename would not be sound.
    for (const el of returnExpr.elements) {
      if (!ts.isIdentifier(el)) return { kind: 'reactive-shaped' }
      returnTupleIdentifiers.push(el.text)
    }
    if (returnTupleIdentifiers.length === 0) return { kind: 'reactive-shaped' }
  } else if (ts.isObjectLiteralExpression(returnExpr)) {
    returnKind = 'object'
    const hasNonShorthand = returnExpr.properties.some(p => !ts.isShorthandPropertyAssignment(p))
    if (hasNonShorthand) {
      return {
        kind: 'declined',
        declined: {
          code: 'BF111',
          detail: `return object of '${node.name.text}' uses non-shorthand properties`,
          loc,
        },
      }
    }
    for (const p of returnExpr.properties) {
      // Every property already proven ts.isShorthandPropertyAssignment above.
      returnTupleIdentifiers.push((p as ts.ShorthandPropertyAssignment).name.text)
    }
    if (returnTupleIdentifiers.length === 0) return { kind: 'reactive-shaped' }
  } else {
    return { kind: 'reactive-shaped' }
  }

  // Collect parameter names first — the rename-site walk below needs them
  // as part of `relevantNames` and to detect param-shadowing declarations
  // (BF114). Hoisted above local-binding/body-serialization collection
  // (#2341 BUG-1); it has no dependency on either.
  const params: string[] = []
  for (const p of node.parameters) {
    if (ts.isIdentifier(p.name)) {
      params.push(p.name.text)
      continue
    }
    // Destructured params are uncommon for this helper shape and out of
    // initial scope; the factory still wraps a reactive primitive, so
    // classify it as reactive-shaped rather than silently ignoring it.
    return { kind: 'reactive-shaped' }
  }

  // Collect local bindings in the factory body for identifier hygiene at
  // inlining time. Only direct-child declarations of the block are
  // considered — good enough for the typical helper shape.
  const localBindings: string[] = []
  for (const stmt of node.body.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        addBindingNames(decl.name, localBindings)
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      localBindings.push(stmt.name.text)
    }
  }

  // Names that call-site inlining may rename: params (substituted with
  // arbitrary argument expressions), local bindings (suffix-renamed for
  // per-call-site hygiene), and return identifiers (renamed to the
  // caller's destructure names). Every other identifier in the body is
  // left untouched — the #2341 BUG-1 fix for the old whole-body regex
  // renames, which corrupted string/template literals, property keys,
  // and `.prop` tails that merely happened to share a relevant name.
  const relevantNames = new Set<string>([...params, ...localBindings, ...returnTupleIdentifiers])

  const renameSites: FactoryRenameSite[] = []
  let shadowedParam: string | null = null

  /**
   * Recursive AST walk collecting rename sites for one kept statement.
   * `toBodyOffset` converts a position in `sourceFile` (this statement's
   * original source) to an offset in the final joined `bodyStatements`
   * string — see the join loop below for why this must stay a pure
   * function of `stmtStart`/`base`.
   */
  function collectRenameSites(root: ts.Node, toBodyOffset: (pos: number) => number): void {
    function push(id: ts.Identifier, form: 'plain' | 'shorthand'): void {
      renameSites.push({
        name: id.text,
        start: toBodyOffset(id.getStart(sourceFile)),
        end: toBodyOffset(id.getEnd()),
        form,
      })
    }

    function classify(id: ts.Identifier): void {
      if (!relevantNames.has(id.text)) return
      const p = id.parent
      // Pure-key / non-reference positions — never rename:
      if (isNonReferenceIdentifierPosition(id)) return

      // Shorthand dual-role positions → expansion form (renaming must
      // preserve the implied key): `{ name }` object literal / pattern.
      if (ts.isShorthandPropertyAssignment(p) && p.name === id) { push(id, 'shorthand'); return }
      if (ts.isBindingElement(p) && p.name === id && !p.propertyName &&
          ts.isObjectBindingPattern(p.parent)) {
        // ArrayBindingPattern trap: a tuple destructure element
        // (`const [a, b] = ...`) ALSO has propertyName === undefined —
        // the ts.isObjectBindingPattern(p.parent) check above is what
        // keeps tuple elements out of the shorthand-expansion path.
        if (params.includes(id.text)) shadowedParam = id.text            // decl of a param name → BF114
        push(id, 'shorthand')
        return
      }

      // Declaration-name positions → plain rename, but a param name
      // re-declared here is a shadow: params are substituted with
      // arbitrary argument expressions, so a shadowing declaration would
      // receive an invalid left-hand side (BF114 declines instead).
      const isDecl =
        (ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isBindingElement(p) ||
         ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) ||
         ts.isClassDeclaration(p) || ts.isClassExpression(p)) && p.name === id
      if (isDecl && params.includes(id.text)) shadowedParam = id.text

      push(id, 'plain')                                                   // genuine value reference or decl
    }

    function visit(n: ts.Node): void {
      // Never descend into type-land: annotations are stripped downstream,
      // and splicing an argument EXPRESSION into a type position would be
      // invalid JS.
      if (ts.isTypeNode(n) || ts.isTypeParameterDeclaration(n) ||
          ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return
      if (ts.isIdentifier(n)) { classify(n); return }                      // identifiers have no relevant children
      ts.forEachChild(n, visit)
    }

    visit(root)
  }

  // Serialize the body without the outer braces and without the return
  // statement — the return tuple/object is dissolved into caller-named
  // identifiers. `renameSites` is collected in this SAME loop so its
  // offsets (relative to the joined `bodyStatements` string) can never
  // drift from the join logic — this invariant is the single most fragile
  // part of the rename mechanism (#2341 BUG-1): site collection and
  // `bodyStatements` construction must use the identical statement filter,
  // identical `getText` slices, and identical '\n' join.
  const keptStatements = node.body.statements.filter(s => !ts.isReturnStatement(s))
  const pieces: string[] = []
  let base = 0
  for (const stmt of keptStatements) {
    const text = stmt.getText(sourceFile)
    const stmtStart = stmt.getStart(sourceFile)
    collectRenameSites(stmt, (pos) => pos - stmtStart + base)
    pieces.push(text)
    base += text.length + 1 // +1 for the '\n' join — MUST match the join below
  }
  const bodyStatements = pieces.join('\n')

  if (shadowedParam !== null) {
    return {
      kind: 'declined',
      declined: {
        code: 'BF114',
        detail: `parameter '${shadowedParam}' of '${node.name.text}' is shadowed by a nested declaration inside the factory body`,
        loc,
      },
    }
  }

  // Dev invariant: every collected site's [start, end) range must slice
  // out exactly the identifier text it was collected for, or the
  // bottom-to-top splice in inlineFactoryCallAtSite would corrupt
  // unrelated text. Cheap (bounded by body size) — kept as a permanent
  // guard against the offset math drifting under a future edit. Declines
  // rather than throwing (Copilot review, PR #2342): compileJSX does not
  // catch analyzer errors, so a thrown exception here would crash the
  // whole compilation instead of failing one factory loudly-but-
  // gracefully as a diagnostic — this should never trigger in practice,
  // but the failure mode if it ever does must stay "loud decline," not
  // "hard crash," matching this feature's whole design philosophy.
  for (const site of renameSites) {
    if (bodyStatements.slice(site.start, site.end) !== site.name) {
      return {
        kind: 'declined',
        declined: {
          code: 'BF111',
          detail:
            `internal rename-site offset mismatch for '${site.name}' — this is a compiler bug, ` +
            `please report it`,
          loc,
        },
      }
    }
  }

  return {
    kind: 'factory',
    info: {
      params,
      bodySource: bodyStatements,
      returnTupleIdentifiers,
      returnKind,
      localBindings,
      loc,
      renameSites,
    },
  }
}

function addBindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text)
    return
  }
  if (ts.isObjectBindingPattern(name)) {
    for (const el of name.elements) addBindingNames(el.name, out)
    return
  }
  if (ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) {
      if (ts.isOmittedExpression(el)) continue
      addBindingNames(el.name, out)
    }
  }
}

/**
 * Rewrite a source string by replacing each `const [a, b, ...] = factory(args)`
 * call at the source level with the inlined factory body — params
 * substituted with argument expressions, return tuple identifiers renamed
 * to caller destructure names, other local bindings suffix-renamed for
 * per-call uniqueness.
 *
 * Returns the rewritten source, or the original string if no inlining
 * applies (e.g., factory arity mismatch — those are left alone so the
 * analyzer can emit BF110 with an accurate source location).
 */
function rewriteFactoryCallsInSource(
  source: string,
  prescan: PrescanResult
): string {
  const { factories, sourceFile } = prescan

  // Collect edits: { start, end, replacement } tuples.
  type Edit = { start: number; end: number; replacement: string }
  const edits: Edit[] = []
  let callSiteIndex = 0
  // #2332 — factories actually inlined in this walk (not merely present in
  // `prescan.factories`; `maybeRewriteDecl` bails on arity mismatch/omitted
  // elements/rename destructures without inlining), so their
  // `requiredImports` can be re-provisioned without adding a dead import
  // for a factory that was never actually spliced in.
  const inlinedFactories = new Set<ReactiveFactoryInfo>()

  function visitStmt(node: ts.Node, inComponent: boolean): void {
    if (ts.isVariableStatement(node) && inComponent) {
      for (const decl of node.declarationList.declarations) {
        maybeRewriteDecl(node, decl)
      }
    }
    ts.forEachChild(node, (child) => {
      // Recurse into function bodies so destructured factory calls in
      // nested scopes (e.g. inside a component function) are picked up,
      // but do not descend into other module-level helper bodies — their
      // own factory calls (recursive factory definitions) are out of
      // scope for this round.
      if (ts.isFunctionDeclaration(child) && child.name && factories.has(child.name.text)) return
      visitStmt(child, inComponent || isPascalCaseComponentFn(child))
    })
  }

  function maybeRewriteDecl(stmt: ts.VariableStatement, decl: ts.VariableDeclaration): void {
    if (!decl.initializer || !ts.isCallExpression(decl.initializer)) return
    if (!ts.isIdentifier(decl.initializer.expression)) return
    const factoryName = decl.initializer.expression.text
    const factory = factories.get(factoryName)
    if (!factory) return

    if (ts.isArrayBindingPattern(decl.name)) {
      if (factory.returnKind !== 'tuple') return
      rewriteTupleDecl(stmt, decl.name, decl.initializer, factory)
      return
    }
    if (ts.isObjectBindingPattern(decl.name)) {
      if (factory.returnKind !== 'object') return
      rewriteObjectDecl(stmt, decl.name, decl.initializer, factory)
      return
    }
  }

  function rewriteTupleDecl(
    stmt: ts.VariableStatement,
    pattern: ts.ArrayBindingPattern,
    call: ts.CallExpression,
    factory: ReactiveFactoryInfo
  ): void {
    // Arity check — bail out on mismatch so the analyzer can report BF110
    // on the untouched source.
    const elements = pattern.elements
    if (elements.length !== factory.returnTupleIdentifiers.length) return

    // Caller-side identifier names (one per tuple slot). Omitted slots
    // and nested destructure patterns are out of scope — bail out so the
    // analyzer can emit BF110.
    const callerNames: string[] = []
    for (const el of elements) {
      if (ts.isOmittedExpression(el) || !ts.isIdentifier(el.name)) return
      callerNames.push(el.name.text)
    }

    // Exclude params + every return-tuple identifier from suffix-renaming
    // (they're renamed to caller names below instead).
    const excludeFromSuffixRename = new Set<string>(factory.params)
    for (const r of factory.returnTupleIdentifiers) excludeFromSuffixRename.add(r)

    const renameReturnToCallerNames = new Map<string, string>()
    for (let i = 0; i < factory.returnTupleIdentifiers.length; i++) {
      renameReturnToCallerNames.set(factory.returnTupleIdentifiers[i], callerNames[i])
    }

    inlineFactoryCallAtSite(stmt, factory, call.arguments, excludeFromSuffixRename, renameReturnToCallerNames)
  }

  function rewriteObjectDecl(
    stmt: ts.VariableStatement,
    pattern: ts.ObjectBindingPattern,
    call: ts.CallExpression,
    factory: ReactiveFactoryInfo
  ): void {
    // Shorthand destructuring only (no renames/defaults/rest) of names the
    // factory actually returns. Anything else bails so the analyzer can
    // report BF110/BF111 on the untouched source. Subset destructures are
    // allowed — a caller may destructure fewer than all returned names.
    const destructured = new Set<string>()
    for (const el of pattern.elements) {
      if (el.dotDotDotToken) return
      if (el.propertyName) return
      if (el.initializer) return
      if (!ts.isIdentifier(el.name)) return
      if (!factory.returnTupleIdentifiers.includes(el.name.text)) return
      destructured.add(el.name.text)
    }

    // Exclude params + the destructured names from suffix-renaming (caller
    // name already equals the property name under shorthand, C4). Returned
    // names the caller did NOT destructure are ordinary internal locals and
    // DO get suffix-renamed — otherwise two subset calls of the same
    // factory collide on the undestructured name.
    const excludeFromSuffixRename = new Set<string>(factory.params)
    for (const d of destructured) excludeFromSuffixRename.add(d)

    // No return-name→caller-name rename step: identity under shorthand.
    inlineFactoryCallAtSite(stmt, factory, call.arguments, excludeFromSuffixRename, null)
  }

  /**
   * Shared inlining tail for both return shapes: suffix-rename internal
   * bindings not in `excludeFromSuffixRename`, splice argument expressions
   * in for parameters, optionally rename return identifiers to caller
   * names (tuple path only — see C4 for why the object path passes null),
   * and push the resulting edit for this call site.
   */
  function inlineFactoryCallAtSite(
    stmt: ts.VariableStatement,
    factory: ReactiveFactoryInfo,
    args: ts.NodeArray<ts.Expression>,
    excludeFromSuffixRename: Set<string>,
    renameReturnToCallerNames: Map<string, string> | null
  ): void {
    const argTexts = args.map(a => a.getText(sourceFile))
    const thisCallIndex = callSiteIndex++
    const suffix = `_bf${thisCallIndex}`

    // Merged rename map, one entry per old name → replacement text.
    // Precedence (matches the pre-#2341 sequential-pass outcome): param
    // substitution > return→caller rename > internal suffix rename — later
    // `.set()` calls for the same key overwrite earlier ones below.
    const renames = new Map<string, string>()
    // 1. Suffix-rename internal bindings not excluded (tuple params/returns,
    //    or object-path destructured names — see excludeFromSuffixRename's
    //    callers).
    for (const name of factory.localBindings) {
      if (!excludeFromSuffixRename.has(name)) renames.set(name, name + suffix)
    }
    // 2. Return identifiers → caller destructure names (tuple path only).
    if (renameReturnToCallerNames) {
      for (const [n, caller] of renameReturnToCallerNames) {
        if (caller !== n) renames.set(n, caller) // identity rename = no-op, skip
      }
    }
    // 3. Parameters → argument expressions. Atomic arguments (bare
    //    identifiers, numeric literals, string literals) are spliced
    //    directly; anything more complex is wrapped in parens to preserve
    //    operator precedence at the splice site. Overwrites any same-name
    //    return rename above — param substitution wins, as before #2341.
    const atomicArg = /^(?:[\w$.]+|'[^'\\]*'|"[^"\\]*"|-?\d+(?:\.\d+)?)$/
    for (let i = 0; i < factory.params.length; i++) {
      const p = factory.params[i]
      const a = (argTexts[i] ?? 'undefined').trim()
      renames.set(p, atomicArg.test(a) ? a : `(${a})`)
    }

    // Apply the merged renames as a single bottom-to-top position splice
    // over `bodySource`, using the sites collected once at detection time
    // (#2341 BUG-1) — never a text search, so string/template-literal
    // contents, property keys, `.prop` tails, and JSX intrinsic tags are
    // never touched, and (unlike the old sequential regex passes) an
    // argument expression already spliced in for an earlier site can never
    // be re-scanned and corrupted by a later rename.
    let body = factory.bodySource
    for (let i = factory.renameSites.length - 1; i >= 0; i--) {
      const site = factory.renameSites[i]
      const repl = renames.get(site.name)
      if (repl === undefined) continue
      const text = site.form === 'shorthand' ? `${site.name}: ${repl}` : repl
      body = body.slice(0, site.start) + text + body.slice(site.end)
    }

    edits.push({
      start: stmt.getStart(sourceFile),
      end: stmt.getEnd(),
      replacement: body,
    })
    inlinedFactories.add(factory)
  }

  visitStmt(sourceFile, false)

  if (edits.length === 0) return source

  // #2332 — one deduped import statement per specifier for every inlined
  // cross-file factory's re-provisioned imports (type-only refs #2350, kept
  // on separate `import type { ... }` lines since a value and a type
  // import can't share one specifier list). Injected as a zero-width edit
  // so the ordinary bottom-to-top splice below applies it; the result is
  // indistinguishable from a hand-written import for every downstream
  // consumer (ctx.imports → SSR templateImports AND client
  // collectExternalImports both parse this same rewritten string).
  const importsBySpecifier = new Map<string, Map<string, string>>() // specifier -> localName -> exportedName
  const typeImportsBySpecifier = new Map<string, Map<string, string>>() // specifier -> localName -> exportedName
  for (const f of inlinedFactories) {
    for (const r of f.requiredImports ?? []) {
      const bySpecifier = r.isTypeOnly ? typeImportsBySpecifier : importsBySpecifier
      let names = bySpecifier.get(r.specifier)
      if (!names) { names = new Map(); bySpecifier.set(r.specifier, names) }
      names.set(r.localName, r.exportedName) // same-key duplicates are identical by prescan construction
    }
  }
  // Two different factories can independently need the same (specifier,
  // localName) — one only in value position, one only in type position
  // (#2350). The value import already brings the type into scope, so drop
  // the now-redundant type-only line rather than emit both (which TypeScript
  // would reject as a duplicate identifier).
  for (const [spec, typeNames] of typeImportsBySpecifier) {
    const valueNames = importsBySpecifier.get(spec)
    if (!valueNames) continue
    for (const local of [...typeNames.keys()]) {
      if (valueNames.has(local)) typeNames.delete(local)
    }
    if (typeNames.size === 0) typeImportsBySpecifier.delete(spec)
  }
  if (importsBySpecifier.size > 0 || typeImportsBySpecifier.size > 0) {
    // One sorted pass over the UNION of specifiers (value + type-only), not
    // two separately-sorted lists — the latter would leave the value/
    // type-only halves each internally sorted but not globally sorted
    // against each other (a type-only import from 'a' could land after a
    // value import from 'b'), an unstable-looking order across unrelated
    // refactors (Copilot review, PR #2351). Within each specifier, named-
    // import entries are sorted by local name too — `importsBySpecifier`/
    // `inlinedFactories` iterate in incidental AST-traversal/insertion
    // order (Copilot review, PR #2338).
    const buildLine = (names: Map<string, string>, keyword: string, spec: string) => {
      const specifiers = [...names]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([local, exported]) => (exported === local ? local : `${exported} as ${local}`))
      return `import ${keyword}{ ${specifiers.join(', ')} } from '${spec}'`
    }
    const allSpecifiers = new Set([...importsBySpecifier.keys(), ...typeImportsBySpecifier.keys()])
    const lines = [...allSpecifiers].sort().flatMap((spec) => {
      const out: string[] = []
      const valueNames = importsBySpecifier.get(spec)
      if (valueNames) out.push(buildLine(valueNames, '', spec))
      const typeNames = typeImportsBySpecifier.get(spec)
      if (typeNames) out.push(buildLine(typeNames, 'type ', spec))
      return out
    })
    const at = factoryImportInsertionOffset(sourceFile)
    edits.push({ start: at, end: at, replacement: at === 0 ? lines.join('\n') + '\n' : '\n' + lines.join('\n') })
  }

  // Apply edits from bottom to top so earlier offsets stay valid. A factory
  // with `requiredImports` is by definition imported, so the entry file has
  // at least one import statement and `at` above lands strictly inside the
  // import prologue — every call-site edit's start is strictly greater
  // (separated at minimum by the statement break after the last import), so
  // starts never tie and no sort tiebreak is needed.
  edits.sort((a, b) => b.start - a.start)
  let out = source
  for (const e of edits) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end)
  }
  return out
}

/**
 * Offset just after the last top-level import (else after the 'use client'
 * directive, else 0) in the prescan source file — where re-provisioned
 * factory imports are injected (#2332).
 */
function factoryImportInsertionOffset(sf: ts.SourceFile): number {
  let lastImportEnd = -1
  let directiveEnd = -1
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) { lastImportEnd = stmt.getEnd(); continue }
    if (directiveEnd === -1 && ts.isExpressionStatement(stmt) &&
        ts.isStringLiteral(stmt.expression) && stmt.expression.text === USE_CLIENT_DIRECTIVE) {
      directiveEnd = stmt.getEnd()
    }
  }
  return lastImportEnd >= 0 ? lastImportEnd : directiveEnd >= 0 ? directiveEnd : 0
}

function isPascalCaseComponentFn(node: ts.Node): boolean {
  if (ts.isFunctionDeclaration(node) && node.name) {
    return /^[A-Z]/.test(node.name.text)
  }
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isArrowFunction(node.initializer)) {
    return /^[A-Z]/.test(node.name.text)
  }
  return false
}

// =============================================================================
// BF110 diagnostic (#931)
// =============================================================================

/**
 * Build the diagnostic for a call site whose callee was recognised but
 * declined for inlining (#2325 — cross-file factories that rename their
 * return properties or capture their own module scope; #2332 — a
 * re-provisioned helper import collides with an existing binding). BF112
 * and BF113's wording is specific to their respective failure; every other
 * declined reason (currently only BF111 — non-shorthand return properties)
 * shares BF111's generic "cannot be inlined: <detail>" phrasing, matching
 * the wording used for the tuple call-site path.
 */
function declinedFactoryMessage(callee: string, d: DeclinedReactiveFactory): string {
  if (d.code === 'BF112') {
    return (
      `Reactive factory '${callee}' references ${d.detail} from its own module ` +
      `scope and cannot be inlined. Move the referenced helper(s) into this file, ` +
      `pass them as factory arguments, or inline the factory here.`
    )
  }
  if (d.code === 'BF113') {
    return (
      `Reactive factory '${callee}' cannot be inlined: it needs ${d.detail} ` +
      `imported into this file, but that name is already bound here to something ` +
      `else. Rename the conflicting binding in this file, or alias the import in ` +
      `the factory's own file (import { x as y }).`
    )
  }
  return `Reactive factory '${callee}' cannot be inlined: ${d.detail}.`
}

/** Diagnostic code for a declined reactive-factory call site (#2325 / #2332). */
function declinedFactoryErrorCode(code: DeclinedReactiveFactory['code']): ErrorCode {
  switch (code) {
    case 'BF112': return ErrorCodes.REACTIVE_FACTORY_MODULE_CAPTURE
    case 'BF113': return ErrorCodes.REACTIVE_FACTORY_IMPORT_COLLISION
    case 'BF114': return ErrorCodes.REACTIVE_FACTORY_PARAM_SHADOWED
    default: return ErrorCodes.REACTIVE_FACTORY_RENAME_UNSUPPORTED
  }
}

/**
 * Scan a compiled component context for destructures (tuple or object)
 * whose callee is neither `createSignal` / `createMemo` nor an inlinable
 * reactive factory. These are the silent-failure shapes that produced
 * broken client JS prior to factory inlining — emit BF110 (unrecognised
 * shape), BF111 (unsupported rename), or BF112 (module-scope capture) so
 * users get a clear message instead.
 *
 * Only walks top-level component-body statements, matching the scope the
 * inliner itself operates on (#931) — a factory call inside a nested block
 * is out of scope for both inlining and this diagnostic.
 */
export function validateReactiveFactoryCalls(ctx: AnalyzerContext): void {
  if (!ctx.componentNode) return
  const body = ts.isFunctionDeclaration(ctx.componentNode)
    ? ctx.componentNode.body
    : (ts.isBlock(ctx.componentNode.body) ? ctx.componentNode.body : null)
  if (!body) return

  for (const stmt of body.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!decl.initializer || !ts.isCallExpression(decl.initializer)) continue
      if (!ts.isIdentifier(decl.initializer.expression)) continue
      const callee = decl.initializer.expression.text
      const loc = getSourceLocation(stmt, ctx.sourceFile, ctx.filePath)

      if (ts.isArrayBindingPattern(decl.name)) {
        if (callee === 'createSignal' || callee === 'createMemo') continue
        // Env-signal factories (`createSearchParams`, #2057) are `createSignal`-
        // shaped and recognised structurally — a valid tuple destructure. Resolve
        // via the same path as recognition (`resolveEnvSignalKey`) so an aliased
        // import (`import { createSearchParams as csp }`) is accepted here too,
        // rather than falling through to a spurious BF110.
        if (resolveEnvSignalKey(decl.initializer, ctx)) continue
        // Async reactive factories (`createQuery`, #3165) return a
        // `[value, action]` tuple and are collected by `collectFactorySignal`.
        if (resolveSignalFactoryKind(decl.initializer, ctx)) continue

        const declinedEntry = ctx.declinedReactiveFactories.get(callee)
        if (declinedEntry) {
          ctx.errors.push(createError(
            declinedFactoryErrorCode(declinedEntry.code),
            loc,
            { severity: 'error', message: declinedFactoryMessage(callee, declinedEntry) }
          ))
          continue
        }

        const objectFactory = ctx.reactiveFactories.get(callee)
        if (objectFactory && objectFactory.returnKind === 'object') {
          ctx.errors.push(createError(ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY, loc, {
            severity: 'error',
            message:
              `'${callee}' is a reactive factory that returns an object — destructure ` +
              `it with a matching object pattern: const { ${objectFactory.returnTupleIdentifiers.join(', ')} } = ${callee}(...)`,
          }))
          continue
        }

        // Inlined factories were rewritten away before this analysis, so
        // anything still matching the shape is a destructure of an
        // unrecognised callee (imported helper, ad-hoc tuple fn, factory
        // with arity mismatch).
        ctx.errors.push(
          createError(
            ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY,
            loc,
            {
              severity: 'error',
              message:
                `Tuple destructuring of '${callee}(...)': this helper is not a ` +
                `recognised reactive factory (createSignal / createMemo / a ` +
                `same-file helper that wraps them with a single \`return [a, b, ...]\`).`,
              suggestion: {
                message:
                  `Inline the createSignal call at the call site, or move the ` +
                  `helper into this file as a function that returns a tuple of ` +
                  `identifiers at its single exit point.`,
              },
            }
          )
        )
        continue
      }

      if (ts.isObjectBindingPattern(decl.name)) {
        validateObjectFactoryDestructure(ctx, decl.name, callee, loc)
      }
    }
  }
}

/**
 * BF115 / BF116 (#3159): two `createSignal`/`createMemo` shapes that
 * mis-compiled silently before this pass existed, because
 * `validateReactiveFactoryCalls` above unconditionally `continue`s past any
 * array-pattern destructure whose callee is `createSignal`/`createMemo` —
 * it exists to validate an UNRECOGNISED callee, and never checked whether a
 * RECOGNISED one was actually called with a shape it supports.
 *
 * - **BF115 — tuple arity.** `createSignal(...)` returns `[getter, setter]`:
 *   a 1-element destructure keeps just the getter (`setter: null`,
 *   supported), but `collectSignal`'s `elements.length > 2` guard silently
 *   returns with NOTHING pushed to `ctx.signals` for anything wider — the
 *   whole declaration vanishes from the compiled output, and a same-name
 *   prop (`const [user, setUser, extra] = createSignal(props.user)` next to
 *   a `user` prop) silently mis-seeds `user` as the raw prop accessor
 *   instead of the signal. `createMemo(...)` returns a single getter, not a
 *   tuple, so ANY array-pattern destructure of it is a mismatch (it isn't
 *   even reachable through `collectMemo`, which requires an identifier
 *   binding — so today it silently produces nothing at all, not even an
 *   opaque local).
 * - **BF116 — extra arguments.** `createSignal(initialValue?)` takes 0 or 1
 *   argument; `createMemo(computeFn)` takes exactly 1; an env-signal factory
 *   (`createSearchParams()`) takes none. `collectSignal`/
 *   `collectMemo` only ever read `arguments[0]`, so any argument beyond it
 *   (`createSignal(props.user, { from: 'router' })`) is silently dropped
 *   from the emitted client JS with no diagnostic.
 *
 * Recognises the callee via `resolvePrimitiveKind` — the same
 * TypeChecker-backed, alias/namespace-import-safe resolution
 * `isSignalDeclaration`/`isMemoDeclaration` use — rather than the bare
 * identifier-text match `validateReactiveFactoryCalls` uses for BF110, so
 * an aliased import (`import { createSignal as sig }`) is still caught.
 *
 * This walks the analyzer's own parse of the ORIGINAL source AST (Phase 1),
 * which runs strictly before Phase 2 client-JS emission — the compiler's
 * own profile-mode `__bfId` argument (`ir-to-client-js/stringify/
 * declaration-emit.ts`, `profiler.ts`) is inserted later, during emission,
 * so it can never appear in a call this pass inspects and needs no
 * special-casing here.
 */
function validateReactiveFactoryArity(ctx: AnalyzerContext): void {
  if (!ctx.componentNode) return
  const body = ts.isFunctionDeclaration(ctx.componentNode)
    ? ctx.componentNode.body
    : (ts.isBlock(ctx.componentNode.body) ? ctx.componentNode.body : null)
  if (!body) return

  checkStatementsForReactiveFactoryArity(body.statements, ctx)

  // Conditional early-return branches get their own signal collection path
  // (#1414 cell #8 — `collectBranchSignals`, called from the "if statement
  // with JSX return" case in `visitComponentBody` above): a top-level `if`
  // whose then-branch returns JSX has its *direct* statements scanned for
  // `createSignal` declarations too, so a bad-arity call there mis-compiles
  // exactly like a top-level one would, and needs the same diagnostic — not
  // just the top-level scan above, which the branch's statements are never
  // members of.
  for (const stmt of body.statements) {
    if (!ts.isIfStatement(stmt)) continue
    if (!findJsxReturnInBlock(stmt.thenStatement)) continue
    if (!ts.isBlock(stmt.thenStatement)) continue
    checkStatementsForReactiveFactoryArity(stmt.thenStatement.statements, ctx)
  }
}

/**
 * BF115/BF116 over one flat list of statements — shared by the component
 * body's top-level scan and the conditional-branch scan above, both of
 * which only ever look at direct variable-statement children (never
 * recursing further), matching exactly what `collectSignal`/`collectMemo`
 * are reachable from in each case.
 */
function checkStatementsForReactiveFactoryArity(statements: readonly ts.Statement[], ctx: AnalyzerContext): void {
  for (const stmt of statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!decl.initializer || !ts.isCallExpression(decl.initializer)) continue
      const callExpr = decl.initializer
      const kind = resolvePrimitiveKind(callExpr, ctx)
      if (kind !== 'signal' && kind !== 'memo') continue

      const loc = getSourceLocation(stmt, ctx.sourceFile, ctx.filePath)
      const calleeText = callExpr.expression.getText(ctx.sourceFile)

      // Async reactive factories (`createQuery(fn, options?)`, #3165) return
      // `[value, action]` and take a request function plus options.
      const factoryKind = kind === 'signal' ? resolveSignalFactoryKind(callExpr, ctx) : null
      if (factoryKind !== null) {
        checkAsyncFactoryArity(decl, callExpr, calleeText, loc, ctx)
        if (factoryKind === 'mutation') checkMutationInitialOption(callExpr, calleeText, ctx)
        continue
      }

      // BF115: tuple-destructure arity. `createMemo` never returns a tuple
      // (maxArity 0 — any array-pattern destructure of it is a mismatch);
      // `createSignal` returns 1-2 elements.
      if (ts.isArrayBindingPattern(decl.name)) {
        const elementCount = decl.name.elements.length
        const maxArity = kind === 'signal' ? 2 : 0
        if (elementCount < 1 || elementCount > maxArity) {
          ctx.errors.push(createError(ErrorCodes.REACTIVE_FACTORY_ARITY_MISMATCH, loc, {
            severity: 'error',
            message: kind === 'signal'
              ? (elementCount === 0
                  ? `'${calleeText}(...)' returns a 2-element tuple '[getter, setter]' — this ` +
                    `destructure binds 0 elements, so neither the getter nor the setter is ` +
                    `reachable. Use 'const [get, set] = ${calleeText}(...)' or ` +
                    `'const [get] = ${calleeText}(...)'.`
                  : `'${calleeText}(...)' returns a 2-element tuple '[getter, setter]' (a ` +
                    `1-element destructure keeps just the getter) — this destructure has ` +
                    `${elementCount} elements. The extra binding(s) are silently dropped from ` +
                    `the compiled output today. Use 'const [get, set] = ${calleeText}(...)' or ` +
                    `'const [get] = ${calleeText}(...)'.`)
              : `'${calleeText}(...)' returns a single getter function, not a tuple — this ` +
                `destructures ${elementCount} element${elementCount === 1 ? '' : 's'} from it. ` +
                `Use 'const value = ${calleeText}(...)' instead.`,
          }))
          // Already flagged for this shape; the argument-count check below
          // would be redundant noise on a declaration already rejected.
          continue
        }
      }

      // BF116: extra call arguments. `createSignal`/`createMemo` accept at
      // most 1; an env-signal factory (`createSearchParams()`, which also
      // resolves to kind `'signal'`) takes none — its value comes from the
      // request env, so any argument is dropped just the same.
      const isEnvSignal = kind === 'signal' && resolveEnvSignalKey(callExpr, ctx) !== null
      const maxArgs = isEnvSignal ? 0 : 1
      if (callExpr.arguments.length > maxArgs) {
        ctx.errors.push(createError(ErrorCodes.REACTIVE_FACTORY_EXTRA_ARGUMENTS, loc, {
          severity: 'error',
          message: isEnvSignal
            ? `'${calleeText}()' takes no arguments (its value is read from the request ` +
              `environment), but this call passes ${callExpr.arguments.length}. The ` +
              `argument(s) are silently dropped from the compiled client JS today; remove them.`
            : `'${calleeText}(...)' accepts at most 1 argument (${kind === 'signal' ? 'the initial value' : 'the compute function'}), ` +
              `but this call passes ${callExpr.arguments.length}. The extra argument(s) are ` +
              `silently dropped from the compiled client JS today; remove them, or fold ` +
              `whatever they configure into the ${kind === 'signal' ? 'initial value expression' : 'compute function body'}.`,
        }))
      }
    }
  }
}

/**
 * BF115 / BF116 for an async reactive factory (`createQuery(fn, options?)`,
 * #3165): it returns `[value, action]` (a 1-element destructure keeps just
 * the value; `[, action]` keeps just the action) and takes the request
 * function plus an optional options object. `collectFactorySignal` only
 * reads those two arguments, so a third would be dropped from the client JS.
 */
function checkAsyncFactoryArity(
  decl: ts.VariableDeclaration,
  callExpr: ts.CallExpression,
  calleeText: string,
  loc: SourceLocation,
  ctx: AnalyzerContext,
): void {
  if (ts.isArrayBindingPattern(decl.name)) {
    const elementCount = decl.name.elements.length
    if (elementCount < 1 || elementCount > 2) {
      ctx.errors.push(createError(ErrorCodes.REACTIVE_FACTORY_ARITY_MISMATCH, loc, {
        severity: 'error',
        message:
          `'${calleeText}(...)' returns a 2-element tuple '[value, action]' — this destructure has ` +
          `${elementCount} elements. Use 'const [value, action] = ${calleeText}(...)', ` +
          `'const [value] = ${calleeText}(...)' or 'const [, action] = ${calleeText}(...)'.`,
      }))
      return
    }
  }
  if (callExpr.arguments.length > 2) {
    ctx.errors.push(createError(ErrorCodes.REACTIVE_FACTORY_EXTRA_ARGUMENTS, loc, {
      severity: 'error',
      message:
        `'${calleeText}(...)' accepts at most 2 arguments (the request function and the options), ` +
        `but this call passes ${callExpr.arguments.length}. The extra argument(s) are dropped from the ` +
        `compiled client JS; remove them.`,
    }))
  }
}

/**
 * BF118 (#3210): an `initial` key in `createMutation`'s options. A mutation's
 * value is `undefined` until its action is called (spec/async.md §7.4), and
 * the runtime ignores the key, so an author who writes it expects a seed
 * that never happens. Only an object-literal `options` is read, the same
 * structural read `createQuery`'s `initial` goes through; any other shape
 * carries no key the compiler can see.
 */
function checkMutationInitialOption(callExpr: ts.CallExpression, calleeText: string, ctx: AnalyzerContext): void {
  const initialNode = factoryInitialNode(callExpr.arguments[1])
  if (initialNode.kind !== 'expression') return
  ctx.errors.push(createError(ErrorCodes.MUTATION_INITIAL_OPTION, getSourceLocation(initialNode.node, ctx.sourceFile, ctx.filePath), {
    severity: 'error',
    message:
      `'${calleeText}(...)' takes no 'initial' option: a mutation's value is undefined until its action is ` +
      `called, so this value would never be used. Use 'createQuery' for a value that needs an initial state.`,
  }))
}

/**
 * BF013 (#2771): a reactive primitive called through a namespace import
 * (`import * as bf from '@barefootjs/client'`, `bf.createSignal(...)`)
 * that `resolvePrimitiveKind`'s checker-based slow path could not resolve
 * — no shared `ts.Program` was supplied for this compile. Fast-path
 * recognition only matches a bare identifier callee, so the call is
 * silently dropped from `ctx.signals`/`ctx.memos`/etc. while every
 * reference to its result survives in the emitted output, throwing
 * ReferenceError at hydrate.
 *
 * Gated on non-recognition, not on the namespace-import shape itself:
 * when a checker IS available (vite always supplies one via
 * `corpus-program.ts`), `resolvePrimitiveKind` already resolves this
 * shape soundly end-to-end, and this pass must not flag what the
 * checker-aided path already handles correctly.
 *
 * Scoped to the component's own top-level statements, mirroring
 * `validateReactiveFactoryCalls` above — a namespace-qualified call
 * inside a handler/effect body is emitted verbatim and runs fine at
 * hydrate (the namespace import itself is re-emitted, #2767 follow-up),
 * so walking into nested bodies would produce false refusals.
 */
function validateNamespaceQualifiedPrimitives(ctx: AnalyzerContext): void {
  if (!ctx.componentNode) return
  const body = ts.isFunctionDeclaration(ctx.componentNode)
    ? ctx.componentNode.body
    : (ts.isBlock(ctx.componentNode.body) ? ctx.componentNode.body : null)
  if (!body) return

  for (const stmt of body.statements) {
    const calls: ts.CallExpression[] = []
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        let init = decl.initializer
        // `const [n] = bf.createSignal(0)[0]` — vanishingly rare, but the
        // element-access wrapper must not hide the call underneath it.
        if (init && ts.isElementAccessExpression(init)) init = init.expression
        if (init && ts.isCallExpression(init)) calls.push(init)
      }
    } else if (ts.isExpressionStatement(stmt) && ts.isCallExpression(stmt.expression)) {
      calls.push(stmt.expression)
    }

    for (const call of calls) {
      const callee = call.expression
      if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) continue
      const primitive = callee.name.text
      if (!(primitive in PRIMITIVE_CANONICAL_NAMES)) continue
      if (resolvePrimitiveKind(call, ctx) !== null) continue // checker resolved it — sound, no diagnostic
      const ns = callee.expression.text
      if (!isClientNamespaceImportName(ns, ctx)) continue // import identity, not the bare name
      if (isNamespaceNameShadowedAtComponentTopLevel(ns, body, ctx)) continue

      const loc = getSourceLocation(stmt, ctx.sourceFile, ctx.filePath)
      ctx.errors.push(
        createError(ErrorCodes.PRIMITIVE_VIA_NAMESPACE_IMPORT, loc, {
          severity: 'error',
          message:
            `'${ns}.${primitive}(...)' calls a @barefootjs/client reactive primitive through the namespace ` +
            `import 'import * as ${ns}' and was not recognized by the analyzer. The declaration is dropped ` +
            `from the compiled output and every reference to it throws ReferenceError at hydrate.`,
          suggestion: {
            message:
              `Import the primitive by name: import { ${primitive} } from '@barefootjs/client' and call ` +
              `${primitive}(...) directly. (A shared ts.Program passed via CompileOptions.program lets the ` +
              `analyzer resolve the namespace through the TypeChecker; without one the named form is required.)`,
            escape: [{ kind: 'rewrite' }],
          },
        })
      )
    }
  }
}

function isClientNamespaceImportName(name: string, ctx: AnalyzerContext): boolean {
  return ctx.imports.some(
    imp =>
      imp.source === '@barefootjs/client' &&
      !imp.isTypeOnly &&
      imp.specifiers.some(s => s.isNamespace && s.name === name)
  )
}

/**
 * A component-top-level binding that shadows the namespace import name
 * (a local `const bf = ...`/function `bf`, or a prop param/props-object
 * named `bf`) means `bf.createSignal` in THIS component isn't the client
 * namespace at all — refusing would be a false positive. Does not model a
 * shadow introduced in a nested block above the call site (same accepted
 * posture as the checker-aided fast path).
 */
function isNamespaceNameShadowedAtComponentTopLevel(
  name: string,
  body: ts.Block,
  ctx: AnalyzerContext
): boolean {
  if (ctx.propsObjectName === name) return true
  if (ctx.propsParams.some(p => p.name === name)) return true
  for (const stmt of body.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === name) return true
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === name) return true
      }
    }
  }
  return false
}

/**
 * Object-destructure half of `validateReactiveFactoryCalls` (#2325). Split
 * out so the tuple path above stays a straight read of the pre-#2325 logic
 * (the tuple diagnostics are pinned by pre-existing tests) while this path
 * covers the previously-silent object-destructure failure modes: an
 * unrecognised callee, a tuple factory destructured as an object, a rename/
 * default/rest destructure of a shorthand-only factory, an unknown
 * property, a declined (BF111/BF112/BF113) factory, or an uninspectable
 * import that looks reactive-factory-shaped by name.
 */
function validateObjectFactoryDestructure(
  ctx: AnalyzerContext,
  pattern: ts.ObjectBindingPattern,
  callee: string,
  loc: SourceLocation
): void {
  const factory = ctx.reactiveFactories.get(callee)
  if (factory) {
    // Return-shape mismatch takes priority over element-form validation: a
    // tuple-return factory destructured as an object is *never* valid,
    // regardless of whether the object pattern happens to use shorthand or
    // a rename/default/rest element — always point the caller at positional
    // destructuring (BF110) instead of the shorthand-only guidance below
    // (BF111), which only makes sense for genuinely object-return factories.
    if (factory.returnKind === 'tuple') {
      ctx.errors.push(createError(ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY, loc, {
        severity: 'error',
        message:
          `'${callee}' is a reactive factory that returns a tuple — destructure ` +
          `it positionally: const [${factory.returnTupleIdentifiers.join(', ')}] = ${callee}(...)`,
      }))
      return
    }

    const hasUnsupportedElement = pattern.elements.some(
      el => !!el.propertyName || !!el.initializer || !!el.dotDotDotToken || !ts.isIdentifier(el.name)
    )
    if (hasUnsupportedElement) {
      ctx.errors.push(createError(ErrorCodes.REACTIVE_FACTORY_RENAME_UNSUPPORTED, loc, {
        severity: 'error',
        message:
          `Object destructure of reactive factory '${callee}' uses a property ` +
          `rename, default, or rest element; only shorthand destructuring of ` +
          `{ ${factory.returnTupleIdentifiers.join(', ')} } is supported.`,
      }))
      return
    }

    const unknown = pattern.elements
      .map(el => (ts.isIdentifier(el.name) ? el.name.text : ''))
      .filter(name => name && !factory.returnTupleIdentifiers.includes(name))
    if (unknown.length > 0) {
      const label = unknown.length === 1 ? 'property' : 'properties'
      ctx.errors.push(createError(ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY, loc, {
        severity: 'error',
        message:
          `Object destructure of reactive factory '${callee}' references ${label} ` +
          `'${unknown.join("', '")}' not present in its return { ${factory.returnTupleIdentifiers.join(', ')} }.`,
      }))
      return
    }

    // Shorthand object pattern that matches the factory's return shape —
    // already inlined; nothing to report.
    return
  }

  const declinedEntry = ctx.declinedReactiveFactories.get(callee)
  if (declinedEntry) {
    ctx.errors.push(createError(
      declinedFactoryErrorCode(declinedEntry.code),
      loc,
      { severity: 'error', message: declinedFactoryMessage(callee, declinedEntry) }
    ))
    return
  }

  if (ctx.reactiveShapedHelpers.has(callee)) {
    ctx.errors.push(createError(ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY, loc, {
      severity: 'error',
      message:
        `Object destructure of '${callee}(...)': this helper wraps a reactive ` +
        `primitive but does not match the inlinable factory shape (single ` +
        '`return { a, b }` of shorthand identifiers at its one exit point).',
    }))
    return
  }

  // Proven non-reactive import (helper file resolved, read, and found to
  // export nothing reactive-shaped under this name) — silent, correctly
  // (C2: an ordinary object destructure must not become a false positive).
  if (ctx.cleanFactoryImports.has(callee)) return

  // Last resort: an import the compiler cannot inspect (non-relative or
  // unresolvable path) whose name looks like a hook/factory. Name-based
  // heuristic only — false negatives here fall through to silence, which
  // matches this file's ordinary-object-destructure default (C2).
  let matchedImportSource: string | null = null
  for (const imp of ctx.imports) {
    if (imp.isTypeOnly) continue
    const spec = imp.specifiers.find(s => !s.isTypeOnly && (s.alias ?? s.name) === callee)
    if (spec) {
      matchedImportSource = imp.source
      break
    }
  }
  if (
    matchedImportSource !== null &&
    !matchedImportSource.startsWith('@barefootjs/') &&
    /^(use|create)[A-Z]/.test(callee)
  ) {
    ctx.errors.push(createError(ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY, loc, {
      severity: 'error',
      message:
        `Object destructure of imported '${callee}(...)': the compiler cannot ` +
        `inspect this import (non-relative or unresolvable path), so if it wraps ` +
        `createSignal/createMemo the destructured bindings will not be reactive. Move ` +
        `the helper to a relative-imported file or inline its body.`,
    }))
  }
  // Otherwise: ordinary object destructure of unrelated code — leave untouched (C2).
}

// =============================================================================
// Export
// =============================================================================

export { type AnalyzerContext } from './analyzer-context.ts'
