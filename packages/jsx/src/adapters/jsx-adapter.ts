/**
 * BarefootJS JSX Adapter Base Class
 *
 * Shared logic for JSX-based template adapters (Hono, Test, etc.).
 * Provides SSR signal initializers, import formatting, and hydration markers.
 */

import type {
  AttrValue,
  ComponentIR,
  ConstantInfo,
  FunctionInfo,
  IRNode,
  IRTemplatePart,
  ImportSpecifier,
  SourceLocation,
} from '../types.ts'
import { isElidedFactoryGetter } from '../types.ts'
import { templatePartsToJsExpr } from '../template-parts.ts'
import { BF_SCOPE, BF_SLOT, BF_COND } from '@barefootjs/shared'
import { BaseAdapter } from './interface.ts'
import type { CallbackBodyAcceptor } from './interface.ts'
import { ENV_SIGNAL_CLIENT_FACTORY } from './env-signal.ts'
import { formatParamWithType, closeOverWritersOfMutableBindings } from '../module-exports.ts'
import { extractFreeIdentifiersFromText } from '../ir-to-client-js/csr-substitute.ts'
import { identifierPattern } from '../identifier-pattern.ts'
import { componentScopeNames } from './computed-const.ts'
import { isModuleLexicalConstant, isModuleLexicalFunction } from '../module-scope.ts'

export interface JsxAdapterConfig {
  /** Use typed versions (typedInitialValue, etc.) for type-safe .tsx output */
  preserveTypes: boolean
}

export abstract class JsxAdapter extends BaseAdapter {
  protected componentName: string = ''

  /** Subclasses define whether to use typed values for type-safe output */
  protected abstract jsxConfig: JsxAdapterConfig

  /**
   * JS-runtime adapters (Hono SSR, CSR, the test adapter) render an off-subset
   * callback body by running it verbatim, so the compiler need not raise a
   * universal Phase-1 diagnostic for a `filter`/`sort`/… body it can't lower.
   * DSL adapters extend `BaseAdapter` and leave this undefined.
   * See `spec/callback-fidelity.md`.
   */
  acceptsCallbackBody: CallbackBodyAcceptor = () => true

  // ===========================================================================
  // Import Formatting
  // ===========================================================================

  protected formatImportSpecifiers(
    specifiers: ImportSpecifier[]
  ): string {
    const defaultSpec = specifiers.find((s) => s.isDefault)
    const namespaceSpec = specifiers.find((s) => s.isNamespace)
    const namedSpecs = specifiers.filter((s) => !s.isDefault && !s.isNamespace)

    const parts: string[] = []

    if (defaultSpec) {
      parts.push(defaultSpec.alias || defaultSpec.name)
    }

    if (namespaceSpec) {
      parts.push(`* as ${namespaceSpec.name}`)
    }

    if (namedSpecs.length > 0) {
      const named = namedSpecs
        .map((s) => (s.alias ? `${s.name} as ${s.alias}` : s.name))
        .join(', ')
      parts.push(`{ ${named} }`)
    }

    return parts.join(', ')
  }

  // ===========================================================================
  // SSR Signal Initializers
  // ===========================================================================

  /**
   * Generate SSR no-op initializers for signals, memos, constants, and
   * functions. Performs transitive dependency analysis to skip
   * unreachable declarations.
   *
   * Public (and contracted at the `TemplateAdapter` level as an
   * optional method) since #1290 step 3: the divergence between
   * JS-runtime adapters (which implement this) and DSL adapters
   * (which leave it `undefined`) is now type-visible instead of
   * hidden inside the `JsxAdapter` inheritance branch.
   */
  generateSignalInitializers(ir: ComponentIR, jsxBody: string): string {
    const lines: string[] = []
    const { preserveTypes } = this.jsxConfig

    // Build primary reference text for reachability analysis:
    // jsxBody + signal initial values + memo computations (these are the "consumers")
    const primaryRefs = [jsxBody]
    for (const signal of ir.metadata.signals) {
      if (signal.isModule) continue
      primaryRefs.push(signal.initialValue)
    }
    for (const memo of ir.metadata.memos) {
      if (memo.isModule) continue
      primaryRefs.push(memo.computation)
    }
    const primaryRefText = primaryRefs.join('\n')

    // Collect local declarations and their bodies for dependency analysis
    const localFunctions = ir.metadata.localFunctions.filter(f => !f.isExported)
    const localConstants = ir.metadata.localConstants.filter(c => !c.isExported && c.value)
    const declarations = [
      ...localFunctions.map(f => ({ name: f.name, body: f.body })),
      ...localConstants.map(c => ({ name: c.name, body: c.value! })),
    ]

    // Find reachable declarations via transitive dependency analysis
    const reachable = closeOverWritersOfMutableBindings(
      primaryRefText,
      declarations,
      new Set(
        ir.metadata.localConstants
          .filter(c => (c.declarationKind ?? 'const') !== 'const')
          .map(c => c.name),
      ),
    )

    // Also check which signal setters are referenced
    const reachableBodies = [...reachable].map(name => {
      const func = localFunctions.find(f => f.name === name)
      if (func) return func.body
      const constant = localConstants.find(c => c.name === name)
      return constant?.value ?? ''
    }).join('\n')
    const setterRefText = primaryRefText + '\n' + reachableBodies

    for (const signal of ir.metadata.signals) {
      if (signal.isModule) continue
      if (signal.envReader) {
        // Env signal (#2057): call the real runtime factory so SSR resolves the
        // request query through the installed server env reader, not a static
        // initial value. Emit the factory as written (alias / namespace aware),
        // matching the import re-emitted into the SSR module; fall back to the
        // canonical name if the callee text wasn't captured.
        const factory = signal.envFactory ?? ENV_SIGNAL_CLIENT_FACTORY[signal.envReader]
        if (factory) {
          lines.push(
            signal.setter
              ? `  const [${signal.getter}, ${signal.setter}] = ${factory}()`
              : `  const [${signal.getter}] = ${factory}()`,
          )
        }
        continue
      }
      // An elided async-factory value (#3245) has no getter binding in the
      // source at all — `signal.getter` is a synthesized internal name that
      // nothing in the template or event handlers ever references. Emitting
      // its SSR stub would leak that compiler-internal name into the SSR
      // module for a binding nothing reads; the action's own SSR stub
      // (below) is unaffected and still emitted when referenced. See
      // `isElidedFactoryGetter`'s docstring for the full rationale.
      if (!isElidedFactoryGetter(signal)) {
        // Create a getter that returns the initial value for SSR
        const rawInitialValue = preserveTypes
          ? (signal.typedInitialValue ?? signal.initialValue)
          : signal.initialValue
        const initialValue = rawInitialValue.trim().startsWith('{') ? `(${rawInitialValue})` : rawInitialValue

        // When preserveTypes and typedInitialValue is absent but signal.type has a meaningful
        // type from a generic parameter, add a type assertion to prevent TS inference issues.
        // A bare `object` raw is the analyzer's coarse KIND, not a real type — asserting
        // `as object` only destroys the initializer's inferred literal type (a
        // `{ x: 0, y: 0 }` signal getter stops matching `() => { x: number; y: number }`).
        const needsTypeAssertion = preserveTypes
          && !signal.typedInitialValue
          && signal.type.kind !== 'unknown'
          && signal.type.kind !== 'primitive'
          && signal.type.raw !== 'object'
        if (needsTypeAssertion) {
          lines.push(`  const ${signal.getter} = () => ${initialValue} as ${signal.type.raw}`)
        } else {
          lines.push(`  const ${signal.getter} = () => ${initialValue}`)
        }
      }

      // An async factory's action (#3165): the request function never runs on
      // the server, so a reference that survives into SSR (e.g. forwarded to a
      // child as a prop) gets a no-op. Since #3166, `action.isPending()` /
      // `action.error()` are ordinary, IR-visible seeded values
      // (`false` / `undefined`, spec/async.md §7.3) rather than refused —
      // this SSR stub is what a template position's `fetchPosts.isPending()`
      // actually calls at render time (this file's execution model runs the
      // real JS text, unlike a DSL adapter's `parsedCondition`-based
      // substitution), so it must carry working accessors, not just be
      // callable itself.
      const action = signal.factory?.action
      if (action && identifierPattern(action).test(setterRefText)) {
        lines.push(preserveTypes
          ? `  const ${action}: any = Object.assign(() => {}, { isPending: () => false, error: () => undefined })`
          : `  const ${action} = Object.assign(() => {}, { isPending: () => false, error: () => undefined })`)
      }

      // Create a no-op setter for SSR — omit entirely if not referenced anywhere
      if (signal.setter) {
        const setterUsed = identifierPattern(signal.setter).test(setterRefText)
        if (setterUsed) {
          // The real `createSignal<T>` setter accepts `T | ((prev: T) =>
          // T)` (`packages/client/src/reactive.ts`'s `Signal<T>`). The
          // untyped `(..._args: any[]) => {}` stub gave every `setX((prev)
          // => ...)` updater-function call site an `any[]`-typed argument
          // position — not a function-typed one — so the arrow's own
          // `prev` parameter had no contextual type to infer from and
          // `tsc` flagged it implicit-any (TS7006, #2573 chart family).
          // Mirror the real setter's signature whenever the signal's type
          // is known, so updater-function callers keep their inference;
          // fall back to the untyped stub only when it isn't (matches
          // `needsTypeAssertion`'s `'unknown'` guard just above).
          const setterType = preserveTypes && signal.type.kind !== 'unknown'
            ? `(valueOrFn: ${signal.type.raw} | ((prev: ${signal.type.raw}) => ${signal.type.raw})) => void`
            : null
          lines.push(
            setterType
              ? `  const ${signal.setter}: ${setterType} = () => {}`
              : `  const ${signal.setter} = (..._args: any[]) => {}`,
          )
        }
      }
    }

    for (const memo of ir.metadata.memos) {
      if (memo.isModule) continue
      // Evaluate memo computation at SSR time
      const computation = preserveTypes
        ? (memo.typedComputation ?? memo.computation)
        : memo.computation
      lines.push(`  const ${memo.name} = ${computation}`)
    }

    // Include local constants — skip unreachable ones (only used in event
    // handlers). Genuinely module-scope constants are NOT localised here:
    // they're emitted at module scope by `generateModuleScopeDeclarations`
    // so module-scope types that reference them (via `typeof`) keep
    // resolving, matching the client bundle's `emitModuleLevelDeclarations`
    // (#2570). `moduleScopeDeclarations` — not the raw `isModule` flag
    // — decides the split; see its docstring.
    const moduleScope = this.moduleScopeDeclarations(ir)
    for (const constant of ir.metadata.localConstants) {
      if (constant.isExported) continue
      if (moduleScope.has(constant)) continue
      const keyword = constant.declarationKind ?? 'const'
      if (!constant.value) {
        // No initializer (e.g. `let emblaApi: EmblaCarouselType | undefined`)
        // — carry the declared type annotation through so `.tsx` output
        // doesn't fall back to implicit `any` (TS7034/TS7005, #2573).
        const typeAnnotation =
          preserveTypes && (constant.typeAnnotation ?? constant.type)
            ? `: ${constant.typeAnnotation ?? constant.type?.raw}`
            : ''
        lines.push(`  ${keyword} ${constant.name}${typeAnnotation}`)
        continue
      }
      // Skip client-only constructs in SSR (`ConstantInfo.systemConstructKind`,
      // decided by the analyzer from the initializer's AST, #3542):
      // - createContext() — only used client-side via provideContext/useContext
      // - new WeakMap() — client-side cross-component shared state
      if (constant.systemConstructKind) continue

      // Skip unreachable constants (only used in event handler code paths)
      if (!reachable.has(constant.name)) continue

      const constValue = preserveTypes
        ? (constant.typedValue ?? constant.value)
        : constant.value
      // Preserve an explicit `let` type annotation from source (#2589) —
      // without it, TS infers the initializer's (often narrower) type and
      // later reassignments/reads fail under strict (TS7034/TS7005, and
      // TS2339 via `never` narrowing). `const` is left alone: its type
      // always infers correctly from the (immutable) initializer, so
      // adding annotations there would only churn snapshots.
      const letTypeAnnotation =
        preserveTypes && keyword === 'let' && constant.typeAnnotation
          ? `: ${constant.typeAnnotation}`
          : ''
      lines.push(`  ${keyword} ${constant.name}${letTypeAnnotation} = ${constValue}`)
    }

    // Include local functions — skip unreachable ones (only used in event
    // handlers). Genuinely module-scope functions stay at module scope,
    // same as constants above.
    for (const func of localFunctions) {
      if (moduleScope.has(func)) continue
      if (!reachable.has(func.name)) continue
      // Prefer the source-verbatim signature when types are preserved so
      // type-predicate annotations (`element is { tag: unknown; … }`) and
      // explicit `:unknown` parameter annotations survive into the emit.
      // See FunctionInfo.typedParams docstring (#1453).
      const params = preserveTypes && func.typedParams !== undefined
        ? func.typedParams
        : func.params.map(formatParamWithType).join(', ')
      const returnAnnotation = preserveTypes && func.typedReturnType
        ? `: ${func.typedReturnType}`
        : ''
      const body = preserveTypes
        ? (func.typedBody ?? func.body)
        : func.body
      const asyncKw = func.isAsync ? 'async ' : ''
      lines.push(`  ${asyncKw}function ${func.name}(${params})${returnAnnotation} ${body}`)
    }

    return lines.join('\n')
  }

  // ===========================================================================
  // Module-Scope Declarations
  // ===========================================================================

  /**
   * The declarations that genuinely live at module scope in the emitted
   * template.
   *
   * A module const, and a `function` declared outside the component, are
   * lexically module-scoped (`module-scope.ts`) and stay there whatever
   * names they read: inside a module declaration a name the component also
   * binds is the module's own binding, an import or a global, never the
   * component's. Moving such a declaration into the component body because
   * it reads a name the component binds made it read the component's value
   * (#3739).
   *
   * A `function` declared INSIDE the component body is collected with
   * `isModule` set too (the module walk is the one that reaches it), so that
   * flag alone is not a lexical-scope oracle. Such a helper (calendar's
   * `renderMonthGrid`, xyflow's edge handlers) is hoisted only when it
   * closes over nothing of the component: candidates are demoted by a
   * forward-reachability fixpoint, mirroring the client bundle's
   * `computeDeclarationScopes` (`ir-to-client-js/compute-scope.ts`): a
   * candidate that references component scope — a signal getter/setter, a
   * memo, a prop, a body const/function, or an already-demoted candidate
   * — is component-scoped, transitively. References are REAL identifier
   * nodes from a TS AST walk (`extractFreeIdentifiersFromText`), not text
   * matches — a component-scope name occurring inside a candidate's
   * string literal (`[data-state="open"]` vs a body const `open`) is not
   * a reference and must not demote it. A candidate named like a module
   * declaration stays in the body: hoisted, it would redeclare that name.
   *
   * EXPORTED declarations are module-scoped by construction: `export` is
   * only legal at module top level.
   *
   * The answer is a set of DECLARATIONS, not of names: a component const or
   * function named like a module one is a second declaration, emitted in
   * the body while the module one is emitted at module scope.
   *
   * Memoized per IR: `generateModuleScopeDeclarations` (module emission)
   * and `generateSignalInitializers` (body emission) must agree on the
   * split or a declaration is emitted twice or not at all.
   */
  private readonly moduleScopeCache = new WeakMap<ComponentIR, ReadonlySet<ConstantInfo | FunctionInfo>>()

  protected moduleScopeDeclarations(ir: ComponentIR): ReadonlySet<ConstantInfo | FunctionInfo> {
    const cached = this.moduleScopeCache.get(ir)
    if (cached) return cached

    const moduleScope = new Set<ConstantInfo | FunctionInfo>()
    const moduleNames = new Set<string>()
    for (const c of ir.metadata.localConstants) {
      // JSX-valued consts are inlined at their usage sites at IR level
      // (#547/#569) — same skip as the client's `classifyConstant`.
      if (!isModuleLexicalConstant(c) || c.isJsx || c.isJsxFunction) continue
      moduleScope.add(c)
      moduleNames.add(c.name)
    }
    // JSX-returning helpers (single- and multi-return) are inlined at
    // their call sites (#569/#932); emitting them too would resurrect
    // them as dead module-scope declarations — and the multi-return
    // bodies carry raw source JSX that must not reach the template
    // verbatim. Same skips as the client's `computeDeclarationScopes`.
    const functions = ir.metadata.localFunctions.filter(f => f.isModule && !f.isJsxFunction && !f.isMultiReturnJsxHelper)
    for (const f of functions) {
      if (!f.isExported && !isModuleLexicalFunction(f)) continue
      moduleScope.add(f)
      moduleNames.add(f.name)
    }

    // Component-body helpers: hoisted unless they reach component scope.
    const componentScope = componentScopeNames(ir.metadata)
    const candidates = new Map<string, { declaration: FunctionInfo; refs: ReadonlySet<string> }>()
    for (const f of functions) {
      if (moduleScope.has(f) || moduleNames.has(f.name)) continue
      // Its own name is a component binding like any other; what the
      // fixpoint asks is whether it reads one.
      componentScope.delete(f.name)
      // Wrap as an ARROW so the extractor's parameter shadowing applies
      // (it tracks arrow params only) — param references then don't count
      // as free, matching the client fixpoint's `refs.delete(p.name)`.
      const params = f.typedParams !== undefined
        ? f.typedParams
        : f.params.map(formatParamWithType).join(', ')
      candidates.set(f.name, { declaration: f, refs: extractFreeIdentifiersFromText(`(${params}) => ${f.body}`) })
    }

    const referencesAny = (refs: ReadonlySet<string>, names: ReadonlySet<string>): boolean => {
      for (const ref of refs) {
        if (names.has(ref)) return true
      }
      return false
    }
    let changed = true
    while (changed) {
      changed = false
      for (const [name, candidate] of candidates) {
        if (referencesAny(candidate.refs, componentScope)) {
          candidates.delete(name)
          componentScope.add(name)
          changed = true
        }
      }
    }
    for (const candidate of candidates.values()) moduleScope.add(candidate.declaration)

    this.moduleScopeCache.set(ir, moduleScope)
    return moduleScope
  }

  /**
   * Module-scope type, constant, and function declarations for the
   * emitted template, kept at MODULE scope in SOURCE ORDER — the emitted
   * module preserves the source module's shape, as the client bundle
   * already does (`emitModuleLevelDeclarations` in `ir-to-client-js`).
   * Root cure for the #2570 family: type declarations are re-emitted
   * verbatim at module scope, so any value they reference through
   * `typeof` (a type alias's `keyof typeof strokePaths`, a props
   * annotation's `keyof typeof modes`) must be declared there too.
   * Localising those values into each component body — the previous
   * shape — failed the query with TS2304, and an unresolved
   * `keyof typeof` degrades to `keyof any`, silently widening the type
   * to `string | number | symbol` and taking every downstream check
   * with it.
   *
   * EXPORTED module declarations are emitted here too (with their
   * `export` keyword), interleaved with the non-exported ones in source
   * order — not split off to `generateModuleExports`' section, which is
   * emitted after this one and so would put an exported const AFTER a
   * non-exported const that reads it (input-otp's `patternPresets`
   * reading `REGEXP_ONLY_DIGITS`): a module-load TDZ crash, not just
   * TS2448. The compiler skips value declarations in
   * `generateModuleExports` when `moduleConstantsIncludeExports` is set
   * on the sections.
   *
   * Emission is deliberately UNFILTERED by per-component reachability: an
   * unused module declaration in the emitted template is harmless and
   * matches the source module. In a multi-component file each component's
   * adapter output carries its own block (the analyzer collects the module
   * declarations lexically preceding the component, so blocks can be
   * unequal prefixes); the compiler merges them with top-level-STATEMENT
   * dedup, so shared declarations land exactly once in source order.
   *
   * `new WeakMap()` bindings stay client-only, and exported
   * `createContext()` bindings stay unemitted, exactly as before.
   */
  protected generateModuleScopeDeclarations(ir: ComponentIR): string {
    const { preserveTypes } = this.jsxConfig
    const moduleScope = this.moduleScopeDeclarations(ir)
    const entries: ModuleEntry[] = []

    for (const t of ir.metadata.typeDefinitions) {
      entries.push({ ...t.loc.start, text: t.definition })
    }

    for (const constant of ir.metadata.localConstants) {
      if (!moduleScope.has(constant)) continue
      const entry = moduleConstantEntry(constant, preserveTypes)
      if (entry) entries.push(entry)
    }

    for (const fn of ir.metadata.localFunctions) {
      if (moduleScope.has(fn)) entries.push(moduleFunctionEntry(fn, preserveTypes))
    }

    return mergeModuleWrites(entries, ir, preserveTypes)
  }

  // ===========================================================================
  // Raw Node Rendering
  // ===========================================================================

  protected renderNodeRaw(node: IRNode): string {
    if (node.type === 'expression') {
      if (node.expr === 'null' || node.expr === 'undefined') {
        return 'null'
      }
      return node.expr
    }
    return this.renderNode(node)
  }

  // ===========================================================================
  // Template Part Rendering
  // ===========================================================================

  /**
   * Render a structured `template` variant's parts as JS template-literal
   * source for this adapter's .tsx output, carrying the `preserveTypes`
   * index annotation on inlined `lookup` records (#2565 — see
   * `lookupPartToJsExpr`).
   */
  protected renderTemplatePartsAsJs(parts: readonly IRTemplatePart[]): string {
    return templatePartsToJsExpr(parts, { typed: this.jsxConfig.preserveTypes })
  }

  /**
   * The JS source for an `expression` attribute / component-prop value.
   *
   * A component-prop `template` is collapsed into an `expression` at IR
   * construction time (component props are runtime values, not HTML
   * attribute bodies), which drops it out of `renderTemplatePartsAsJs`'s
   * reach — the same inlined-record index, minus the type annotation
   * (#2565). The collapse keeps its `parts`, so re-render from those when
   * `expr` is still EXACTLY the neutral collapse. Any later rewrite of
   * `expr` (a presence peel, a prop-ref rewrite) fails the identity check
   * and wins, so this can only ever add the annotation, never undo a
   * downstream edit.
   *
   * The same identity rule brings back the author's own type syntax
   * (`value={store as never}`, #2573): `typed.tsx` is written only while
   * `expr` is still the text it was captured beside.
   */
  protected expressionValueToJs(value: Extract<AttrValue, { kind: 'expression' }>): string {
    if (this.jsxConfig.preserveTypes && value.typed && value.expr === value.typed.forExpr) {
      return value.typed.tsx
    }
    if (
      this.jsxConfig.preserveTypes &&
      value.parts &&
      value.expr === templatePartsToJsExpr(value.parts)
    ) {
      return this.renderTemplatePartsAsJs(value.parts)
    }
    return value.expr
  }

  // ===========================================================================
  // Hydration Markers
  // ===========================================================================

  renderScopeMarker(instanceIdExpr: string): string {
    return `${BF_SCOPE}={${instanceIdExpr}}`
  }

  renderSlotMarker(slotId: string): string {
    return `${BF_SLOT}="${slotId}"`
  }

  renderCondMarker(condId: string): string {
    return `${BF_COND}="${condId}"`
  }
}

type ModuleEntry = SourceLocation['start'] & { text: string }

function moduleConstantEntry(c: ConstantInfo, preserveTypes: boolean): ModuleEntry | undefined {
  const keyword = c.declarationKind ?? 'const'
  const exportKw = c.isExported ? 'export ' : ''
  const annotation = moduleConstantAnnotation(c, keyword, preserveTypes)
  if (!c.value) return { ...c.loc.start, text: `${exportKw}${keyword} ${c.name}${annotation}` }
  if (c.systemConstructKind === 'weakMap' || c.isExported && c.systemConstructKind === 'createContext') return
  const value = preserveTypes ? (c.typedValue ?? c.value) : c.value
  return { ...c.loc.start, text: `${exportKw}${keyword} ${c.name}${annotation} = ${value}` }
}

function moduleConstantAnnotation(c: ConstantInfo, keyword: string, preserveTypes: boolean): string {
  if (!preserveTypes) return ''
  // Uninitialized declarations and explicit let types keep their annotations.
  if (!c.value && (c.typeAnnotation ?? c.type)) return `: ${c.typeAnnotation ?? c.type?.raw}`
  return keyword === 'let' && c.typeAnnotation ? `: ${c.typeAnnotation}` : ''
}

function moduleFunctionEntry(f: FunctionInfo, preserveTypes: boolean): ModuleEntry {
  const params = preserveTypes && f.typedParams !== undefined
    ? f.typedParams
    : f.params.map(formatParamWithType).join(', ')
  const returnAnnotation = preserveTypes && f.typedReturnType ? `: ${f.typedReturnType}` : ''
  const body = preserveTypes ? (f.typedBody ?? f.body) : f.body
  const asyncKw = f.isAsync ? 'async ' : ''
  const exportKw = f.isExported ? 'export ' : ''
  return {
    ...f.loc.start,
    text: `${exportKw}${asyncKw}function ${f.name}(${params})${returnAnnotation} ${body}`,
  }
}

function comparePosition(a: SourceLocation['start'], b: SourceLocation['start']): number {
  return a.line - b.line || a.column - b.column
}

/** Merge captured source into the regular declarations without emitting a binding twice. */
function mergeModuleWrites(entries: ModuleEntry[], ir: ComponentIR, preserveTypes: boolean): string {
  for (const statement of ir.metadata.moduleWriteStatements ?? []) {
    const { start, end } = statement.loc
    const contains = (entry: ModuleEntry) => comparePosition(entry, start) >= 0 && comparePosition(entry, end) < 0
    if (statement.preferStructured && entries.some(entry => comparePosition(entry, start) === 0)) continue
    entries = entries.filter(entry => !contains(entry))
    const text = preserveTypes ? statement.tsx : statement.untypedTsx
    entries.push({ ...start, text: statement.moduleDeclaration ? text : `{
${text}
}` })
  }
  return entries.sort(comparePosition).map(entry => entry.text).join('\n')
}
