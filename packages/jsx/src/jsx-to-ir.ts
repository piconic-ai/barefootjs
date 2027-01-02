/**
 * BarefootJS Compiler - JSX to Pure IR Transformer
 *
 * Transforms TypeScript JSX AST to Pure IR (JSX-independent JSON structure).
 */

import ts from 'typescript'
import { CLIENT_DIRECTIVE_INTERIOR_RE } from './directives.ts'
import {
  mayAwaitLoad,
  type IRNode,
  type IRElement,
  type IRText,
  type IRExpression,
  type IRConditional,
  type IRLoop,
  type IRLoopChildComponent,
  type IRComponent,
  type IRFragment,
  type IRIfStatement,
  type IRProvider,
  type IRAttribute,
  type ExpressionAttr,
  type IREvent,
  type IRProp,
  type AttrValue,
  type IRTemplatePart,
  type LoopParamBinding,
  type LoopBindingPathSegment,
  type RestExcludeKey,
  type FlatMapCallback,
  type MapCallbackPreamble,
  type PreambleSegment,
  type PreambleRegionSource,
  type PreambleValueDeclaration,
  tsxSourceText, type TsxSourceText,
  type TypedExprSource,
  type SourceLocation,
  type TypeInfo,
  type OriginInfo,
  type IRMetadata,
  isReactiveOrigin,
  isChildrenPropParam,
  AttrValueOf,
} from './types.ts'
import { type AnalyzerContext, type MultiReturnJsxInfo, getSourceLocation, collectReactiveGetterNames, tsTypeToTypeInfo } from './analyzer-context.ts'
import { rewriteArrow, parseExpression, freeIdentifiers, isSupported, parseBlockBody, foldBlockToExpr, predicateTernaryToLogical, tsNodeToParsedExpr, sortComparatorFromArrow, stringifyParsedExpr, cssKebabCase, CALLBACK_METHODS, unboundCallbackParamRead, unboundCallbackParamReason, type ParsedExpr } from './expression-parser.ts'
import { fallbackChainParts, nullishChainParts } from './children-nullish.ts'
import type { IRLoopSort, FunctionInfo, ConstantInfo, ParamInfo, FreeReference, SpreadAttr, SpreadAliasOverrider, JsSourceText } from './types.ts'
import { resolveStaticConstBinding } from './augment-inherited-props.ts'
import { isFullyStaticLiteral } from './static-literal.ts'
import { componentScopeNames } from './adapters/computed-const.ts'
import { formatParamWithType } from './module-exports.ts'
import { createError, ErrorCodes, internalInvariant } from './errors.ts'
import { CLIENT_BUILTIN_SOURCE, isClientBuiltinName, type ClientBuiltinTag } from './builtins.ts'
import { containsReactiveExpression, collectReactiveBrandLeaves } from './reactivity-checker.ts'
import {
  rewriteBarePropRefs as rewriteBarePropRefsCore,
  rewriteBarePropRefsStructural as rewriteBarePropRefsStructuralCore,
  collectAstPropRefs,
  rewriteScopedValueRefs,
} from './prop-rewrite.ts'
import { returnNullGuards } from './analyzer.ts'
import { boundPropLocalNames, buildPropAliasMap, templatePropReadParams, templatePropReads, resolveAliasOrigin, resolveRestSpreadOriginCore, restBagOmittedKeys, livePropReadExpr } from './props-binding.ts'
import { localBindings } from './local-call-body.ts'
import { hasStableRenderValue } from './stable-render-binding.ts'
import { clientPropsAlias, generatedPrefixSpellingSet } from './generated-name-spellings.ts'
import { PROPS_PARAM, codeSafeStringLiteral } from './ir-to-client-js/utils.ts'
import { walkIR } from './ir-to-client-js/walker.ts'
import { reachesReactive } from './ir-to-client-js/loop-scope-reads.ts'
import { authoredArray, guardInClientJs, losesOptionalLink, withEmptyFallback } from './optional-loop-source.ts'
import { lowerRawTextHosts, refuseChildrenInRawText } from './raw-text-host.ts'
import { resolveFreeRefs, rebindHelperParamRefs, isNameBound as isNameBoundInEnv, type BindingEnvironment } from './free-refs.ts'
import { computeFileScope } from './ir-to-client-js/component-scope.ts'
import { createTemplateAwareStringProtector } from './ir-to-client-js/html-template.ts'
import { extractFreeIdentifiersFromText } from './ir-to-client-js/csr-substitute.ts'
import { datePlugin, DATE_METHODS } from './date-lowering.ts'
import { toLocaleDatePlugin, foldedArgToClientJs } from './to-locale-date-lowering.ts'
import { prepareLoweringMatchers, type LoweringMatcher } from './lowering-registry.ts'
import { unclaimedLocaleCallReason } from './adapters/callback-method.ts'
import { extractFreeIdentifiersFromNode, initializerShapeContainsJsx, extractMultiReturnJsxBranches, rootIdentifierOf, type MultiReturnJsxBranches } from './analyzer.ts'
import { isJsxMarkupName } from './free-identifiers.ts'
import { hasLexicalBinding } from './applied-arrow.ts'
import { iterateJsTokens } from './scanner/js-scanner.ts'
import { reconstructAsSegments, reconstructWithoutTypes } from './strip-types.ts'
import { templatePartsToJsExpr, typedLookupKeys } from './template-parts.ts'
import { toHTMLAttrName, toSpreadAttrName, spreadKeysRenamedTo, spreadKeysInOtherCase, spreadKeysAliasingAttr, foldAttrName, jsxAttrKey, isBooleanAttr, decodeEntities, BF_KEY, keyAttrName, isValidRegionId } from '@barefootjs/shared'
import { BindingScope, propsObjectIdentifier } from './scope/binding-scope.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import { readsCallerValue } from './caller-value-reach.ts'
import { identifierPattern, identifierCallPattern } from './identifier-pattern.ts'
import { contextCallbackKeys, providerObjectMembers } from './augment-inherited-props.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import { seedActionAccessorReads } from './action-accessor.ts'
import { isTransparentWrapper } from './assignment-target.ts'
import { memberAccess, memberKey, writesMember } from './module-reference-kind.ts'
import { isNonReferenceIdentifierPosition } from './value-references.ts'

// =============================================================================
// Transform Context
// =============================================================================

/** Pre-compiled regex patterns for reactivity detection */
interface ReactivityPatterns {
  signals: { getter: string; pattern: RegExp }[]
  memos: { name: string; pattern: RegExp }[]
  /** For regex `props.<key>` detection only — for exact-name binding checks read `TransformContext.boundPropNames` instead (#2835). */
  props: { name: string; pattern: RegExp }[]
  constants: { name: string; value: string | undefined; pattern: RegExp }[]
}

/** @internal exported for the per-decision loop tests (`map-call-decisions.test.ts`). */
export interface TransformContext {
  analyzer: AnalyzerContext
  sourceFile: ts.SourceFile
  filePath: string
  slotIdCounter: number
  isRoot: boolean
  insideComponentChildren: boolean
  patterns: ReactivityPatterns
  /**
   * Local names actually bound by the props parameter (#2835) — unlike
   * `patterns.props`, which for a whole `(props: Props)` parameter holds
   * every TYPE-MEMBER name (needed so its regex `pattern` still matches
   * `props.<key>` accesses), this is empty in that shape since none of
   * those names are local bindings a shadow check could ever see.
   */
  boundPropNames: ReadonlySet<string>
  /** Shortcut for analyzer.getJS(node) */
  getJS(node: ts.Node): string
  /** getJS + rewrite destructured prop refs for client JS templates (#807) */
  getTemplateJS(node: ts.Node): string
  /** Cached set of reactive getter names (signal getters + memo names) for O(1) lookup */
  _reactiveGetterNames?: Set<string>
  /** Cached set of module-scope @client signal/memo names. */
  _moduleClientSignalNames?: Set<string>
  /**
   * Cached `localConstants` index (name → value text), shared by every
   * `resolveAliasOrigin` walk in this file — `forwardsCallerRestProps`'s
   * rest/props-spread alias walk and `isArrayExprDirectPropRef`'s
   * direct-prop-array alias walk (#2724).
   */
  _constantValuesByName?: ReadonlyMap<string, string | undefined>
  /**
   * Cached `localConstants` index (name → full `ConstantInfo`), for
   * lookups that need more than the value text — e.g.
   * `isArrayExprDirectPropRef` reading a constant's structured `.parsed`
   * to recognize `const arr = props.items` (#2724).
   */
  _constantsByName?: ReadonlyMap<string, ConstantInfo>
  /** Cached set of destructured prop names for AST-based rewriting */
  _destructuredPropNames?: Set<string> | null
  /**
   * Cached local-name → caller-facing-key (`sourceName ?? name`) map for
   * `_destructuredPropNames`, entries only for names that actually rename
   * (`{ n: count }` → `count` → `n`). Built alongside `_destructuredPropNames`
   * so both stay in lockstep with the same shadow-filtered eligible set —
   * consumed by `rewriteBarePropRefsCore` to emit `_p.<caller>` instead of
   * `_p.<local>` (#2524 CSR half: `_p` is always caller-keyed).
   */
  _destructuredPropAliases?: Map<string, string> | null
  /**
   * Cached local-name → `ParamInfo` map for the same eligible set, so
   * `rewriteBarePropRefs` can apply a prop's destructure DEFAULT. Without
   * it the CSR-only `template:` literal emitted a bare `_p.label` for
   * `data-label={label}` with `label = 'none'`: correct once the caller
   * sends a value, but the attribute was omitted entirely on the first
   * render, where `_p.label` is `undefined`. Covers PARAMETER destructuring
   * and an UNRENAMED BODY destructure default alike (`function Foo(props) {
   * const { label = 'none' } = props }`) — both populate `defaultValue`
   * directly on `propsParams` (the parameter form in `extractProps`, the
   * body form via `collectConstant`'s overlay, #2943), so this map is a
   * plain re-keying of `eligible`, no second default-resolution needed.
   */
  _destructuredPropInfoByName?: ReadonlyMap<string, ParamInfo> | null
  /** The template's read of each prop that has one (`templatePropReads`, #3980). */
  _templatePropReads?: ReadonlyMap<string, string>
  /**
   * The active `.map()`/callback binding stack (#2482 Stage 1a) — replaces
   * the former mutable per-name `Set<string>` mutated in lockstep with
   * `transformMapCall` entry/exit. `enterLoopRow`/`enterCallback` return a
   * NEW `BindingScope`; restoring the saved parent reference on exit is
   * the whole mechanism (no `.delete()` bookkeeping to get wrong).
   */
  scope: BindingScope
  /**
   * Count of enclosing `.map()` loops (0 = outermost), incremented/
   * decremented in lockstep with entering/leaving `transformMapCall`.
   * Unlike `scope` (a binding stack that can gain several bound names for
   * ONE loop level via destructuring), this is a plain per-level
   * counter — the single source of truth `IRLoop.depth` is stamped
   * from, so every adapter's `data-key`/`data-key-N` suffix derives
   * from one IR-computed value instead of each adapter re-deriving
   * nesting depth its own way (#2168 nested-loop-outer-binding).
   */
  loopDepth: number
  /** Counter for async boundary IDs (a0, a1, ...) */
  asyncIdCounter: number
  /**
   * The file's `<Region>` ids: the structural index counter and the ids used so
   * far. Shared by every component the file compiles (`jsxToIR`'s `regions`), so
   * derived ids do not restart per component and a duplicate across exports is
   * BF028.
   */
  regions: RegionIdState
  /** Counter for loop marker IDs (l0, l1, ...) — separate from slot IDs so element bf="sN" numbering stays stable across versions (#1087). */
  loopMarkerCounter: number
  /**
   * Counter for JSX spread bag slot IDs (`Spread_0`, `Spread_1`, ...).
   * Separate namespace from element slot IDs (`s0`, `s1`, ...) so
   * adapters that need to plumb the spread bag through a structured
   * data path (Go template's `.Spread_N`) don't collide with element
   * scope IDs (#1407). Component-scoped, allocated only when the
   * spread falls through to the bag-emitting branch.
   */
  spreadIdCounter: number
  /**
   * Memoized free-refs binding environment. Built lazily by
   * `makeBindingEnv` and reused across every `resolveFreeRefs` call as
   * long as `scope`'s bound VALUE names are unchanged. Invalidated by
   * serializing `scope.valueBoundNames()` into `_bindingEnvLoopKey` and
   * comparing on read.
   */
  _bindingEnv?: BindingEnvironment
  _bindingEnvLoopKey?: string
  /**
   * Lazily computed map of `Pkg.Comp` → `Comp` resolutions for
   * member-expression JSX tags (#1319). A `const Pkg = { Comp }` (or
   * `{ Comp: ComponentName }`) in module scope lets the CSR template
   * emit `renderChild('Comp', ...)` instead of the literal
   * `renderChild('Pkg.Comp', ...)` which fails the registry lookup.
   */
  _componentNamespaces?: Map<string, Map<string, string>>
  /**
   * Per-branch overlay of `const X = expr` declared inside an early-
   * return `if`-block, populated by `buildIfStatementChain` before
   * transforming the consequent JSX (#1409). When a JSX expression
   * references one of these names, `transformExpression` inlines the
   * initializer at the use site — the same way module-scope JSX
   * constants are inlined via `analyzer.jsxConstants` (#547) — instead
   * of leaving the identifier to leak into the emitted client JS at
   * outer init scope where the binding doesn't exist. Saved/restored
   * around each `transformNode(condReturn.jsxReturn, ctx)` call so
   * sibling branches do not see each other's locals.
   */
  _branchScopeVars?: Map<string, ts.Expression>
  /**
   * Subset of `_branchScopeVars` names whose initializer carries JSX
   * (so text substitution into raw-captured callback bodies is unsafe
   * — TS JSX in JS syntax is invalid). `processAttributes` consults
   * this set when extracting ref / event-handler bodies and emits
   * BF047 if any of these names appears as a free identifier in the
   * callback body. See #1414 cell 5.
   */
  _jsxBranchLocalNames?: Set<string>
  /**
   * Set of destructured prop names each branch-local transitively
   * references in its initializer (directly or via inner-branch-local
   * substitution). Populated alongside `_branchScopeVars`; consumed
   * by `rewriteBarePropRefs` so prop refs introduced via text-level
   * branch-local substitution still get bridged to `_p.X` in CSR
   * template scope even though the use-site AST doesn't carry them.
   * See #1425.
   */
  _branchScopePropDeps?: Map<string, Set<string>>
  /**
   * Lazily computed map of local JSX tag name → compile-away built-in
   * (`Async` / `Region`), derived from `@barefootjs/client` imports (#1915).
   * Recognition is import-scoped (not a bare tag-name match) so a user's own
   * `<Async>` / `<Region>` component doesn't collide with the built-in, and an
   * aliased `import { Async as Boundary }` maps `<Boundary>` to the built-in.
   */
  _clientBuiltinTags?: Map<string, ClientBuiltinTag>
  /** Lazily computed local name → export name of every `@barefootjs/client` value import. */
  _clientValueImports?: ReadonlyMap<string, string>
  /**
   * BF063 candidates keyed by element position (`line:column`), recorded
   * while transforming and reported by `reportRefAttrsAbsentAtSsr` once the
   * IR shows which elements SSR renders.
   */
  _refAttrAbsences?: Map<string, RefAttrAbsence>
  /**
   * Cached `datePlugin` matcher (#2292), bound once to this component's
   * metadata. `undefined` = not yet computed; `null` = computed and
   * inactive (this component's props never reach a `Date`, `datePlugin`'s
   * own `prepare` gate). See `getDateLoweringMatcher`.
   */
  _dateLoweringMatcher?: LoweringMatcher | null
  /**
   * Cached `toLocaleDatePlugin` matcher (#2324 slice 2), same lifecycle as
   * `_dateLoweringMatcher`. See `getToLocaleDateLoweringMatcher`.
   */
  _toLocaleDateLoweringMatcher?: LoweringMatcher | null
}

/**
 * Detect a leading `/* @client *​/` directive on the given expression
 * node. Scans only the leading trivia (the slice between `pos` and
 * `getStart`, which excludes the expression's own text) and requires
 * the comment interior to match the directive shape exactly, so:
 *
 *   - `@client` as a substring inside a string literal in the
 *     expression itself doesn't false-positive
 *   - a trailing `/* @client *​/` after the expression doesn't trigger
 *   - an unrelated block comment like `/* @client-flag *​/` doesn't
 *     trigger
 *
 * Used at three sites for consistency across positions:
 *
 *   - JSX child: `<div>{/* @client *​/ x}</div>`
 *   - Element attribute initializer: `<div data-x={/* @client *​/ x}>`
 *   - Component prop initializer: `<MyComp prop={/* @client *​/ x}>`
 *
 * Note: `ts.getLeadingCommentRanges` doesn't return comments inside
 * a JsxExpression's curly braces (TypeScript handles JSX trivia
 * specially), so we read the trivia text directly and parse block
 * comments out of it.
 */
const BLOCK_COMMENT_RE = /\/\*([\s\S]*?)\*\//g
function hasLeadingClientDirective(expr: ts.Expression, sourceFile: ts.SourceFile): boolean {
  const trivia = sourceFile.text.slice(expr.pos, expr.getStart(sourceFile))
  BLOCK_COMMENT_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = BLOCK_COMMENT_RE.exec(trivia)) !== null) {
    if (CLIENT_DIRECTIVE_INTERIOR_RE.test(m[1])) return true
  }
  return false
}

/** Whether `node`'s subtree renders any child component (a `component` IR node). */
function irSubtreeRendersComponent(node: IRNode): boolean {
  let found = false
  walkIR(node, null, {
    component: () => { found = true },
  })
  return found
}

/**
 * #3063: refuse a fragment-wrapped branch of a multi-return client
 * component loudly instead of silently shipping a branch whose events
 * never bind after hydrating existing SSR markup (see
 * `ErrorCodes.FRAGMENT_WRAPPED_CONDITIONAL_RETURN_BRANCH`'s docstring for
 * the mechanism). Called once per branch from `buildIfStatementChain`,
 * right after that branch transforms — `rawNode` is the branch's own raw
 * JSX return expression (needed for the `/* @client *\/` escape check;
 * `transformNode`'s output doesn't retain a pointer back to it), `node` is
 * what that transform produced.
 *
 * Fires when the component hydrates this branch: either it is a
 * `'use client'` component, or the fragment branch itself renders a child
 * component. In the second case a non-client parent still gets
 * `needsInit` and an `initChild` for that child, which runs only if the
 * branch's scope is claimed, so the child's own events never bind either.
 * A non-client component whose fragment branch renders no component has
 * nothing to initialize there and compiles as before. The check is
 * branch-local on purpose: a child component in a DIFFERENT branch doesn't
 * make this branch's missing claim observable.
 */
function checkFragmentWrappedConditionalReturnBranch(
  node: IRNode | null,
  rawNode: ts.Expression | null | undefined,
  ctx: TransformContext
): void {
  if (!node || node.type !== 'fragment' || !(node as IRFragment).needsScopeComment) return
  if (!ctx.analyzer.hasUseClientDirective && !irSubtreeRendersComponent(node)) return
  if (!rawNode || hasLeadingClientDirective(rawNode, ctx.sourceFile)) return
  ctx.analyzer.errors.push(
    createError(ErrorCodes.FRAGMENT_WRAPPED_CONDITIONAL_RETURN_BRANCH, node.loc, {
      suggestion: {
        message: 'Add /* @client */ immediately before this branch\'s JSX to compile it anyway.',
      },
    })
  )
}

/**
 * The set of known reactive getter names (signal accessors + memo names) for the
 * component, built once and cached on `ctx`. These reads are idempotent within a
 * render, so consumers can treat `getter()` as a pure value (e.g. the block-fold
 * purity oracle in {@link extractFilterPredicate}).
 */
function getReactiveGetterNames(ctx: TransformContext): Set<string> {
  if (!ctx._reactiveGetterNames) {
    ctx._reactiveGetterNames = collectReactiveGetterNames(ctx.analyzer.signals, ctx.analyzer.memos)
  }
  return ctx._reactiveGetterNames
}

/**
 * Walk an expression AST to check if it calls any known signal getter or memo.
 * Uses a pre-built Set for O(1) lookup per call expression.
 */
function exprCallsReactiveGetters(expr: ts.Expression, ctx: TransformContext): boolean {
  const names = getReactiveGetterNames(ctx)

  let found = false
  function visit(n: ts.Node) {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      if (names.has(n.expression.text)) { found = true; return }
    }
    ts.forEachChild(n, visit)
  }
  visit(expr)
  return found
}

/**
 * Walk an expression to check if it calls a module-scope `@client` signal
 * getter or memo. Only call-expression identifiers are matched (not bare
 * identifier references) — this avoids false-positives when a local
 * variable shadows a module-signal name. Setters are excluded because
 * they only appear inside event-handler callbacks which are already
 * client-only by construction.
 */
function exprReferencesModuleClientSignal(expr: ts.Expression, ctx: TransformContext): boolean {
  if (!ctx._moduleClientSignalNames) {
    ctx._moduleClientSignalNames = new Set<string>()
    for (const s of ctx.analyzer.signals) {
      if (s.isModule) ctx._moduleClientSignalNames.add(s.getter)
    }
    for (const m of ctx.analyzer.memos) {
      if (m.isModule) ctx._moduleClientSignalNames.add(m.name)
    }
    for (const name of ctx.analyzer.importedClientSignalNames) {
      ctx._moduleClientSignalNames.add(name)
    }
  }
  if (ctx._moduleClientSignalNames.size === 0) return false
  const names = ctx._moduleClientSignalNames
  let found = false
  function visit(n: ts.Node) {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text)) {
      found = true
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(expr)
  return found
}

/**
 * Walk an expression AST to check if it contains any CallExpression.
 * Catches all call patterns: identifier(), obj.method(), fn?.(), IIFEs, etc.
 * Recorded on the IR as `hasFunctionCalls`.
 */
function exprHasFunctionCalls(expr: ts.Expression): boolean {
  let found = false
  function visit(n: ts.Node) {
    if (found) return
    if (ts.isCallExpression(n)) { found = true; return }
    ts.forEachChild(n, visit)
  }
  visit(expr)
  return found
}

/**
 * Bind (and cache on `ctx`) `datePlugin`'s matcher (#2292) for this
 * component. Reuses the SAME `LoweringPlugin` the SSR adapters bind via
 * `prepareLoweringMatchers` — not a re-implementation of its receiver-type
 * resolution — so a call lowers on the client iff `datePlugin` would lower
 * it on the SSR path (parity is mandatory per #2292).
 *
 * `datePlugin.prepare` only reads `propsType` / `propsObjectName` /
 * `propsParams` / `typeDefinitions` off its `IRMetadata` parameter (see
 * `rich-type-evidence.ts`'s `EvidenceMetadata` — the `Pick` of exactly
 * those four fields). `ctx.analyzer` carries live, fully-populated values
 * for all four by the time any expression is transformed (analysis runs
 * to completion before `jsxToIR`'s AST walk begins), so a slice of just
 * those fields is sufficient — the cast bridges that narrower shape to
 * the wider `IRMetadata` parameter type every lowering plugin declares.
 */
function getDateLoweringMatcher(ctx: TransformContext): LoweringMatcher | null {
  if (ctx._dateLoweringMatcher === undefined) {
    const a = ctx.analyzer
    const metadataSlice: Pick<IRMetadata, 'propsType' | 'propsObjectName' | 'propsParams' | 'typeDefinitions'> = {
      propsType: a.propsType,
      propsObjectName: a.propsObjectName,
      propsParams: a.propsParams,
      typeDefinitions: a.typeDefinitions,
    }
    ctx._dateLoweringMatcher = datePlugin.prepare(metadataSlice as unknown as IRMetadata)
  }
  return ctx._dateLoweringMatcher
}

/** `getDateLoweringMatcher`'s twin for `toLocaleDatePlugin` (#2324 slice 2) — same metadata slice, same cache lifecycle. */
function getToLocaleDateLoweringMatcher(ctx: TransformContext): LoweringMatcher | null {
  if (ctx._toLocaleDateLoweringMatcher === undefined) {
    const a = ctx.analyzer
    const metadataSlice: Pick<IRMetadata, 'propsType' | 'propsObjectName' | 'propsParams' | 'typeDefinitions'> = {
      propsType: a.propsType,
      propsObjectName: a.propsObjectName,
      propsParams: a.propsParams,
      typeDefinitions: a.typeDefinitions,
    }
    ctx._toLocaleDateLoweringMatcher = toLocaleDatePlugin.prepare(metadataSlice as unknown as IRMetadata)
  }
  return ctx._toLocaleDateLoweringMatcher
}

/**
 * Client-side counterpart to `datePlugin` (#2274 was SSR-only; #2292
 * closes the gap). The client emitter (`ir-to-client-js/`) emits raw,
 * prop-rewritten source strings and never consults the lowering registry
 * (its module doc) — so left alone, a Date-typed prop's catalogued
 * accessor call leaks through as `_p.createdAt.toISOString()`, which
 * throws at hydration: props are JSON round-tripped with no type-aware
 * revival (`hydrate.ts`'s `parseProps`), so the prop arrives as its ISO
 * string, not a `Date` instance.
 *
 * Walks `expr`'s AST for zero-arg calls to a `DATE_METHODS` name (a cheap
 * syntactic pre-filter) and confirms each candidate against the SAME
 * `datePlugin` matcher the SSR adapters use, via `tsNodeToParsedExpr` —
 * the identical receiver-type resolution, not a re-implementation, so a
 * call lowers here iff it would lower on the SSR path. A match splices
 * `date(<receiver>, "<op>")` in place of the raw call; `imports.ts`'s
 * `detectUsedImports` regex-scans the emitted `date(` call against
 * `RUNTIME_IMPORT_CANDIDATES` to auto-import the runtime helper.
 *
 * The splice is a plain (non-global) text `.replace` per candidate, run
 * in AST (left-to-right, source) order — not a JS-parsing regex, since
 * every candidate span comes from walking `expr`'s real AST first. This
 * is safe specifically because any call the matcher accepts has, by
 * construction, no TS-only syntax anywhere in its own span: the matcher
 * only resolves evidence through a bare identifier or a non-computed
 * member chain (`resolveReceiverType`'s two supported `ParsedExpr`
 * shapes), and the call itself takes zero arguments. So `ctx.getJS` of
 * that one sub-node — which strips only type syntax — is guaranteed
 * byte-identical to its raw source slice, and thus guaranteed to appear
 * verbatim as a contiguous substring of `text` regardless of unrelated
 * type-stripping elsewhere in the enclosing expression. String spans in
 * `text` are protected first (`createTemplateAwareStringProtector` — both
 * quoted strings AND template-literal *static* segments, leaving `${…}`
 * interpolations exposed) so a coincidentally-identical string constant —
 * e.g. a backtick `` `createdAt.toISOString()` `` sitting before the real
 * call — can never be mistaken for a call site by the non-global
 * `.replace`.
 */
function lowerDateCalls(text: string, expr: ts.Node, ctx: TransformContext): string {
  const matcher = getDateLoweringMatcher(ctx)
  if (!matcher) return text

  const candidates: ts.CallExpression[] = []
  function visit(n: ts.Node) {
    if (
      ts.isCallExpression(n) &&
      n.arguments.length === 0 &&
      ts.isPropertyAccessExpression(n.expression) &&
      !n.expression.questionDotToken &&
      DATE_METHODS.has(n.expression.name.text)
    ) {
      candidates.push(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(expr)
  if (candidates.length === 0) return text

  const { protect, restore } = createTemplateAwareStringProtector()
  let result = protect(text)
  for (const call of candidates) {
    const propAccess = call.expression as ts.PropertyAccessExpression
    const node = matcher(tsNodeToParsedExpr(propAccess), [])
    if (!node || node.kind !== 'helper-call' || node.helper !== 'date') continue
    const op = propAccess.name.text
    const receiverText = ctx.getJS(propAccess.expression)
    const matchText = ctx.getJS(call)
    // Replacer-function form: a `$` sequence in `receiverText` (a prop named
    // `$1`, say) would otherwise be reinterpreted as a `String.replace`
    // pattern token and corrupt the output (repo precedent, #2285).
    result = result.replace(matchText, () => `date(${receiverText}, "${op}")`)
  }
  return restore(result)
}

/**
 * `lowerDateCalls`' twin for the literal-locale `toLocaleDateString` sugar
 * (#2324 slice 2). A call the SAME `toLocaleDatePlugin` matcher claims (so
 * client and SSR lower under identical evidence, mandatory per #2292)
 * rewrites to `formatDate(recv, "<pattern>", "<tz>")` — the pattern and tz
 * literals come off the matched helper-call node, so the client renders the
 * exact build-time-frozen pattern the templates render, and the ISO-string
 * prop value the client actually holds post-hydration (no type-aware JSON
 * revival) flows through `formatDate`'s string-receiver normalization
 * instead of throwing on a raw `.toLocaleDateString()` string call.
 */
function lowerToLocaleDateCalls(text: string, expr: ts.Node, ctx: TransformContext): string {
  const matcher = getToLocaleDateLoweringMatcher(ctx)
  if (!matcher) return text

  const candidates: ts.CallExpression[] = []
  function visit(n: ts.Node) {
    if (
      ts.isCallExpression(n) &&
      n.arguments.length === 2 &&
      ts.isPropertyAccessExpression(n.expression) &&
      !n.expression.questionDotToken &&
      n.expression.name.text === 'toLocaleDateString'
    ) {
      candidates.push(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(expr)
  if (candidates.length === 0) return text

  const { protect, restore, replaceProtectedCall } = createTemplateAwareStringProtector()
  let result = protect(text)
  for (const call of candidates) {
    const propAccess = call.expression as ts.PropertyAccessExpression
    const node = matcher(
      tsNodeToParsedExpr(propAccess),
      call.arguments.map((a) => tsNodeToParsedExpr(a)),
    )
    if (!node || node.kind !== 'helper-call' || node.helper !== 'format_date') continue
    const [, patternArg, tzArg, namesArg] = node.args
    if (!patternArg || tzArg?.kind !== 'literal') continue
    const localeText = ctx.getJS(call.arguments[0])
    const patternJs = foldedArgToClientJs(patternArg, localeText)
    if (patternJs === null) continue
    // The names table (#2334) — omitted from the client call when empty
    // (the client function defaults to []).
    let namesJs: string | null = null
    if (namesArg && !(namesArg.kind === 'array-literal' && namesArg.elements.length === 0)) {
      namesJs = foldedArgToClientJs(namesArg, localeText)
      if (namesJs === null) continue
    }
    const receiverText = ctx.getJS(propAccess.expression)
    const matchText = ctx.getJS(call)
    // Unlike `lowerDateCalls`' zero-arg needle, this call text CONTAINS
    // string literals, which the protected haystack holds as placeholders —
    // so the replacement must go through the protector's stash-verified
    // matcher rather than a plain `.replace`.
    result = replaceProtectedCall(
      result,
      matchText,
      () =>
        `formatDate(${receiverText}, ${patternJs}, ${codeSafeStringLiteral(String(tzArg.value))}${namesJs !== null ? `, ${namesJs}` : ''})`,
    )
  }
  return restore(result)
}

/**
 * Rewrite bare destructured prop references in expression text.
 * Thin wrapper that caches prop names on ctx and delegates to the shared core.
 * Returns undefined if no rewriting is needed (SolidJS-style or no props).
 */
function rewriteBarePropRefs(text: string, expr: ts.Node, ctx: TransformContext): string | undefined {
  return rewriteBarePropRefsVia(text, expr, ctx, rewriteBarePropRefsCore) ?? undefined
}

/**
 * `rewriteBarePropRefs` with no regex fallback (#3845): `null` when `text`
 * does not parse as an expression, for a caller that refuses the shape
 * rather than emit a scope-blind splice.
 */
function rewriteBarePropRefsStructural(text: string, expr: ts.Node, ctx: TransformContext): string | undefined | null {
  return rewriteBarePropRefsVia(text, expr, ctx, rewriteBarePropRefsStructuralCore)
}

function rewriteBarePropRefsVia(
  text: string,
  expr: ts.Node,
  ctx: TransformContext,
  core: typeof rewriteBarePropRefsStructuralCore,
): string | undefined | null {
  // #2292: lower a Date-typed prop's catalogued accessor call BEFORE the
  // bare-prop-name rewrite below, so the receiver identifier still picks
  // up the usual `_p.` prefix (destructured mode) or falls through to the
  // CSR template emitter's separate `props.` → `_p.` rewrite
  // (`html-template.ts`'s `transformExpr`, props-object mode). Runs
  // unconditionally — ahead of the `propNames` gate — because Date
  // evidence comes from `ctx.analyzer.propsType`, independent of whether
  // this component destructures its props.
  const dateLowered = lowerToLocaleDateCalls(lowerDateCalls(text, expr, ctx), expr, ctx)
  let propNames = getDestructuredPropNames(ctx)
  if (!propNames) return dateLowered === text ? undefined : dateLowered
  // #2222: a name bound as an enclosing loop callback's item/index param
  // (or, during the return-expression transform window, a preamble-
  // declared local — #2482 Stage 1a Commit 2 re-enters `ctx.scope` with
  // the preamble for that window) refers to the loop binding, not the
  // prop, at THIS transform position — maintained by `transformMapCall`
  // as it enters/leaves each callback, so this guard is scope-accurate
  // rather than the coarse whole-component exclusion the SSR adapters use
  // (#2221). This is a SHADOW-GUARD query — every `ScopeBindingSource`
  // qualifies, so it reads all-sources `boundNames()`, not
  // `valueBoundNames()` (see that method's doc comment on
  // `BindingScope` for the two-consumer-classes split). Filter into a
  // fresh set — `getDestructuredPropNames` caches its set on ctx and must
  // not be mutated.
  const shadowingNames = ctx.scope.boundNames()
  if (shadowingNames.size > 0) {
    const filtered = new Set([...propNames].filter(n => !shadowingNames.has(n)))
    if (filtered.size === 0) return dateLowered === text ? undefined : dateLowered
    propNames = filtered
  }
  // #1425: union any prop refs that `expr` reaches via branch-local
  // text substitution. The AST walk in `rewriteBarePropRefsCore`
  // sees only `expr`'s original AST, so a prop ref introduced via
  // `ctx.getJS` substituting an earlier `if`-block local would slip
  // through and land bare in the emitted template (which lives in
  // module scope where only `_p` exists). The substitution machinery
  // pre-computes each branch local's transitive prop-ref set into
  // `_branchScopePropDeps` at branch entry; here we just walk `expr`
  // for references to those locals and union the matching dep sets.
  const extraPropRefs = collectBranchLocalPropRefsViaSubstitution(expr, ctx)
  const propAliases = getDestructuredPropAliases(ctx)
  const propInfoByName = getDestructuredPropInfoByName(ctx)
  // No `usage`/`usedAsCondition`: the `?? []` / `?? {}` fallbacks need
  // Phase-2 `PropUsage` data this Phase-1 rewrite doesn't have. Only the
  // explicit destructure default applies here — see
  // `_destructuredPropInfoByName`.
  // A prop the template binds reads its parameter (`templatePropReads`), so
  // a direct read sees the value an inlined const and a memo read do (#3980).
  const templateReads = getTemplatePropReads(ctx)
  const propsName = clientPropsAlias(generatedPrefixSpellingSet(ctx.sourceFile)) ?? PROPS_PARAM
  const replacementFor = propInfoByName
    ? (localName: string, callerKey: string): string => {
        const info = propInfoByName.get(localName)
        if (!info) return `${propsName}.${callerKey}`
        return templateReads.get(localName) ?? livePropReadExpr(info, undefined, false, undefined, propsName)
      }
    : undefined
  return core(dateLowered, expr, propNames, extraPropRefs, propAliases ?? undefined, replacementFor)
}

/**
 * #1425: For each branch-local identifier referenced inside `node`,
 * union the transitive prop-ref set recorded for it at branch entry.
 * Returns `undefined` if no branch-scope substitution machinery is
 * active or no contributing identifiers are found, so the call site
 * stays a no-op outside the affected path.
 */
function collectBranchLocalPropRefsViaSubstitution(
  node: ts.Node,
  ctx: TransformContext,
): Set<string> | undefined {
  const propDepsMap = ctx._branchScopePropDeps
  const branchVars = ctx._branchScopeVars
  if (!propDepsMap || !branchVars || propDepsMap.size === 0) return undefined
  let acc: Set<string> | undefined
  function visit(n: ts.Node, parent?: ts.Node) {
    if (ts.isIdentifier(n) && propDepsMap!.has(n.text)) {
      // Same skip rules as `collectAstPropRefs` — only value positions
      // count, not object keys / property-access names. A shorthand
      // property (`{ page }`) IS a value reference (#2828) — its name
      // is simultaneously the key and the value — so it participates
      // here too, same as `collectAstPropRefs`.
      const isObjectKey = parent && ts.isPropertyAssignment(parent) && parent.name === n
      const isAccessName = parent && ts.isPropertyAccessExpression(parent) && parent.name === n
      if (!isObjectKey && !isAccessName) {
        const deps = propDepsMap!.get(n.text)
        if (deps && deps.size > 0) {
          if (!acc) acc = new Set()
          for (const d of deps) acc.add(d)
        }
      }
    }
    ts.forEachChild(n, child => visit(child, n))
  }
  visit(node)
  return acc
}

/**
 * Compute (and memoize on `ctx`) the set of destructured prop names
 * eligible for `props.X → _p.X` rewriting on template-emit paths.
 *
 * - Uses `propsParams` names regardless of whether `propsObjectName`
 *   is set — a component may declare its arg as `(props)` AND
 *   destructure inside the body (`const { org } = props`); bare
 *   `org` references inside JSX still need rewriting to `_p.org`
 *   for the generated client template's standalone scope.
 * - SolidJS-style `(props: Type)` with no destructured local of the
 *   same name is unaffected: `rewriteBarePropRefsCore` skips
 *   identifiers on the right side of property access, so
 *   `props.org` stays intact even when `org` is in propNames.
 * - Shadow guard: a SolidJS-style component may declare a signal /
 *   memo / local const with the SAME name as a prop (e.g.
 *   `(props: { label?: string })` + `const [label, setLabel] =
 *   createSignal(props.label ?? '...')`). Those bare refs target the
 *   local binding, not the prop — exclude them from the rewrite set
 *   so the signal getter isn't turned into `_p.label`. Destructured-
 *   from-props locals (`const { org } = props`) are kept in the
 *   rewrite set since the JSX bare-name reference must still reach
 *   `_p.org` in the template's standalone scope.
 *
 * Returns `null` (cached) when no destructured props are in scope —
 * the wrapper can short-circuit before touching the regex.
 */
function getDestructuredPropNames(ctx: TransformContext): Set<string> | null {
  if (ctx._destructuredPropNames === undefined) {
    const eligible = templatePropReadParams(ctx.analyzer)
    const names = eligible.map(p => p.name)
    ctx._destructuredPropNames = names.length > 0 ? new Set(names) : null
    ctx._destructuredPropAliases = buildPropAliasMap(eligible) ?? null
    // #2943: `eligible`'s `ParamInfo`s already carry a body-destructured
    // default when the alias is unrenamed — the analyzer overlays it onto
    // `propsParams` directly at the binding's own declaration
    // (`collectConstant`, `analyzer.ts`), so no separate overlay is needed
    // here (there used to be one; see git history at #2934/#2943 for why).
    const infoByName = new Map<string, ParamInfo>()
    for (const p of eligible) infoByName.set(p.name, p)
    ctx._destructuredPropInfoByName = infoByName.size > 0 ? infoByName : null
  }
  return ctx._destructuredPropNames ?? null
}

/**
 * Companion to `getDestructuredPropNames`: local-name → `ParamInfo` for the
 * same shadow-filtered eligible set. Both caches are written in one pass.
 */
function getTemplatePropReads(ctx: TransformContext): ReadonlyMap<string, string> {
  ctx._templatePropReads ??= templatePropReads(ctx.analyzer, generatedPrefixSpellingSet(ctx.sourceFile))
  return ctx._templatePropReads
}

function getDestructuredPropInfoByName(ctx: TransformContext): ReadonlyMap<string, ParamInfo> | null {
  if (ctx._destructuredPropNames === undefined) getDestructuredPropNames(ctx)
  return ctx._destructuredPropInfoByName ?? null
}

/**
 * Companion to `getDestructuredPropNames`: the local-name → caller-key
 * alias map for the SAME shadow-filtered eligible set, populated as a
 * side effect of that call. Always call `getDestructuredPropNames` first
 * (or accept it may return an empty cache) — the two caches are written
 * together in one pass.
 */
function getDestructuredPropAliases(ctx: TransformContext): Map<string, string> | null {
  if (ctx._destructuredPropNames === undefined) getDestructuredPropNames(ctx)
  return ctx._destructuredPropAliases ?? null
}

/** @internal exported for the per-decision loop tests (`map-call-decisions.test.ts`). */
/** The `<Region>` ids of one source file, shared across the components it compiles. */
export interface RegionIdState {
  /** The file scope the ids are built from; absent, it is hashed from the analyzer's own path. */
  fileScope?: string
  /** The next structural index (`<file scope>:<index>`). */
  counter: number
  /** The ids used so far, to refuse a duplicate (BF028). */
  ids: Set<string>
}

export function createRegionIdState(fileScope?: string): RegionIdState {
  return { fileScope, counter: 0, ids: new Set() }
}

export function createTransformContext(analyzer: AnalyzerContext, regions: RegionIdState = createRegionIdState()): TransformContext {
  // Shared by `patterns.props` (regex matching) and `boundPropNames`
  // (exact-name binding checks, #2835) so both agree on which prop
  // params are in play — `children` excluded from both the same way.
  const propsParamsForMatching = analyzer.propsParams.filter(p => !isChildrenPropParam(p))
  return {
    analyzer,
    sourceFile: analyzer.sourceFile,
    filePath: analyzer.filePath,
    slotIdCounter: 0,
    asyncIdCounter: 0,
    regions,
    loopMarkerCounter: 0,
    spreadIdCounter: 0,
    isRoot: true,
    insideComponentChildren: false,
    scope: BindingScope.EMPTY,
    loopDepth: 0,
    boundPropNames: boundPropLocalNames({ propsParams: propsParamsForMatching, propsObjectName: analyzer.propsObjectName }),
    patterns: {
      signals: analyzer.signals.map(s => ({
        getter: s.getter,
        pattern: identifierCallPattern(s.getter),
      })),
      memos: analyzer.memos.map(m => ({
        name: m.name,
        pattern: identifierCallPattern(m.name),
      })),
      props: propsParamsForMatching.map(p => ({ name: p.name, pattern: identifierPattern(p.name) })),
      constants: analyzer.localConstants.map(c => ({
        name: c.name,
        value: c.value,
        pattern: identifierPattern(c.name),
      })),
    },
    getJS(node: ts.Node): string {
      return analyzer.getJS(node)
    },
    getTemplateJS(node: ts.Node): string {
      const text = analyzer.getJS(node)
      return rewriteBarePropRefs(text, node, this) ?? text
    },
  }
}

/**
 * Build the `Pkg.Comp` → `Comp` resolution map by scanning the source
 * for `const Pkg = { ... }` declarations whose initializer is an
 * object literal mapping member names to component identifiers.
 *
 * Shorthand (`{ Comp }`) and explicit-identifier
 * (`{ Trigger: Button }`) properties both resolve. Spreads, getters,
 * methods, and non-identifier values are skipped — they don't have a
 * unique component name to resolve to.
 */
function buildComponentNamespaces(ctx: TransformContext): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>()

  // Scan only module-level VariableStatements. A namespace shadowed
  // inside a function body would still be visible to a nested JSX
  // tag via the binding lookup, but distinguishing the two scopes
  // here would require the analyzer's binding environment; the
  // shadowing case is rare enough in practice that limiting the
  // scan to module scope is a safer default than overwriting a
  // module-scope mapping with a function-local one keyed by the
  // same identifier.
  for (const stmt of ctx.sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!decl.initializer || !ts.isIdentifier(decl.name)) continue
      let init: ts.Expression = decl.initializer
      while (ts.isParenthesizedExpression(init)) init = init.expression
      if (!ts.isObjectLiteralExpression(init)) continue

      const members = new Map<string, string>()
      for (const prop of init.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
          // `{ Comp }` — shorthand resolves to the identifier
          // bearing its own name.
          members.set(prop.name.text, prop.name.text)
        } else if (
          ts.isPropertyAssignment(prop) &&
          (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
          ts.isIdentifier(prop.initializer)
        ) {
          // `{ Trigger: ButtonImpl }` — explicit identifier value.
          members.set(prop.name.text, prop.initializer.text)
        }
      }
      if (members.size > 0) {
        result.set(decl.name.text, members)
      }
    }
  }

  return result
}

/**
 * Resolve a member-expression JSX tag (`<Pkg.Comp />`) to the
 * underlying component identifier. Returns `null` for non-member
 * tags or tags that don't resolve via `buildComponentNamespaces`.
 *
 * The unresolved form (`'Pkg.Comp'`) survives the CSR template emit
 * but breaks the runtime registry lookup: only `Comp` (or its hashed
 * file-scoped key) is ever registered. Resolving at IR time means the
 * emitted client JS calls `renderChild('Comp', ...)` and the lookup
 * succeeds. SSR is unaffected — the same `Comp` identifier is in
 * scope wherever `Pkg` is.
 */
function resolveMemberExpressionTag(
  tagNode: ts.JsxTagNameExpression,
  ctx: TransformContext,
): string | null {
  if (!ts.isPropertyAccessExpression(tagNode)) return null
  if (!ts.isIdentifier(tagNode.expression)) return null
  if (!ts.isIdentifier(tagNode.name)) return null
  if (!ctx._componentNamespaces) {
    ctx._componentNamespaces = buildComponentNamespaces(ctx)
  }
  return ctx._componentNamespaces.get(tagNode.expression.text)?.get(tagNode.name.text) ?? null
}

function generateSlotId(ctx: TransformContext, forComponent: boolean = false): string {
  const id = `s${ctx.slotIdCounter++}`
  // Component elements' own slot IDs never get ^ prefix.
  // The ^ prefix is only for native HTML elements and expressions
  // passed as children into a child component's scope.
  if (forComponent) return id
  return ctx.insideComponentChildren ? `^${id}` : id
}

/**
 * Allocate a component-scoped slot ID for a JSX spread bag (#1407).
 * Separate namespace from element slot IDs so Go's `Spread_N` field
 * names never collide with element `bf="sN"` scope IDs.
 */
function generateSpreadSlotId(ctx: TransformContext): string {
  return `Spread_${ctx.spreadIdCounter++}`
}

/**
 * Build the binding environment for `resolveFreeRefs` from the current
 * transform context. The analyzer's collected bindings (signals, memos,
 * props, locals, imports) plus the active loop-bound VALUE names (item/
 * index/destructure — see `BindingScope.valueBoundNames`'s doc comment
 * for why preamble locals are excluded here, #2482 Stage 1a Commit 2)
 * form the resolution frame; the TypeChecker, when available, is
 * forwarded so library getters carrying the Reactive<T> brand are
 * recognised.
 *
 * Memoized on `ctx`: the returned env is identity-stable as long as
 * `ctx.scope`'s bound VALUE names are unchanged, which keeps the
 * `WeakMap`-keyed binding-table cache in `free-refs.ts` warm across every
 * expression in the same loop scope. `ctx.scope` is REASSIGNED (never
 * mutated) as the visitor enters / leaves `.map()` callbacks (#2482 Stage
 * 1a), so we serialize its bound names into a key rather than relying on
 * object identity — a sibling loop at the same nesting level would
 * otherwise get a spurious cache miss/hit mismatch across restores.
 */
function makeBindingEnv(ctx: TransformContext): BindingEnvironment {
  const boundNames = ctx.scope.valueBoundNames()
  const loopKey = boundNames.size === 0
    ? ''
    : Array.from(boundNames).sort().join('\0')
  if (ctx._bindingEnv && ctx._bindingEnvLoopKey === loopKey) {
    return ctx._bindingEnv
  }
  const a = ctx.analyzer
  const env: BindingEnvironment = {
    signals: a.signals,
    memos: a.memos,
    propsParams: a.propsParams,
    propsObjectName: a.propsObjectName,
    propsObjectAliases: propsObjectAliasNames(a, ctx.scope),
    restPropsName: a.restPropsName,
    localConstants: a.localConstants,
    localFunctions: a.localFunctions,
    imports: a.imports,
    ambientGlobals: a.ambientGlobals,
    // `valueBoundNames()` returns a per-instance set that is never
    // mutated (cached on the immutable `BindingScope`) — a stable
    // snapshot even if `ctx.scope` is later reassigned by an enclosing
    // visitor frame, which swaps the instance rather than mutating it.
    loopValueBoundNames: boundNames,
    checker: a.checker,
  }
  ctx._bindingEnv = env
  ctx._bindingEnvLoopKey = loopKey
  return env
}

// =============================================================================
// Main Entry Point
// =============================================================================

/**
 * Parse an attribute / prop / provider value expression. An inline object
 * literal (`opts={{ align: 'start' }}`, `style={{ … }}`) parses as a block
 * statement unless parenthesized, so a bare `{ … }` would land as `unsupported`
 * instead of `object-literal` — the adapters that lower an inline object value
 * (Go `objectLiteralToGoMap`, Perl `objectLiteralExprToPerlHashref`) then refuse
 * it (BF101). Wrap a `{`-leading value in parens so it parses as the
 * `object-literal` they expect; every other expression is unaffected (redundant
 * parens are stripped on parse).
 */
function parseValueExpr(trimmed: string): ParsedExpr {
  return parseExpression(trimmed.startsWith('{') ? `(${trimmed})` : trimmed)
}

const childrenHopCache = new WeakMap<AnalyzerContext, ReadonlyMap<string, ParsedExpr | undefined>>()
const childrenAliasHopCache = new WeakMap<AnalyzerContext, ReadonlyMap<string, string | undefined>>()

/**
 * The component-scope consts a read of the children prop may hop through,
 * by name, with their parsed initializers: a `const` that is not module
 * scope and is not mutated after its declaration, so it holds the one value
 * it was declared with (`const c = children`, `const p = props`,
 * `const { children: kids } = props`).
 */
function childrenHopConstants(analyzer: AnalyzerContext): ReadonlyMap<string, ParsedExpr | undefined> {
  let consts = childrenHopCache.get(analyzer)
  if (!consts) {
    const map = new Map<string, ParsedExpr | undefined>()
    for (const c of analyzer.localConstants) {
      if (c.isModule || c.declarationKind !== 'const' || c.mutatedAfterDeclaration || map.has(c.name)) continue
      map.set(c.name, c.parsed)
    }
    consts = map
    childrenHopCache.set(analyzer, consts)
  }
  return consts
}

/**
 * {@link childrenHopConstants} as the identifier hops `resolveAliasOrigin`
 * walks (`const c = children` → `children`). Every hop is a component-scope
 * initializer, so it resolves in the component scope: a loop row that
 * shadows a name at a use site does not shadow it inside an outer const's
 * initializer (`const c = props.children` read in
 * `rows.map(props => …{c}…)` still reads the props object).
 */
function childrenAliasHops(analyzer: AnalyzerContext): ReadonlyMap<string, string | undefined> {
  let hops = childrenAliasHopCache.get(analyzer)
  if (!hops) {
    const map = new Map<string, string | undefined>()
    for (const [name, parsed] of childrenHopConstants(analyzer)) {
      map.set(name, parsed?.kind === 'identifier' ? parsed.name : undefined)
    }
    hops = map
    childrenAliasHopCache.set(analyzer, hops)
  }
  return hops
}

/** Whether the component-scope name `name` holds the props object: the props param, or a const alias of it (`const p = props`). */
function isPropsObjectBinding(name: string, analyzer: AnalyzerContext): boolean {
  const propsObjectName = analyzer.propsObjectName
  if (propsObjectName === null) return false
  return resolveAliasOrigin(childrenAliasHops(analyzer), name, n => (n === propsObjectName ? true : null)) === true
}

/**
 * The component-scope consts that alias the props object (`const p =
 * props`), for the free-reference walk's `p.children` exemption
 * (`BindingEnvironment.propsObjectAliases`). Leaves out a name the
 * enclosing loop rows bind at the use site.
 */
function propsObjectAliasNames(analyzer: AnalyzerContext, scope: BindingScope): ReadonlySet<string> {
  const names = new Set<string>()
  if (analyzer.propsObjectName === null) return names
  for (const name of childrenHopConstants(analyzer).keys()) {
    if (!scope.isBound(name) && isPropsObjectBinding(name, analyzer)) names.add(name)
  }
  return names
}

/**
 * Whether `parsed`, read in the component scope, is `<props object>.children`
 * (`props.children`, `p.children` for `const p = props`).
 */
function isPropsChildrenMember(parsed: ParsedExpr | undefined, analyzer: AnalyzerContext): boolean {
  return (
    parsed?.kind === 'member' &&
    !parsed.computed &&
    parsed.property === 'children' &&
    parsed.object.kind === 'identifier' &&
    isPropsObjectBinding(parsed.object.name, analyzer)
  )
}

/**
 * Whether the component-scope name `name` holds the component's own
 * children prop with no default: the props param that binds it, renamed or
 * not (`{ children }`, `{ children: kids }`, `isChildrenPropParam`), a body
 * destructure or member read of it (`const { children: kids } = props`,
 * `const kids = p.children`), or a const alias hop of any of these
 * (`const c = children`, #3572). A use site checks its own shadowing first
 * (`childrenReadOf`); the hops and initializers resolve in the component
 * scope they were declared in.
 */
function isChildrenBinding(name: string, analyzer: AnalyzerContext): boolean {
  const consts = childrenHopConstants(analyzer)
  const terminal = (n: string): true | null => {
    if (consts.has(n)) return isPropsChildrenMember(consts.get(n), analyzer) ? true : null
    return analyzer.propsParams.some(p => p.name === n && isChildrenPropParam(p)) ? true : null
  }
  return resolveAliasOrigin(childrenAliasHops(analyzer), name, terminal) === true
}

/**
 * Whether the expression text reads nothing but the component's own
 * children prop (`childrenReadOf`: bare, or under `?? ''`). That read is
 * content the parent renders, never a reactive value, so it takes no text
 * slot — even where the regex reactivity classifier would match a local
 * that shares the prop's name (`const { children: kids, label: children } =
 * props`, where `kids` holds `props.children`, #3572).
 */
function isWholeChildrenRead(exprText: string, ctx: TransformContext): boolean {
  const read = childrenReadOf(parseExpression(exprText.trim()), ctx.analyzer, ctx.scope)
  return read === 'bare' || read === 'nullish-empty'
}

/** Whether a text-position expression is reactive: not a whole children read (`isWholeChildrenRead`), and reactive by the regex/checker or origin classifier. */
function isReactiveTextRead(exprText: string, ctx: TransformContext, expr: ts.Expression, origin: OriginInfo): boolean {
  if (isWholeChildrenRead(exprText, ctx)) return false
  return isReactiveExpression(exprText, ctx, expr) || isReactiveOrigin(origin)
}

/** `''`, or a `??` chain of `''` (`'' ?? ''`). */
function isEmptyStringFallback(fallback: ParsedExpr): boolean {
  if (fallback.kind === 'logical' && fallback.op === '??') {
    return isEmptyStringFallback(fallback.left) && isEmptyStringFallback(fallback.right)
  }
  return fallback.kind === 'literal' && fallback.value === ''
}

/**
 * How `parsed` reads the component's own `children` prop
 * (`IRExpression.childrenRead`, #3539): a name holding the prop
 * (`isChildrenBinding`: `children`, a renamed `{ children: kids }`, a body
 * alias, or a const alias hop of one, #3572) or `<propsObject>.children`
 * (through a const alias of the props object too), that read on the left of
 * `?? ''`, on the left of another `?? fallback`, or on the left of
 * `|| fallback` (#3554). A chained
 * `(children ?? '<b>x</b>') ?? ''` reads as `children ?? ('<b>x</b>' ?? '')`
 * (`nullishChainParts`), so its inner fallback stays escaped text. A
 * component-scope const holding one of the fallback reads
 * (`childrenFallbackConstRead`) reads as it. A name the enclosing loop rows bind
 * (item, index, destructured names and preamble locals, through `scope`)
 * shadows the prop; a component-body `const children` cannot coexist with a
 * destructured `children` param, so the destructure is the binding when it
 * lists the name.
 */
function childrenReadOf(
  parsed: ParsedExpr,
  analyzer: AnalyzerContext,
  scope: BindingScope,
): IRExpression['childrenRead'] | null {
  const fallback = childrenFallbackReadOf(parsed, analyzer, scope)
  if (fallback) return fallback
  if (isBareChildrenRead(parsed, analyzer, scope)) return 'bare'
  // A component-scope const holding a fallback read of the prop
  // (`const label = props.children ?? 'x'`) reads as that fallback read.
  // Shadowing is checked once, for the name the expression itself reads.
  if (parsed.kind !== 'identifier' || scope.isBound(parsed.name)) return null
  return childrenFallbackConstRead(parsed.name, analyzer)
}

/**
 * A `??` / `||` read whose head is a bare read of the children prop
 * (`isBareChildrenRead`): `children ?? ''`, `children ?? fallback`,
 * `children || fallback`; `null` for anything else.
 */
function childrenFallbackReadOf(
  parsed: ParsedExpr,
  analyzer: AnalyzerContext,
  scope: BindingScope,
): Exclude<IRExpression['childrenRead'], 'bare' | undefined> | null {
  const chain = nullishChainParts(parsed)
  if (chain) {
    if (!isBareChildrenRead(chain.head, analyzer, scope)) return null
    return isEmptyStringFallback(chain.fallback) ? 'nullish-empty' : 'nullish-fallback'
  }
  const orChain = fallbackChainParts(parsed, '||')
  if (orChain) return isBareChildrenRead(orChain.head, analyzer, scope) ? 'or-fallback' : null
  return null
}

/** A name holding the children prop (`isChildrenBinding`) or `<propsObject>.children`, not shadowed by `scope`. */
function isBareChildrenRead(parsed: ParsedExpr, analyzer: AnalyzerContext, scope: BindingScope): boolean {
  if (parsed.kind === 'identifier') return !scope.isBound(parsed.name) && isChildrenBinding(parsed.name, analyzer)
  const readsProps =
    parsed.kind === 'member' && parsed.object.kind === 'identifier' && !scope.isBound(parsed.object.name)
  return readsProps && isPropsChildrenMember(parsed, analyzer)
}

/**
 * The fallback read a component-scope const holds, reached through const
 * alias hops (`const label = props.children ?? 'x'`, `const d = label`).
 * The initializer resolves in the component scope it was declared in, so
 * a loop row binding a name at the use site does not shadow it there.
 */
function childrenFallbackConstRead(
  name: string,
  analyzer: AnalyzerContext,
): Exclude<IRExpression['childrenRead'], 'bare' | undefined> | null {
  const consts = childrenHopConstants(analyzer)
  return resolveAliasOrigin(childrenAliasHops(analyzer), name, n => {
    const init = consts.get(n)
    return init ? childrenFallbackReadOf(init, analyzer, BindingScope.EMPTY) : null
  })
}

/**
 * Whether `parsed`, read in the component scope, is `<props object>.<name>`
 * for a prop other than `children` (`props.footer`, `p.footer` for `const p
 * = props`).
 */
function isPropsValueMember(parsed: ParsedExpr | undefined, analyzer: AnalyzerContext): boolean {
  return (
    parsed?.kind === 'member' &&
    !parsed.computed &&
    parsed.property !== 'children' &&
    parsed.object.kind === 'identifier' &&
    isPropsObjectBinding(parsed.object.name, analyzer)
  )
}

/**
 * Whether the component-scope name `name` holds one of the component's own
 * props other than `children`: a destructured props param (renamed or not),
 * a body destructure or member read of the props object (`const { footer }
 * = props`, `const f = props.footer`), or a const alias hop of one.
 */
function isPropValueBinding(name: string, analyzer: AnalyzerContext): boolean {
  const consts = childrenHopConstants(analyzer)
  const params = boundPropLocalNames(analyzer)
  const terminal = (n: string): true | null => {
    if (consts.has(n)) return isPropsValueMember(consts.get(n), analyzer) ? true : null
    return params.has(n) && !analyzer.propsParams.some(p => p.name === n && isChildrenPropParam(p)) ? true : null
  }
  return resolveAliasOrigin(childrenAliasHops(analyzer), name, terminal) === true
}

/**
 * Whether a child-position expression inside a loop row is a bare read of one
 * of the component's own props other than `children`
 * (`IRExpression.loopRowPropRead`). A name or `props` object the enclosing
 * loop rows bind shadows the prop.
 */
function isLoopRowPropRead(parsed: ParsedExpr, analyzer: AnalyzerContext, scope: BindingScope): boolean {
  if (!scope.insideLoopRow()) return false
  if (parsed.kind === 'identifier') return !scope.isBound(parsed.name) && isPropValueBinding(parsed.name, analyzer)
  return (
    parsed.kind === 'member' &&
    parsed.object.kind === 'identifier' &&
    !scope.isBound(parsed.object.name) &&
    isPropsValueMember(parsed, analyzer)
  )
}

/**
 * Whether a conditional branch reads a value the caller supplied that may
 * be or build a live element (`IRExpression.readsCallerValue`). A loop row's
 * item, index and destructured names are the row's own data; any other name
 * a row or callback binds (a `.map()` preamble local) is not known safe.
 */
function branchReadsCallerValue(node: ts.Expression, ctx: TransformContext): boolean {
  return readsCallerValue(node, ctx.analyzer, name => {
    const source = ctx.scope.lookup(name)?.binding.source
    if (source === undefined) return undefined
    return source === 'item' || source === 'index' || source === 'destructure'
  })
}

/** Set `childrenRead` and `loopRowPropRead` on an expression child from its parse. */
function attachPropReadFlags(node: IRExpression, parsed: ParsedExpr, analyzer: AnalyzerContext, scope: BindingScope): void {
  const childrenRead = childrenReadOf(parsed, analyzer, scope)
  if (childrenRead) node.childrenRead = childrenRead
  if (isLoopRowPropRead(parsed, analyzer, scope)) node.loopRowPropRead = true
}

const textBindingScopes = new WeakMap<ts.SourceFile, WeakMap<ts.Identifier, ts.Node>>()

function textBindingScope(read: ts.Identifier, sourceFile: ts.SourceFile): ts.Node | undefined {
  let scopes = textBindingScopes.get(sourceFile)
  if (!scopes) {
    scopes = new WeakMap()
    const bindings = scopes
    walkWithScope(sourceFile, (ident, _parent, _shadowed, _isShadowed, scopeOf) => {
      const scope = scopeOf(ident.text)
      if (scope) bindings.set(ident, scope)
    })
    textBindingScopes.set(sourceFile, scopes)
  }
  return scopes.get(read)
}

/** Resolve a bare read of a name that a local function also declares. */
function bareMarkupBinding(
  expr: ts.Expression,
  ctx: TransformContext,
): ts.FunctionDeclaration | Extract<ParsedExpr, { kind: 'literal' }> | undefined {
  const read = unwrapTransparentTsWrappers(expr)
  if (!ts.isIdentifier(read) || ctx.scope.isBound(read.text)) return
  const name = read.text
  if (!ctx.analyzer.jsxFunctions.has(name) && !ctx.analyzer.jsxMultiReturnFunctions.has(name) &&
      !ctx.analyzer.localFunctions.some(f => f.inComponentBody && f.name === name)) return
  const scope = textBindingScope(read, ctx.sourceFile)
  if (!scope) return
  if (ts.isBlock(scope)) {
    return scope.statements.find((st): st is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(st) && !!st.body && st.name?.text === name)
  }

  // The use site can reach a module const hidden by the flat function table.
  // Carry a proven literal into the template before emission consults that table.
  if (scope !== ctx.sourceFile) return
  const binding = localBindings(ctx.analyzer)(name, 'module')
  if (binding?.kind !== 'const' || !hasStableRenderValue(binding.info) || binding.info.parsed?.kind !== 'literal') return
  return binding.info.parsed
}

// Unknown value flows retain the authored expression and the adapter's existing
// lowering. Only these positions tell us what a bare function read observes.
const markupFunctionRead = {
  child: 'truthy', // A JSX child renders neither a function nor true.
  test: 'truthy', // Both values are truthy and non-nullish.
  string: 'the runtime function source used by string coercion is unknown',
  numeric: 'nan',
  argument: 'preserve',
  memberObject: 'the function member cannot be resolved at compile time',
  memberKey: 'the runtime function source used as a property key is unknown',
  comparison: 'the function identity comparison cannot be evaluated',
  coerciveComparison: 'comparison of a function with coercion is unsupported',
  objectTest: 'this operator requires the actual function object',
  arraySpread: 'the function is not a supported iterable',
  objectSpread: 'emptyObject',
  other: 'preserve',
} as const

type MarkupUse = keyof typeof markupFunctionRead

function hasMarkupFunctions(ctx: TransformContext): boolean {
  const { localFunctions, jsxFunctions, jsxMultiReturnFunctions } = ctx.analyzer
  return jsxFunctions.size > 0 || jsxMultiReturnFunctions.size > 0 || localFunctions.some(fn => fn.inComponentBody)
}

function refuseMarkupFunction(read: ts.Expression, ctx: TransformContext, reason: string): void {
  ctx.analyzer.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `Cannot lower a local function read in markup: ${reason}`,
    loc: getSourceLocation(read, ctx.sourceFile, ctx.filePath),
  })
}

function lowerBareMarkupRead(expr: ts.Expression, ctx: TransformContext, use: MarkupUse): string | undefined {
  const action = markupFunctionRead[use]
  if (action === 'preserve') return
  const binding = bareMarkupBinding(expr, ctx)
  if (!binding) return
  if (binding.kind === 'literal') return stringifyParsedExpr(binding)
  if (action === 'truthy') return 'true'
  if (action === 'nan' || action === 'emptyObject') {
    if (stableMarkupFunction(binding)) return action === 'nan' ? '(0 / 0)' : '({})'
    refuseMarkupFunction(expr, ctx, 'the function may have been changed before this read')
    return
  }

  refuseMarkupFunction(expr, ctx, action)
}

interface MarkupProjection {
  expr: string
  templateExpr?: string
}

function originalMarkupExpression(node: ts.Expression, ctx: TransformContext): MarkupProjection {
  const expr = ctx.getJS(node)
  return { expr, templateExpr: rewriteBarePropRefs(expr, node, ctx) }
}

function projectMarkup(
  operands: readonly MarkupProjection[],
  render: (expressions: string[]) => string,
): MarkupProjection {
  return {
    expr: render(operands.map(operand => operand.expr)),
    templateExpr: operands.some(operand => operand.templateExpr !== undefined)
      ? render(operands.map(operand => operand.templateExpr ?? operand.expr))
      : undefined,
  }
}

function projectMarkupOperands(
  operands: readonly (readonly [ts.Expression, MarkupUse])[],
  ctx: TransformContext,
  render: (expressions: string[]) => string,
): MarkupProjection | undefined {
  const lowered = operands.map(([operand, use]) => lowerMarkupExpression(operand, ctx, use))
  if (lowered.every(operand => operand === undefined)) return
  return projectMarkup(
    operands.map(([operand], i) => lowered[i] ?? originalMarkupExpression(operand, ctx)),
    render,
  )
}

/** A known result also proves non-nullishness: the operand is a function or its negation. */
function knownMarkupTruthiness(expr: ts.Expression, ctx: TransformContext): boolean | undefined {
  const node = unwrapTransparentTsWrappers(expr)
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const operand = knownMarkupTruthiness(foldMarkupShortCircuit(node.operand, ctx), ctx)
    return operand === undefined ? undefined : !operand
  }
  const binding = bareMarkupBinding(node, ctx)
  if (binding && binding.kind !== 'literal') return true
}

/** Select the original operand when a function read makes the right side unreachable. */
function foldMarkupShortCircuit(expr: ts.Expression, ctx: TransformContext): ts.Expression {
  const node = unwrapTransparentTsWrappers(expr)
  if (!ts.isBinaryExpression(node)) return expr
  const op = node.operatorToken.kind
  if (op !== ts.SyntaxKind.BarBarToken && op !== ts.SyntaxKind.QuestionQuestionToken &&
      op !== ts.SyntaxKind.AmpersandAmpersandToken) return expr
  const left = foldMarkupShortCircuit(node.left, ctx)
  const value = knownMarkupTruthiness(left, ctx)
  if (value === undefined) return expr
  if (op === ts.SyntaxKind.QuestionQuestionToken || (op === ts.SyntaxKind.BarBarToken ? value : !value)) {
    return left
  }
  return expr
}

function isMarkupStringConversion(callee: ts.Expression, ctx: TransformContext): boolean {
  const node = unwrapTransparentTsWrappers(callee)
  return ts.isIdentifier(node) && node.text === 'String' &&
    !ctx.scope.isBound(node.text) && !textBindingScope(node, ctx.sourceFile)
}

// Methods that identify a string receiver without also matching array methods.
// Function#toString itself explicitly observes the function's source.
const markupStringMethods = new Set([
  'charAt', 'charCodeAt', 'codePointAt', 'endsWith', 'localeCompare', 'match',
  'matchAll', 'normalize', 'padEnd', 'padStart', 'repeat', 'replace', 'replaceAll',
  'search', 'split', 'startsWith', 'substring', 'substr', 'toLocaleLowerCase',
  'toLocaleUpperCase', 'toLowerCase', 'toString', 'toUpperCase', 'trim', 'trimEnd',
  'trimStart',
])

const markupRelationalOperators = new Set([
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
])

const markupNumericOperators = new Set([
  ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken,
])

function markupBinaryOperandUse(op: ts.SyntaxKind, other?: ts.Expression): MarkupUse {
  if (op === ts.SyntaxKind.PlusToken) return 'string'
  if (markupNumericOperators.has(op)) return 'numeric'
  if (markupRelationalOperators.has(op)) {
    return other && ts.isNumericLiteral(unwrapTransparentTsWrappers(other)) ? 'numeric' : 'coerciveComparison'
  }
  if (op === ts.SyntaxKind.EqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken) return 'coerciveComparison'
  if (op === ts.SyntaxKind.InKeyword || op === ts.SyntaxKind.InstanceOfKeyword) return 'objectTest'
  if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsEqualsToken) return 'comparison'
  return 'other'
}

function outerMarkupOperand(expr: ts.Expression): ts.Expression {
  while (expr.parent && isTransparentWrapper(expr.parent)) expr = expr.parent
  return expr
}

/** A function's own name/length are stable only while it cannot be changed or escape. */
function stableMarkupFunction(binding: ts.FunctionDeclaration): boolean {
  const name = binding.name?.text
  return !!name && !ts.forEachChild(binding.parent, function visit(node): boolean | undefined {
    if (ts.isIdentifier(node) && node.text === name &&
        textBindingScope(node, binding.getSourceFile()) === binding.parent) {
      if (node !== binding.name && changesMarkupFunction(node)) return true
    }
    return ts.forEachChild(node, visit)
  })
}

function changesMarkupFunction(node: ts.Identifier): boolean {
  const parent = node.parent
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true
  if (ts.isFunctionDeclaration(parent) && parent.name === node && parent.body) return true
  return !isNonReferenceIdentifierPosition(node) && !observesStableMarkupFunction(outerMarkupOperand(node))
}

function observesStableMarkupFunction(operand: ts.Expression): boolean {
  const parent = operand.parent
  if (!parent) return false
  if (ts.isCallExpression(parent)) return parent.expression === operand
  if (ts.isSpreadAssignment(parent)) return true
  if (memberAccess(parent)) {
    const key = memberKey(parent)
    return parent.expression === operand && (key === 'length' || key === 'name') && !writesMember(parent)
  }
  if (ts.isPrefixUnaryExpression(parent)) return markupUnaryOperandUse(parent.operator) === 'numeric'
  if (!ts.isBinaryExpression(parent)) return false
  const other = operand === parent.left ? parent.right : parent.left
  const use = markupBinaryOperandUse(parent.operatorToken.kind, other)
  return use === 'numeric' || use === 'comparison'
}

function markupFunctionLength(binding: ts.FunctionDeclaration): number {
  const parameters = binding.parameters.filter(param => !ts.isIdentifier(param.name) || param.name.text !== 'this')
  const cutoff = parameters.findIndex(param => param.initializer || param.dotDotDotToken)
  return cutoff < 0 ? parameters.length : cutoff
}

function lowerMarkupMember(node: ts.PropertyAccessExpression | ts.ElementAccessExpression, ctx: TransformContext): MarkupProjection | undefined {
  const key = memberKey(node)
  const binding = bareMarkupBinding(node.expression, ctx)
  if (binding && binding.kind !== 'literal' && (key === 'length' || key === 'name') && stableMarkupFunction(binding)) {
    return { expr: key === 'length' ? String(markupFunctionLength(binding)) : codeSafeStringLiteral(binding.name!.text) }
  }
  return projectMarkupMember(node, ctx, 'memberObject')
}

function projectMarkupMember(
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
  ctx: TransformContext,
  use: MarkupUse,
): MarkupProjection | undefined {
  const object = lowerMarkupExpression(node.expression, ctx, use)
  const receiver = object && !ts.isOptionalChain(node.expression)
    ? projectMarkup([object], ([expr]) => `(${expr})`)
    : object
  const optional = node.questionDotToken ? '?.' : ''
  if (ts.isPropertyAccessExpression(node)) {
    return receiver && projectMarkup([receiver], ([expr]) => `${expr}${optional || '.'}${node.name.getText(ctx.sourceFile)}`)
  }
  const key = lowerMarkupExpression(node.argumentExpression, ctx, 'memberKey')
  if (!receiver && !key) return
  return projectMarkup(
    [receiver ?? originalMarkupExpression(node.expression, ctx), key ?? originalMarkupExpression(node.argumentExpression, ctx)],
    ([expr, index]) => `${expr}${optional}[${index}]`,
  )
}

function lowerMarkupCallee(expr: ts.Expression, ctx: TransformContext): MarkupProjection | undefined {
  const callee = unwrapTransparentTsWrappers(expr)
  if (!memberAccess(callee)) return lowerMarkupExpression(expr, ctx, 'other')
  const key = memberKey(callee)
  // Non-catalogued call/apply retain the JS receiver and refuse in template emitters.
  const use = key === 'call' || key === 'apply' ? 'other'
    : markupStringMethods.has(key ?? '') ? 'string'
    : 'memberObject'
  const lowered = projectMarkupMember(callee, ctx, use)
  return lowered && expr !== callee && !ts.isOptionalChain(expr)
    ? projectMarkup([lowered], ([value]) => `(${value})`)
    : lowered
}

function lowerMarkupCall(node: ts.CallExpression, ctx: TransformContext): MarkupProjection | undefined {
  const callee = unwrapTransparentTsWrappers(node.expression)
  const stringConversion = isMarkupStringConversion(callee, ctx)
  const args = node.arguments.map((arg, i) => [arg, stringConversion && i === 0 ? 'string' : 'argument'] as const)
  const target = lowerMarkupCallee(node.expression, ctx)
  const projectedArgs = projectMarkupOperands(args, ctx, values => values.join(', '))
  if (!target && !projectedArgs) return
  return projectMarkup([
    target ?? originalMarkupExpression(node.expression, ctx),
    projectedArgs ?? projectMarkup(node.arguments.map(arg => originalMarkupExpression(arg, ctx)), values => values.join(', ')),
  ], ([callee, values]) => `${callee}${node.questionDotToken ? '?.' : ''}(${values})`)
}

function checkMarkupTag(node: ts.TaggedTemplateExpression, ctx: TransformContext): void {
  checkUnprojectedMarkup(node.tag, ctx, 'other')
  if (!ts.isTemplateExpression(node.template)) return
  for (const span of node.template.templateSpans) {
    checkUnprojectedMarkup(span.expression, ctx, 'argument')
  }
}

function checkMarkupChildren(node: ts.Node, ctx: TransformContext): void {
  // Nested JSX has its own transform. Function bodies are not evaluated here.
  if (ts.isTypeNode(node) || ts.isFunctionLike(node) || ts.isJsxElement(node) ||
      ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node)) return
  ts.forEachChild(node, child => {
    if (ts.isExpression(child)) checkUnprojectedMarkup(child, ctx, 'other')
    else checkMarkupChildren(child, ctx)
  })
}

function lowerMarkupObject(node: ts.ObjectLiteralExpression, ctx: TransformContext, use: MarkupUse): MarkupProjection | undefined {
  const projected = node.properties.map(prop => {
    if (ts.isSpreadAssignment(prop)) {
      return projectMarkupOperands([[prop.expression, 'objectSpread']], ctx, ([expr]) => `...(${expr})`)
    }
    checkMarkupChildren(prop, ctx)
  })
  if (projected.every(prop => !prop)) return
  if (use === 'child') {
    refuseMarkupFunction(node, ctx, 'an object spread of a function is not a renderable child')
    return
  }
  return projectMarkup(node.properties.map((prop, i) => projected[i] ?? {
    expr: ctx.getJS(prop), templateExpr: rewriteBarePropRefs(ctx.getJS(prop), prop, ctx),
  }), props => `{${props.join(', ')}}`)
}

/** Prop reads are pure; optional access keeps a missing intermediate value safe to read. */
function isMarkupComparisonPropRead(other: ts.Expression, ctx: TransformContext): boolean {
  let root = other
  while (memberAccess(root) && memberKey(root) !== null) {
    const receiver = unwrapTransparentTsWrappers(root.expression)
    if (memberAccess(receiver) && !root.questionDotToken) return false
    root = receiver
  }
  return root !== other && ts.isIdentifier(root) && root.text === ctx.analyzer.propsObjectName &&
    !ctx.scope.isBound(root.text) && textBindingScope(root, ctx.sourceFile) === ctx.analyzer.componentNode
}

function checkUnprojectedMarkup(expr: ts.Expression, ctx: TransformContext, use: MarkupUse): void {
  if (lowerMarkupExpression(expr, ctx, use)) {
    refuseMarkupFunction(expr, ctx, 'this expression cannot carry the lowered operand')
  }
}

function knownMarkupStrictComparison(node: ts.BinaryExpression, ctx: TransformContext): boolean | undefined {
  const op = node.operatorToken.kind
  if (op !== ts.SyntaxKind.EqualsEqualsEqualsToken && op !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return
  const reads = [node.left, node.right]
  const bindings = reads.map(read => bareMarkupBinding(read, ctx))
  if (bindings[0]?.kind === ts.SyntaxKind.FunctionDeclaration && bindings[0] === bindings[1] &&
      stableMarkupFunction(bindings[0])) {
    return op === ts.SyntaxKind.EqualsEqualsEqualsToken
  }
  const functionIndex = bindings[0]?.kind === ts.SyntaxKind.FunctionDeclaration ? 0 : 1
  const binding = bindings[functionIndex]
  if (binding?.kind !== ts.SyntaxKind.FunctionDeclaration) return
  const other = unwrapTransparentTsWrappers(reads[1 - functionIndex])
  if ((ts.isLiteralExpression(other) || other.kind === ts.SyntaxKind.NullKeyword ||
       other.kind === ts.SyntaxKind.TrueKeyword || other.kind === ts.SyntaxKind.FalseKeyword ||
       isMarkupComparisonPropRead(other, ctx)) &&
      stableMarkupFunction(binding)) {
    return op === ts.SyntaxKind.ExclamationEqualsEqualsToken
  }
}

function lowerMarkupBinary(node: ts.BinaryExpression, ctx: TransformContext, use: MarkupUse): MarkupProjection | undefined {
  const op = node.operatorToken.kind
  if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
    // A function on the left is truthy, so this occurrence can only affect the test.
    return projectMarkupOperands([[node.left, 'test'], [node.right, use]], ctx, ([left, right]) => `(${left}) && (${right})`)
  }
  if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
    const operator = node.operatorToken.getText(ctx.sourceFile)
    return projectMarkupOperands([[node.left, use], [node.right, use]], ctx, ([left, right]) => `(${left}) ${operator} (${right})`)
  }
  const known = knownMarkupStrictComparison(node, ctx)
  if (known !== undefined) return { expr: String(known) }
  const operator = node.operatorToken.getText(ctx.sourceFile)
  return projectMarkupOperands([[node.left, markupBinaryOperandUse(op, node.right)], [node.right, markupBinaryOperandUse(op, node.left)]], ctx,
    ([left, right]) => `(${left}) ${operator} (${right})`)
}

/** Propagate the use of each selected value, leaving each operand in its original position. */
function lowerMarkupExpression(expr: ts.Expression, ctx: TransformContext, use: MarkupUse): MarkupProjection | undefined {
  if (!hasMarkupFunctions(ctx)) return
  const node = unwrapTransparentTsWrappers(foldMarkupShortCircuit(expr, ctx))
  if (ts.isIdentifier(node)) {
    const replacement = lowerBareMarkupRead(node, ctx, use)
    return replacement === undefined ? undefined : { expr: replacement }
  }
  if (ts.isBinaryExpression(node)) return lowerMarkupBinary(node, ctx, use)
  if (ts.isConditionalExpression(node)) {
    return projectMarkupOperands(
      [[node.condition, 'test'], [node.whenTrue, use], [node.whenFalse, use]],
      ctx, ([test, yes, no]) => `(${test}) ? (${yes}) : (${no})`,
    )
  }
  if (ts.isPrefixUnaryExpression(node)) return lowerMarkupUnary(node, ctx)
  if (ts.isTemplateExpression(node)) return lowerMarkupTemplate(node, ctx)
  if (memberAccess(node)) return lowerMarkupMember(node, ctx)
  if (ts.isCallExpression(node)) return lowerMarkupCall(node, ctx)
  if (ts.isObjectLiteralExpression(node)) return lowerMarkupObject(node, ctx, use)
  if (ts.isArrayLiteralExpression(node)) {
    return projectMarkupOperands(node.elements.map(element => [element, 'other']), ctx,
      elements => `[${elements.join(', ')}${node.elements.hasTrailingComma ? ',' : ''}]`)
  }
  if (ts.isTaggedTemplateExpression(node)) checkMarkupTag(node, ctx)
  else if (ts.isSpreadElement(node)) checkUnprojectedMarkup(node.expression, ctx, 'arraySpread')
  else checkMarkupChildren(node, ctx)
}

function lowerMarkupUnary(node: ts.PrefixUnaryExpression, ctx: TransformContext): MarkupProjection | undefined {
  if (node.operator === ts.SyntaxKind.ExclamationToken) {
    const value = knownMarkupTruthiness(node, ctx)
    if (value !== undefined) return { expr: String(value) }
    return projectMarkupOperands([[node.operand, 'test']], ctx, ([operand]) => `!(${operand})`)
  }
  const use = markupUnaryOperandUse(node.operator)
  return projectMarkupOperands([[node.operand, use]], ctx,
    ([operand]) => `${ts.tokenToString(node.operator)}(${operand})`)
}

function markupUnaryOperandUse(op: ts.PrefixUnaryOperator): MarkupUse {
  return op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.MinusToken ||
    op === ts.SyntaxKind.TildeToken ? 'numeric' : 'other'
}

function hasMarkupValueRead(expr: ts.Expression, ctx: TransformContext): boolean {
  const node = unwrapTransparentTsWrappers(expr)
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind
    return (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken ||
      op === ts.SyntaxKind.AmpersandAmpersandToken) &&
      (hasMarkupValueRead(node.left, ctx) || hasMarkupValueRead(node.right, ctx))
  }
  if (ts.isConditionalExpression(node)) {
    return hasMarkupValueRead(node.condition, ctx) ||
      hasMarkupValueRead(node.whenTrue, ctx) || hasMarkupValueRead(node.whenFalse, ctx)
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    return hasMarkupValueRead(node.operand, ctx)
  }
  const binding = bareMarkupBinding(node, ctx)
  return binding !== undefined && binding.kind !== 'literal'
}

function hasReachableMarkupCall(node: ts.Node, ctx: TransformContext, rewritten: boolean): boolean {
  if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return false
  const selected = ts.isExpression(node) ? foldMarkupShortCircuit(node, ctx) : node
  if (ts.isCallExpression(selected) && (rewritten ||
      selected.arguments.some(arg => hasMarkupValueRead(foldMarkupShortCircuit(arg, ctx), ctx)))) return true
  return ts.forEachChild(selected, child => hasReachableMarkupCall(child, ctx, rewritten) ? true : undefined) ?? false
}

function lowerMarkupTemplateParts(node: ts.TemplateExpression, ctx: TransformContext): IRTemplatePart[] | undefined {
  const lowered = node.templateSpans.map(span => lowerMarkupExpression(span.expression, ctx, 'string'))
  if (lowered.every(part => part === undefined)) return
  const parts: IRTemplatePart[] = [{ type: 'string', value: node.head.text }]
  for (const [i, span] of node.templateSpans.entries()) {
    const projection = lowered[i] ?? originalMarkupExpression(span.expression, ctx)
    parts.push(
      { type: 'expression', ...projection, parsed: parseValueExpr(projection.expr) },
      { type: 'string', value: span.literal.text },
    )
  }
  return parts
}

function lowerMarkupTemplate(node: ts.TemplateExpression, ctx: TransformContext): MarkupProjection | undefined {
  const parts = lowerMarkupTemplateParts(node, ctx)
  if (!parts) return
  const hasTemplateRewrite = parts.some(part => part.type === 'expression' && part.templateExpr)
  return {
    expr: templatePartsToJsExpr(parts),
    templateExpr: hasTemplateRewrite ? templatePartsToJsExpr(parts, { useTemplate: true }) : undefined,
  }
}

function markupOrigin(origin: OriginInfo, lowered: MarkupProjection | undefined): OriginInfo {
  if (!lowered) return origin
  const names = freeIdentifiers(parseExpression(lowered.expr))
  return { ...origin, freeRefs: origin.freeRefs?.filter(ref => names?.has(ref.name) ?? true) }
}

function markupConditionFields(
  lowered: MarkupProjection | undefined,
  condition: string,
  templateCondition: string | undefined,
  origin: OriginInfo,
) {
  return {
    condition: lowered?.expr ?? condition,
    templateCondition: lowered ? lowered.templateExpr : templateCondition,
    origin: markupOrigin(origin, lowered),
  }
}

function markupCondition(node: ts.Expression, ctx: TransformContext) {
  const lowered = lowerMarkupExpression(node, ctx, 'test')
  return { lowered, ...(lowered ?? originalMarkupExpression(node, ctx)) }
}

/** A `.map()` / `.flatMap()` call anywhere in `node` whose callback holds JSX. */
function containsJsxMapCall(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && getMapLikeMethod(node) && node.arguments.some(containsJsxInExpression)) return true
  return ts.forEachChild(node, containsJsxMapCall) ?? false
}

/**
 * A text expression is re-emitted as JS source into the client bundle, which
 * cannot hold a JSX `.map()` row. Server components are left alone: their
 * JSX-runtime SSR output evaluates it.
 */
function refuseJsxMapInTextExpression(expr: ts.Expression, loc: SourceLocation, ctx: TransformContext): void {
  if (!ctx.analyzer.hasUseClientDirective || !containsJsxMapCall(expr)) return
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, loc, {
      message: 'A .map() that returns JSX cannot be used as a value inside this expression.',
      suggestion: {
        message:
          'Render the list as a child of its own ({items.map(...)}) and move any fallback or ' +
          'derived value outside it, e.g. {items?.length ? items.map(...) : <li>none</li>}.',
      },
    }),
  )
}

/**
 * `list.map(x => <li/>) ?? []` (also `||`, `null`, `undefined`): a `.map()`
 * without optional chaining always returns an array, so the empty fallback is
 * unreachable and the expression is the loop itself. Client components only;
 * a server component keeps its authored expression.
 */
function mapWithDeadFallback(node: ts.BinaryExpression, ctx: TransformContext): ts.CallExpression | null {
  if (!ctx.analyzer.hasUseClientDirective) return null
  const left = unwrapTransparentTsWrappers(node.left)
  if (!ts.isCallExpression(left) || ts.isOptionalChain(left) || !getMapLikeMethod(left)) return null
  if (!left.arguments.some(containsJsxInExpression)) return null
  const right = unwrapTransparentTsWrappers(node.right)
  const empty = isRenderNothingLiteral(right, ctx) ||
    (ts.isArrayLiteralExpression(right) && right.elements.length === 0)
  return empty ? left : null
}

function createTextExpression(
  expr: ts.Expression,
  exprText: string,
  ctx: TransformContext,
  fields: Omit<IRExpression, 'type' | 'expr' | 'templateExpr' | 'typeInfo'>,
): IRExpression {
  const lowered = lowerMarkupExpression(expr, ctx, 'child')
  refuseJsxMapInTextExpression(lowered ? foldMarkupShortCircuit(expr, ctx) : expr, fields.loc, ctx)
  return {
    type: 'expression',
    ...(lowered ?? { expr: exprText, templateExpr: rewriteBarePropRefs(exprText, expr, ctx) }),
    typeInfo: inferExpressionType(expr, ctx),
    ...fields,
    origin: markupOrigin(fields.origin, lowered),
  }
}

/**
 * The caller key of the component prop other than `children` that the
 * component-scope name `name` holds (`isPropValueBinding`'s answer, with the
 * name): the destructured param's caller-facing name, or the member a body
 * const reads (`const f = props.footer`), through alias hops.
 */
function propValueOrigin(name: string, analyzer: AnalyzerContext): string | null {
  const consts = childrenHopConstants(analyzer)
  const params = boundPropLocalNames(analyzer)
  const terminal = (n: string): string | null => {
    if (consts.has(n)) {
      const init = consts.get(n)
      return init?.kind === 'member' && isPropsValueMember(init, analyzer) ? init.property : null
    }
    const param = params.has(n) ? analyzer.propsParams.find(p => p.name === n && !isChildrenPropParam(p)) : undefined
    return param ? (param.sourceName ?? param.name) : null
  }
  return resolveAliasOrigin(childrenAliasHops(analyzer), name, terminal)
}

/**
 * The caller key of the prop other than `children` that `parsed` reads bare:
 * a name or `props.<key>` the enclosing loop rows do not shadow.
 */
function propSlotReadOf(parsed: ParsedExpr, analyzer: AnalyzerContext, scope: BindingScope): string | null {
  if (parsed.kind === 'identifier') return scope.isBound(parsed.name) ? null : propValueOrigin(parsed.name, analyzer)
  if (parsed.kind !== 'member' || parsed.object.kind !== 'identifier' || scope.isBound(parsed.object.name)) return null
  return isPropsValueMember(parsed, analyzer) ? parsed.property : null
}

/**
 * The slot `parsed` reads bare (`IRExpression.slotRead`, `IRProp.forwardsSlot`):
 * `'children'` for any read `childrenReadOf` knows, else the caller key of a
 * bare read of another prop; null for anything else.
 */
function slotReadOf(parsed: ParsedExpr, analyzer: AnalyzerContext, scope: BindingScope): string | null {
  if (childrenReadOf(parsed, analyzer, scope)) return 'children'
  return propSlotReadOf(parsed, analyzer, scope)
}

/**
 * Set `slotRead` on every child-position expression and `forwardsSlot` on
 * every component prop whose value is a bare read of one of the component's
 * own props, for the scope-unit pass (`scope-units.ts`). It reuses `parsed`
 * where one is attached and parses otherwise.
 */
function attachSlotReads(root: IRNode, analyzer: AnalyzerContext): void {
  const read = (text: string, parsed: ParsedExpr | undefined, scope: BindingScope): string | null => {
    const trimmed = text.trim()
    return trimmed ? slotReadOf(parsed ?? parseExpression(trimmed), analyzer, scope) : null
  }
  walkIR<BindingScope>(root, BindingScope.EMPTY, {
    expression: ({ node, scope }) => {
      const slot = read(node.expr, node.parsed, scope)
      if (slot !== null) node.slotRead = slot
    },
    component: ({ node, scope, descend, descendJsxChildren }) => {
      for (const prop of node.props) {
        if (prop.value.kind !== 'expression') continue
        const slot = read(prop.value.expr, prop.value.parsed, scope)
        if (slot !== null) prop.forwardsSlot = slot
      }
      descend()
      descendJsxChildren()
    },
    loop: ({ node, scope, walk }) => {
      const row = scope.enterLoopRow(node)
      for (const child of node.children) walk(child, row)
      for (const seg of [...(node.flatMapCallback?.segments ?? []), ...(node.preamble?.segments ?? [])]) {
        if (seg.kind === 'jsx') walk(seg.ir, row)
      }
    },
    async: ({ node, descend, walk, scope }) => {
      walk(node.fallback, scope)
      descend()
    },
  })
}

/**
 * Attach `parsed` to every expression-valued attribute / prop so adapters can
 * lower from the tree instead of re-parsing the string. Element attrs,
 * component props (e.g. `opts={{ … }}` → Go map), and a provider's `value`
 * prop all carry it. Spreads also carry a parse of their bag expression.
 */
function attachParsedAttrValues(
  node: IRNode,
  parse: (trimmed: string) => ParsedExpr,
  parseValue: (trimmed: string) => ParsedExpr,
  resolve: (parsed: ParsedExpr) => ParsedExpr,
): void {
  const attach = (value: AttrValue, spreads: boolean): void => {
    if (value.kind === 'template' || value.kind === 'expression') {
      for (const part of value.parts ?? []) {
        if (part.type === 'expression') part.parsed = resolve(part.parsed)
        else if (part.type === 'ternary' && part.condition.trim()) part.parsedCondition = parse(part.condition.trim())
      }
    }
    if (value.kind === 'expression' || (spreads && value.kind === 'spread')) {
      const trimmed = value.expr.trim()
      if (trimmed) value.parsed = parseValue(trimmed)
    }
  }
  if (node.type === 'element') {
    for (const attr of node.attrs) attach(attr.value, true)
  } else if (node.type === 'component') {
    for (const prop of node.props) attach(prop.value, true)
  } else if (node.type === 'provider') {
    const { value } = node.valueProp
    attach(value, false)
    if (value.kind === 'expression') {
      const members = providerObjectMembers(value, node.callbackKeys)
      if (members) {
        // The provider snapshot evaluates zero-parameter expression-bodied
        // getters in place. Callback members have no server value.
        node.serverValueReads = members.flatMap(member =>
          member.kind === 'function' ? [] :
            [parseValue(member.kind === 'getter' ? member.body : member.expr)])
      }
    }
  }
}

/**
 * Attach `parsed` (`parseExpression(expr.trim())`) to every `expression` node
 * in the tree, so SSR adapters emit from the structured tree instead of each
 * re-parsing the string at emit time. Best-effort: a node this walk misses (or
 * an empty `expr`) simply has no `parsed`, and the adapter falls back to
 * parsing — so under-coverage is safe, never a behavioural change.
 *
 * Every parse is run through {@link resolveCallbackMethodFunctionReferences}
 * (#2206) so a bare-identifier `.map`/`.filter`/… callback (`tags.map(format)`)
 * resolves to its declaration wherever it can appear — text/attr/prop/provider
 * expressions and the loop-array expression alike — not just one hardcoded
 * spot. `scope` carries the enclosing loop rows' bindings down into that
 * resolution (Fable review, #2214) so a loop item variable that happens to
 * share a name with a module-scope const/function shadows it, same as real
 * JS scoping — resolution stays off within that loop's body.
 */
function attachParsedExpressions(node: IRNode, analyzer: AnalyzerContext, scope: BindingScope = BindingScope.EMPTY): void {
  const bound = scope.boundNames()
  const parse = (trimmed: string) => resolveCallbackMethodFunctionReferences(parseExpression(trimmed), analyzer, bound)
  const parseValue = (trimmed: string) => resolveCallbackMethodFunctionReferences(parseValueExpr(trimmed), analyzer, bound)
  if (node.type === 'expression') {
    const trimmed = node.expr.trim()
    if (trimmed) node.parsed = parse(trimmed)
    if (node.parsed) attachPropReadFlags(node, node.parsed, analyzer, scope)
  } else if (node.type === 'conditional' || node.type === 'if-statement') {
    const trimmed = node.condition.trim()
    if (trimmed) node.parsedCondition = parse(trimmed)
  }
  attachParsedAttrValues(node, parse, parseValue,
    parsed => resolveCallbackMethodFunctionReferences(parsed, analyzer, bound))
  attachParsedJsxProps(node, analyzer, scope)
  switch (node.type) {
    case 'element':
    case 'component':
    case 'fragment':
    case 'provider':
      for (const child of node.children) attachParsedExpressions(child, analyzer, scope)
      break
    case 'async':
      attachParsedExpressions(node.fallback, analyzer, scope)
      for (const child of node.children) attachParsedExpressions(child, analyzer, scope)
      break
    case 'loop': {
      // Attach the parse of the SAME `array` string the adapters consume
      // (the Go adapter's scalar-literal loop typing reads `loop.array` /
      // `nested.loopArray`, which is exactly `loop.array`), so it can read
      // the tree instead of re-parsing with `ts.createSourceFile`. The array
      // expression itself is evaluated in the OUTER scope (before the loop's
      // own `param`/`index` exist), so it parses against the unextended `bound`.
      const trimmedArray = node.array.trim()
      if (trimmedArray) node.arrayParsed = parse(trimmedArray)
      // The loop row's bindings (item or destructured names, index, preamble
      // locals) shadow any same-named module-scope const/function and the
      // children prop for everything inside the loop body (Fable review,
      // #2214) — mirrors an arrow's own params in `resolveCallbackMethodFunctionReferences`.
      const loopScope = scope.enterLoopRow(node)
      for (const child of node.children) attachParsedExpressions(child, analyzer, loopScope)
      // Loops also hold expression nodes off the main `children` array.
      if (node.childComponent) {
        for (const child of node.childComponent.children) attachParsedExpressions(child, analyzer, loopScope)
      }
      for (const nested of node.nestedComponents ?? []) {
        for (const child of nested.children) attachParsedExpressions(child, analyzer, loopScope)
      }
      for (const seg of node.flatMapCallback?.segments ?? []) {
        if (seg.kind === 'jsx') attachParsedExpressions(seg.ir, analyzer, loopScope)
      }
      // Preamble leaves (array-builder bodies) are nested IR the same way.
      for (const seg of node.preamble?.segments ?? []) {
        if (seg.kind === 'jsx') attachParsedExpressions(seg.ir, analyzer, loopScope)
      }
      break
    }
    case 'conditional':
      attachParsedExpressions(node.whenTrue, analyzer, scope)
      attachParsedExpressions(node.whenFalse, analyzer, scope)
      break
    case 'if-statement':
      attachParsedExpressions(node.consequent, analyzer, scope)
      if (node.alternate) attachParsedExpressions(node.alternate, analyzer, scope)
      break
  }
}

// Parse nested expressions in JSX-valued component props in the enclosing scope.
function attachParsedJsxProps(node: IRNode, analyzer: AnalyzerContext, scope: BindingScope): void {
  if (node.type !== 'component') return
  for (const prop of node.props) {
    if (prop.value.kind !== 'jsx-children') continue
    for (const child of prop.value.children) attachParsedExpressions(child, analyzer, scope)
  }
}

/**
 * Resolve #2753's "mechanism 2" `keyAttr`: the component's own possible
 * render root(s) relay a key value an external caller supplies at runtime
 * (a `data-key` prop / Rust `bf.data_key` field / client `createComponent`
 * key argument) when THIS component is itself invoked as a caller's keyed
 * loop row. Ported, once, from the `element.needsScope` test each of the 10
 * SSR adapters previously applied at EMIT time, on every compile. Resolving
 * it here means every adapter instead reads one IR field.
 *
 * The relay belongs on exactly the elements carrying `needsScope` — the
 * elements that also carry `bf-s`, i.e. this component's rendered root(s).
 * That is the same predicate, evaluated at the same set of elements, as the
 * reference (Hono) adapter applied before #2762, and it matches what the
 * client runtime does for the CSR half of the contract: `renderChild` /
 * `materializeComponent` splice `data-key` onto the rendered markup's FIRST
 * element (component.ts), whatever wrapper nodes stand above it. Where that
 * first element is not one of this component's own (it renders another
 * component or the caller's children first), no element here carries the
 * relay, and the client template renders the key itself on the carriers
 * this pass marks instead (`keyRelayInTemplate`, ir-to-client-js/utils.ts,
 * #4054). A walk
 * that stops at the first non-element node instead of testing `needsScope`
 * throughout answers differently for every component whose root is a
 * `<Ctx.Provider>` — `transformProviderElement` passes `ctx.isRoot` through
 * to its children, so the provider's inner element is a rendered root and
 * gets `needsScope`, but the walk never reaches it (#2753 regression).
 *
 * `needsScope` is `ctx.isRoot` at element-transform time, and `ctx.isRoot`
 * is consumed by the first element/component/scope-comment fragment on the
 * way down, so nothing inside a loop body or a child component's slot
 * children can be true here. Visiting the whole tree therefore costs
 * nothing in reach but cannot go stale the way an enumeration of
 * "`isRoot`-transparent constructs" can.
 *
 * A `needsScopeComment` fragment root (#2732) is handled separately, at
 * `transformFragment` build time (`markDataKeyCarrier`): `ctx.isRoot` can be
 * true for at most one node in a component's whole tree, so that one shape
 * is fully resolved the moment the fragment itself is built and does not
 * need a second, tree-wide pass to find it again. Its children carry
 * `needsScope: false` by construction, so this walk's `n.needsScope` guard
 * naturally skips them without double-marking.
 *
 * The `!keyAttr` guard keeps mechanism 1 (`applyLoopKeyAttr`, an inline
 * `.map()` row root's own concretely-known key expression, resolved during
 * the transform) — strictly more useful than a relay marker — from being
 * overwritten.
 */
function resolveRootKeyAttr(node: IRNode | null): void {
  if (!node) return
  switch (node.type) {
    case 'element':
      if (node.needsScope && !node.keyAttr) node.keyAttr = { name: BF_KEY }
      for (const c of node.children) resolveRootKeyAttr(c)
      return
    case 'fragment':
    case 'component':
    case 'provider':
    case 'loop':
      for (const c of node.children) resolveRootKeyAttr(c)
      return
    case 'async':
      resolveRootKeyAttr(node.fallback)
      for (const c of node.children) resolveRootKeyAttr(c)
      return
    case 'conditional':
      resolveRootKeyAttr(node.whenTrue)
      resolveRootKeyAttr(node.whenFalse)
      return
    case 'if-statement':
      resolveRootKeyAttr(node.consequent)
      resolveRootKeyAttr(node.alternate)
      return
  }
}

/**
 * Lower a component to IR. Pass one `regions` state to every component of a
 * file, so `<Region>` ids are numbered and checked for duplicates per file.
 */
export function jsxToIR(analyzer: AnalyzerContext, regions: RegionIdState = createRegionIdState()): IRNode | null {
  const ctx = createTransformContext(analyzer, regions)
  const root = buildIRRoot(analyzer, ctx)
  if (root) {
    reportRefAttrsAbsentAtSsr(root, ctx)
    // #3910: a dynamic child of <style>/<script>/<textarea>/<title> wears no
    // slot marker (raw text / RCDATA reads no comment).
    lowerRawTextHosts(root, analyzer.errors)
    attachParsedExpressions(root, analyzer)
    // #3934: `childrenRead` is known only once the expressions are parsed.
    refuseChildrenInRawText(root, analyzer.errors)
    // #3166: seed a query/mutation action's `isPending()` / `error()` read
    // where the seed renders like the reference — `action-accessor.ts`'s gate
    // decides which positions, the same gate BF117's refusal-lift reads.
    // Runs on the attached `parsed` trees, so it must follow the attach walk.
    seedActionAccessorReads(root, analyzer.signals)
    resolveRootKeyAttr(root)
    attachSlotReads(root, analyzer)
  }
  return root
}

function buildIRRoot(analyzer: AnalyzerContext, ctx: TransformContext): IRNode | null {
  // If there are conditional returns (if statements with JSX returns),
  // build an if-statement chain instead of a single node
  if (analyzer.conditionalReturns.length > 0) {
    // #2463: a chain whose conditions are ALL reactive (signal/memo reads)
    // is semantically the root ternary, and the IRIfStatement contract
    // ("client JS handles all branches and switches at runtime") demands
    // the same insert() plan the ternary gets. Lower it through the
    // conditional path + synthetic scope wrapper. Gated to chains with no
    // branch-local scope variables — those carry #1409/#1414 machinery
    // (branch consts, branch-scoped signals) that the conditional plan
    // has no seat for, so they stay on the IRIfStatement path; a static
    // or prop-conditioned chain stays there too (its branches cannot
    // change after render without a re-render, so no runtime switch is
    // owed). The eligibility check is analysis-only (no transforms run),
    // so falling through to the statement path never skews slot ids.
    // `exprCallsReactiveGetters` (signal/memo getter CALLS), not
    // `isReactiveExpression`: bare destructured-prop reads also count as
    // "reactive" to the latter, and prop-conditioned chains must stay on
    // the IRIfStatement path — their branches only change on re-render,
    // and converting them would churn every #1401-family emission.
    const allReactiveNoLocals =
      analyzer.jsxReturn != null &&
      analyzer.conditionalReturns.every(cr =>
        cr.scopeVariables.length === 0 &&
        exprCallsReactiveGetters(cr.condition, ctx),
      )
    if (allReactiveNoLocals) {
      const chain = buildIfStatementChain(analyzer, ctx, { asConditional: true })
      if (!chain) return null
      // Degenerate transforms can fall a link back to statement mode; the
      // wrapper is owed only to a conditional root (the ternary shape).
      return chain.type === 'conditional' ? wrapInScopeElement(chain) : chain
    }
    return buildIfStatementChain(analyzer, ctx)
  }

  if (!analyzer.jsxReturn) return null

  const nullGuards = returnNullGuards.get(analyzer)
  if (nullGuards) return buildNullGuardRoot(analyzer.jsxReturn, nullGuards, ctx)

  const jsxReturn = analyzer.jsxReturn

  // Direct JSX return — the IR root is an `IRElement` / `IRFragment` that
  // already carries its own scope anchor (unless it's a Provider-only root,
  // which needs the synthetic-wrapper fallback below).
  if (
    ts.isJsxElement(jsxReturn) ||
    ts.isJsxSelfClosingElement(jsxReturn) ||
    ts.isJsxFragment(jsxReturn)
  ) {
    const ir = transformNode(jsxReturn, ctx)

    // Auto-generate scope wrapper for provider-only roots that lack a scope
    // element. When a component returns only a Provider wrapping children
    // (no native HTML element), `findScope()` would return null during
    // hydration. Wrapping in a synthetic `<div style="display:contents">`
    // provides the necessary bf-s anchor.
    if (ir && needsScopeWrapper(ir)) {
      return wrapInScopeElement(ir)
    }

    return ir
  }

  // Non-JSX-direct return — delegate to the `transformJsxExpression` core
  // (#971) and wrap in a synthetic scope element. This single path covers
  // `ConditionalExpression` (#968 — `return cond ? <A/> : <B/>`),
  // `BinaryExpression` with JSX right (`return cond && <A/>`,
  // `return a ?? <A/>`, `return a || <A/>`), and `CallExpression` for
  // `.map` / inline JSX helper (`return items.map(n => <li/>)`). If the
  // dispatcher returns `null` (scalar or forbidden kind), the component
  // produces no IR — same as the pre-refactor "return 42" path.
  //
  // `ctx.isRoot` is cleared because the synthetic wrapper carries the
  // scope; the inner IR must not double-mark a nested element as root.
  ctx.isRoot = false
  const ir = transformJsxExpression(jsxReturn, ctx)
  if (ir === null) {
    // BF027 (#2720): a bare identifier at return position that names a
    // local `const`/`let` PROVEN to hold JSX (`jsxConstants` — pure JSX
    // literal; `inlineableJsxConsts` — a JSX-shaped ternary/`&&`/`||`/`??`)
    // is the "returned JSX through a local variable" shape. Return position
    // deliberately does not resolve identifiers the way JSX-child position
    // does (see the #547/#1409 inlining above), so the scalar-leaf fallback
    // would otherwise drop this component with zero files and zero
    // diagnostics. Scoped to identifiers already proven JSX-holding by
    // those two maps so an ordinary non-JSX return (`return 42`, `return
    // someHelperResult`) — including from a PascalCase-but-not-a-component
    // export the analyzer's syntactic component detector still matches —
    // stays silent exactly as before.
    if (
      ts.isIdentifier(jsxReturn) &&
      (analyzer.jsxConstants.has(jsxReturn.text) || analyzer.inlineableJsxConsts.has(jsxReturn.text))
    ) {
      analyzer.errors.push(createError(
        ErrorCodes.RETURN_VALUE_NOT_JSX,
        getSourceLocation(jsxReturn, analyzer.sourceFile, analyzer.filePath),
        {
          message:
            `Component '${analyzer.componentName ?? '(unknown)'}' return value is not recognized ` +
            `as JSX — return the JSX expression directly instead of binding it to a local variable ` +
            `first (\`return ${jsxReturn.text}\` after \`const ${jsxReturn.text} = <jsx/>\` is not ` +
            `resolved at return position).`,
        },
      ))
    }
    return null
  }
  return wrapInScopeElement(ir)
}

// =============================================================================
// Auto Scope Wrapper
// =============================================================================

/**
 * Check if the IR root needs a synthetic scope wrapper.
 * Returns true when the root contains a provider with children but has no scope element,
 * meaning hydration would fail because findScope() returns null.
 * Providers without children (self-closing) don't need wrapping since there are
 * no child components to consume the context.
 */
function needsScopeWrapper(ir: IRNode): boolean {
  return hasProviderWithChildren(ir) && !hasRootScopeElement(ir)
}

/**
 * Check if the IR tree contains a provider with children at or near the root.
 */
function hasProviderWithChildren(ir: IRNode): boolean {
  if (ir.type === 'provider') return ir.children.length > 0
  if (ir.type === 'fragment') {
    return ir.children.some(c => hasProviderWithChildren(c))
  }
  return false
}

/**
 * Check if the IR tree already has a scope element at its root level.
 * Walks through providers since they are transparent wrappers.
 */
function hasRootScopeElement(ir: IRNode): boolean {
  switch (ir.type) {
    case 'element':
      return ir.needsScope
    case 'fragment':
      // Comment-based scope marker counts as having a scope
      if (ir.needsScopeComment) return true
      return ir.children.some(c => c.type === 'element' && (c as IRElement).needsScope)
    case 'provider':
      return ir.children.some(c => hasRootScopeElement(c))
    default:
      return false
  }
}

/**
 * Wrap an IR node in a synthetic <div style="display:contents"> scope element.
 * Used when a component has no native HTML element at its root (e.g., provider-only).
 */
function wrapInScopeElement(node: IRNode): IRElement {
  return {
    type: 'element',
    tag: 'div',
    attrs: [{
      name: 'style',
      value: AttrValueOf.literal('display:contents'),
      loc: node.loc,
    }],
    events: [],
    ref: null,
    children: [node],
    slotId: null,
    needsScope: true,
    scopeWrapper: true,
    loc: node.loc,
  }
}

// =============================================================================
// Node Transformation
// =============================================================================

function transformNode(node: ts.Node, ctx: TransformContext): IRNode | null {
  // JSX Element: <div>...</div>
  if (ts.isJsxElement(node)) {
    return transformJsxElement(node, ctx)
  }

  // Self-closing element: <br />
  if (ts.isJsxSelfClosingElement(node)) {
    return transformSelfClosingElement(node, ctx)
  }

  // Fragment: <>...</>
  if (ts.isJsxFragment(node)) {
    return transformFragment(node, ctx)
  }

  // Text content
  if (ts.isJsxText(node)) {
    return transformText(node, ctx)
  }

  // Expression: {expr}
  if (ts.isJsxExpression(node)) {
    return transformExpression(node, ctx)
  }

  // Top-level ternary return: `return cond ? <A/> : <B/>` (#968).
  // Used when reached via `transformNode(analyzer.jsxReturn, ...)` from
  // buildIfStatementChain. jsxToIR's main path handles the scope wrapper
  // and calls transformConditional directly.
  if (ts.isConditionalExpression(node)) {
    return transformConditional(node, ctx)
  }

  return null
}

// =============================================================================
// JSX Element Transformation
// =============================================================================

/**
 * Map a local JSX tag name to its compile-away built-in (`Async` / `Region`)
 * if it was imported from `@barefootjs/client` (#1915). Recognition is
 * import-scoped — keyed off `imports` metadata, never a bare tag-name match —
 * so a user's own `<Async>` / `<Region>` component does not collide with the
 * built-in, and `import { Async as Boundary }` maps `<Boundary>` to it.
 * Memoized on `ctx`; the import list is fixed for the compile.
 */
function clientBuiltinTags(ctx: TransformContext): Map<string, ClientBuiltinTag> {
  if (ctx._clientBuiltinTags) return ctx._clientBuiltinTags
  const map = new Map<string, ClientBuiltinTag>()
  for (const [local, name] of clientValueImports(ctx)) {
    if (isClientBuiltinName(name)) map.set(local, name)
  }
  ctx._clientBuiltinTags = map
  return map
}

/**
 * Local name → export name of every named VALUE import from
 * `@barefootjs/client` (`import { createEffect as ce }` → `ce` →
 * `createEffect`), from the analyzer's import metadata. The one answer to
 * "is this identifier that client export" for import-scoped recognition — a
 * same-named local declaration never matches. Value imports only: `import
 * type { Async }` / `import { type Async }` bring no value binding into scope
 * (and are never runtime imports) (#1915 review). Memoized on `ctx`; the
 * import list is fixed for the compile.
 */
function clientValueImports(ctx: TransformContext): ReadonlyMap<string, string> {
  if (ctx._clientValueImports) return ctx._clientValueImports
  const map = new Map<string, string>()
  for (const imp of ctx.analyzer.imports) {
    if (imp.source !== CLIENT_BUILTIN_SOURCE || imp.isTypeOnly) continue
    for (const spec of imp.specifiers) {
      if (spec.isDefault || spec.isNamespace || spec.isTypeOnly) continue
      map.set(spec.alias ?? spec.name, spec.name)
    }
  }
  ctx._clientValueImports = map
  return map
}

/**
 * Whether `name` resolves to any in-scope value binding — an import (by its
 * local name), a local function / constant, or an ambient `declare`. Used to
 * keep the BF054 "import the built-in" diagnostic from firing when the author
 * legitimately has their own `<Async>` / `<Region>` binding.
 */
function isNameBound(ctx: TransformContext, name: string): boolean {
  const a = ctx.analyzer
  if (a.ambientGlobals.has(name)) return true
  if (a.localFunctions.some(f => f.name === name)) return true
  if (a.localConstants.some(c => c.name === name)) return true
  for (const imp of a.imports) {
    // Type-only imports create a type binding, not a value one — they can't
    // back a JSX value tag, so they must not suppress BF054. Applies to both
    // `import type { ... }` and per-specifier `import { type X }` (#1915 review).
    if (imp.isTypeOnly) continue
    for (const spec of imp.specifiers) {
      if (spec.isTypeOnly) continue
      if ((spec.alias ?? spec.name) === name) return true
    }
  }
  return false
}

function reportBuiltinNotImported(
  ctx: TransformContext,
  node: ts.Node,
  tagName: ClientBuiltinTag,
): void {
  ctx.analyzer.errors.push(
    createError(
      ErrorCodes.BUILTIN_REQUIRES_IMPORT,
      getSourceLocation(node, ctx.sourceFile, ctx.filePath),
      {
        severity: 'error',
        message: `<${tagName}> must be imported from '${CLIENT_BUILTIN_SOURCE}' to be recognised as a compiler built-in.`,
        suggestion: {
          message: `Add: import { ${tagName} } from '${CLIENT_BUILTIN_SOURCE}'`,
        },
      },
    ),
  )
}

/**
 * Dispatch a built-in JSX tag (`Async` / `Region`) when import-scoped
 * recognition matches, or emit BF054 when the bare built-in name is used
 * without the import and without any other in-scope binding. Returns the
 * lowered IR node, or `null` to fall through to normal component handling.
 */
function dispatchClientBuiltin(
  tagName: string,
  ctx: TransformContext,
  diagNode: ts.Node,
  transformAsync: () => IRNode,
  transformRegion: () => IRNode,
): IRNode | null {
  const builtin = clientBuiltinTags(ctx).get(tagName)
  if (builtin === 'Async') return transformAsync()
  if (builtin === 'Region') return transformRegion()
  if (isClientBuiltinName(tagName) && !isNameBound(ctx, tagName)) {
    reportBuiltinNotImported(ctx, diagNode, tagName)
  }
  return null
}

function transformJsxElement(
  node: ts.JsxElement,
  ctx: TransformContext
): IRNode {
  const tagName = node.openingElement.tagName.getText(ctx.sourceFile)

  // Detect Context.Provider pattern: X.Provider
  if (tagName.endsWith('.Provider') && /^[A-Z]/.test(tagName)) {
    return transformProviderElement(node, ctx, tagName)
  }

  // Detect compile-away built-ins (`<Async>` / `<Region>`), recognised by
  // their `@barefootjs/client` import rather than by tag name (#1915).
  const builtin = dispatchClientBuiltin(
    tagName,
    ctx,
    node.openingElement,
    () => transformAsyncElement(node, ctx),
    () => transformRegionElement(node, ctx),
  )
  if (builtin) return builtin

  const isComponent = /^[A-Z]/.test(tagName)

  if (isComponent) {
    const resolved = resolveMemberExpressionTag(node.openingElement.tagName, ctx)
    return transformComponentElement(node, ctx, resolved ?? tagName)
  }

  return transformHtmlElement(node, ctx, tagName)
}

/**
 * SSR projection of a controlled form-control `value` (#2464 / #2465).
 *
 * `value` is not an attribute on `<textarea>` (its initial value is its
 * element content) and not an attribute on `<select>` (the selection is
 * `selected` on the matching `<option>`). Emitting it verbatim ships
 * invalid HTML that browsers ignore, so no-JS and pre-hydration users see
 * an empty textarea / the wrong option until the client `.value` effect
 * snaps it.
 *
 * Lowering (shared IR, so every adapter inherits it):
 *  - the `value` attr is marked `clientOnly` — SSR skips it, the existing
 *    hydrate-time `.value` property binding is unchanged;
 *  - `<textarea>` with no children gains a NON-reactive expression child
 *    (the initial value as element content — updates keep flowing through
 *    the `.value` effect, deliberately not a live text slot);
 *  - `<select>` distributes `selected={(value) === optValue}` onto each
 *    `<option>` (incl. under `<optgroup>`/fragments, and under a `.map()`
 *    loop body) — the exact per-option comparison shape the
 *    `select-option-selected` fixture already proves across every adapter.
 *    A literal `optValue` (e.g. `value="banana"`) compares by
 *    `codeSafeStringLiteral`; an expression `optValue` (a static dynamic value, or
 *    a loop row reading its item — e.g. `value={o.id}`) compares against
 *    the expression text directly. For a loop row this makes `selected` an
 *    ordinary per-item reactive attribute like any other (`o.id`, the row's
 *    text) — it rides the SAME loop-plan machinery
 *    (`collectLoopChildReactiveAttrs` → `emitAttrUpdate`, which special-cases
 *    `selected` as a boolean DOM PROPERTY write, not just an HTML attribute)
 *    that already reruns per row on item change and per outer-signal change,
 *    so selectedness is recomputed instead of staying attached to whichever
 *    physical `<option>` a reorder happened to rewrite in place (#2466).
 */
function lowerFormControlValueSsr(
  tagName: string,
  attrs: IRAttribute[],
  children: IRNode[],
): void {
  if (tagName !== 'textarea' && tagName !== 'select') return
  const valueAttr = attrs.find(a => a.name === 'value')
  if (!valueAttr || valueAttr.clientOnly || valueAttr.value.kind !== 'expression') return
  const { expr, templateExpr } = valueAttr.value

  valueAttr.clientOnly = true
  valueAttr.formValueLowered = true

  if (tagName === 'textarea') {
    if (children.length > 0) return
    // A plain text child: SSR engines escape text children natively, and
    // the client builders escape every child-position value by default
    // (`ir-to-client-js/safe-html.ts`, #2795) — nothing to mark here.
    children.push({
      type: 'expression',
      expr,
      templateExpr,
      typeInfo: null,
      reactive: false,
      slotId: null,
      loc: valueAttr.loc,
      origin: { phase: 'ssr', scope: 'template', effect: 'pure' },
    })
    return
  }

  const selectedForLiteral = (optValue: string): ExpressionAttr =>
    AttrValueOf.expression(
      `(${expr}) === ${codeSafeStringLiteral(optValue)}`,
      templateExpr !== undefined
        ? { templateExpr: `(${templateExpr}) === ${codeSafeStringLiteral(optValue)}` }
        : undefined,
    )
  // An expression-valued `option value` — the shape every `.map()` loop row
  // uses (`value={o.id}`) since the whole point of the loop is a per-item
  // value. Compares the controlled value directly against the option's own
  // value EXPRESSION TEXT (never JSON-stringified — it is JS, not a string
  // literal). Inside a loop row this expression reads both the row item
  // (`o.id`) and the outer controlled signal (`expr`, e.g. `val()`), which
  // is exactly the "reads both" shape `collectLoopChildReactiveAttrs` /
  // `classifyLazyBinding` already know how to place into both `applyItem`
  // (row changed) and `applyOuter` (controlled value changed) — no new loop
  // machinery, just one more per-row reactive attribute (#2466).
  const selectedForExpr = (optExpr: string, optTemplateExpr: string | undefined): ExpressionAttr =>
    AttrValueOf.expression(
      `(${expr}) === (${optExpr})`,
      templateExpr !== undefined || optTemplateExpr !== undefined
        ? { templateExpr: `(${templateExpr ?? expr}) === (${optTemplateExpr ?? optExpr})` }
        : undefined,
    )
  // #2758: a bound value outside the option set makes SSR and hydration
  // disagree about what "no match" means. SSR (below) never marks any
  // `<option>` `selected`, so the browser falls back to its own default —
  // the FIRST option. Hydration's controlled-value effect then assigns
  // `select.value` directly (`emitValueUpdateStatements` in
  // `ir-to-client-js/emit-reactive.ts`), and a value matching no option
  // yields `selectedIndex = -1` (nothing selected). So the page renders
  // showing the first option, and the moment hydration runs the selection
  // visibly disappears.
  //
  // Resolution: treat the client's reading as correct ("no match" means no
  // selection) and make SSR able to express it. When every `<option>` here
  // is statically enumerable (no `.map()` loop, no conditional/component/
  // slot child, no author-supplied `selected`), collect each option's match
  // condition and, for a single-selection `<select>` (not `multiple`, not
  // `size` > 1 — a list-box already shows no implicit default, so SSR and
  // hydration already agree there), inject a hidden `disabled` placeholder
  // option whose own `selected` is the negation of every real option's
  // condition ORed together. It is only ever actually selected when nothing
  // else matched, so it changes nothing for the common case where the value
  // does match an option.
  //
  // Bails (leaves prior behaviour) whenever the option set isn't fully
  // statically known — a `.map()`-rendered list has an unknown number of
  // rows at compile time, so there is no finite OR to negate.
  const matchConditions: ExpressionAttr[] = []
  let optionSetIsDynamic = false

  const distribute = (nodes: IRNode[]): void => {
    for (const n of nodes) {
      if (n.type === 'text') continue
      if (n.type === 'element' && n.tag === 'option') {
        if (n.attrs.some(a => a.name === 'selected')) {
          optionSetIsDynamic = true
          continue
        }
        const optValue = n.attrs.find(a => a.name === 'value')
        if (!optValue) {
          // No `value` attr: the browser falls back to the option's text
          // content as its implicit value, which this pass can't compare
          // against without re-deriving that text — bail rather than
          // silently dropping this option out of the "no match" OR.
          optionSetIsDynamic = true
          continue
        }
        if (optValue.value.kind === 'literal') {
          const selected = selectedForLiteral(optValue.value.value)
          n.attrs.push({ name: 'selected', value: selected, loc: n.loc })
          matchConditions.push(selected)
        } else if (optValue.value.kind === 'expression') {
          const selected = selectedForExpr(optValue.value.expr, optValue.value.templateExpr)
          n.attrs.push({ name: 'selected', value: selected, loc: n.loc })
          matchConditions.push(selected)
        } else {
          // A `value` shape neither builder above can compare (e.g. a
          // structured `template` part) — same bail, not a silent drop.
          optionSetIsDynamic = true
        }
      } else if (n.type === 'fragment' || (n.type === 'element' && n.tag === 'optgroup')) {
        distribute(n.children)
      } else if (n.type === 'loop') {
        // A `.map()`-rendered option list still needs its per-row `selected`
        // distributed (#2466, preserved below) — but its row count is
        // unknown at compile time, so it can't feed the "no match" OR.
        optionSetIsDynamic = true
        distribute(n.children)
      } else {
        // Conditionals/if-statements, components, slots — an option here
        // may or may not exist at runtime, so the option set can't be
        // exhaustively enumerated at compile time.
        optionSetIsDynamic = true
      }
    }
  }
  distribute(children)

  if (optionSetIsDynamic || matchConditions.length === 0) return
  if (isMultiSelection(attrs)) return

  const orExpr = matchConditions.map(c => `(${c.expr})`).join(' || ')
  const orTemplateExpr = matchConditions.some(c => c.templateExpr !== undefined)
    ? matchConditions.map(c => `(${c.templateExpr ?? c.expr})`).join(' || ')
    : undefined

  children.unshift({
    type: 'element',
    tag: 'option',
    attrs: [
      { name: 'value', value: AttrValueOf.literal(''), loc: valueAttr.loc },
      { name: 'disabled', value: AttrValueOf.booleanAttr(), loc: valueAttr.loc },
      { name: 'hidden', value: AttrValueOf.booleanAttr(), loc: valueAttr.loc },
      {
        name: 'selected',
        value: AttrValueOf.expression(
          `!(${orExpr})`,
          orTemplateExpr !== undefined ? { templateExpr: `!(${orTemplateExpr})` } : undefined,
        ),
        loc: valueAttr.loc,
      },
    ],
    events: [],
    ref: null,
    children: [],
    slotId: null,
    needsScope: false,
    loc: valueAttr.loc,
  })
}

/** `<select multiple>` or `size` > 1: a list box has no implicit default
 *  selection, so SSR (no option `selected`) and hydration (`selectedIndex`
 *  left at whatever it was) already agree without a placeholder option. */
function isMultiSelection(attrs: IRAttribute[]): boolean {
  if (attrs.some(a => a.name === 'multiple')) return true
  const sizeAttr = attrs.find(a => a.name === 'size')
  return sizeAttr?.value.kind === 'literal' && Number(sizeAttr.value.value) > 1
}

// Assigning these loads the resource again even when the value is unchanged.
// The client runtime keeps its own copy of both lists (`apply-rest-attrs.ts`).
const RELOADING_ATTRS = new Set(['src', 'srcdoc', 'data'])
const NAVIGATING_TAGS = new Set(['iframe', 'object', 'embed'])

/**
 * Set `skipSameValueWrite` on an element's reloading attributes (#4209), only
 * where nothing on it can be waiting for the reload: a load/error handler or a
 * `ref` may have missed the first load, and a spread may carry either.
 */
function markSameValueSkips(tagName: string, attrs: IRAttribute[], events: IREvent[], ref: unknown): void {
  if (!NAVIGATING_TAGS.has(tagName) || mayAwaitLoad(events, ref)) return
  if (attrs.some(a => a.value.kind === 'spread')) return
  for (const attr of attrs) {
    if (RELOADING_ATTRS.has(attr.name.toLowerCase())) attr.skipSameValueWrite = true
  }
}

function transformHtmlElement(
  node: ts.JsxElement,
  ctx: TransformContext,
  tagName: string
): IRElement {
  const { attrs, events, ref, ssrPortalOwnerScope } = processAttributes(
    node.openingElement.attributes,
    ctx
  )
  markSameValueSkips(tagName, attrs, events, ref)

  // Save isRoot BEFORE processing children (children will set it to false)
  const needsScope = ctx.isRoot
  ctx.isRoot = false

  const children = transformChildren(node.children, ctx)
  lowerFormControlValueSsr(tagName, attrs, children)

  // Determine if this element needs a slot ID
  // Elements need slotIds if they have: events, dynamic children, reactive attributes, or refs
  const needsSlot = events.length > 0 || hasDynamicContent(children) || hasReactiveAttributes(attrs, ctx) || ref !== null || forwardsCallerRestProps(attrs, ctx)
  const slotId = needsSlot ? generateSlotId(ctx) : null

  // Propagate slotId to loop children (they need to use parent's marker)
  // This includes loops nested in fragments
  if (slotId) {
    propagateSlotIdToLoops(children, slotId)
  }

  return {
    type: 'element',
    tag: tagName,
    attrs,
    events,
    ref,
    children,
    slotId,
    needsScope,
    ...(ssrPortalOwnerScope && { ssrPortalOwnerScope }),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function transformSelfClosingElement(
  node: ts.JsxSelfClosingElement,
  ctx: TransformContext
): IRNode {
  const tagName = node.tagName.getText(ctx.sourceFile)

  // Detect Context.Provider pattern: <X.Provider ... />
  if (tagName.endsWith('.Provider') && /^[A-Z]/.test(tagName)) {
    return transformSelfClosingProviderElement(node, ctx, tagName)
  }

  // Detect compile-away built-ins (`<Async />` / `<Region />`), recognised by
  // their `@barefootjs/client` import rather than by tag name (#1915).
  const builtin = dispatchClientBuiltin(
    tagName,
    ctx,
    node,
    () => transformSelfClosingAsyncElement(node, ctx),
    () => transformSelfClosingRegionElement(node, ctx),
  )
  if (builtin) return builtin

  const isComponent = /^[A-Z]/.test(tagName)

  if (isComponent) {
    const resolved = resolveMemberExpressionTag(node.tagName, ctx)
    return transformSelfClosingComponent(node, ctx, resolved ?? tagName)
  }

  const { attrs, events, ref, ssrPortalOwnerScope } = processAttributes(node.attributes, ctx)
  markSameValueSkips(tagName, attrs, events, ref)
  const selfClosingChildren: IRNode[] = []
  lowerFormControlValueSsr(tagName, attrs, selfClosingChildren)

  // Elements need slotIds if they have events, reactive attributes, or refs
  const needsSlot = events.length > 0 || hasReactiveAttributes(attrs, ctx) || ref !== null || forwardsCallerRestProps(attrs, ctx)
  const slotId = needsSlot ? generateSlotId(ctx) : null

  const needsScope = ctx.isRoot
  ctx.isRoot = false

  return {
    type: 'element',
    tag: tagName,
    attrs,
    events,
    ref,
    children: selfClosingChildren,
    slotId,
    needsScope,
    ...(ssrPortalOwnerScope && { ssrPortalOwnerScope }),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

// =============================================================================
// Provider Transformation
// =============================================================================

function reportMissingRequiredProp(
  ctx: TransformContext,
  node: ts.Node,
  tagName: string,
  propName: string,
): void {
  ctx.analyzer.errors.push(
    createError(
      ErrorCodes.COMPONENT_REQUIRED_PROP_MISSING,
      getSourceLocation(node, ctx.sourceFile, ctx.filePath),
      { message: `<${tagName}> requires a '${propName}' prop` },
    ),
  )
}

// Stub returned in place of an invalid built-in (Provider/Async). compileJSX
// still emits files when the IR root is non-null, so the BF046 diagnostic in
// `analyzer.errors` is the source of truth — consumers must check
// `result.errors` and fail on `severity:'error'`.
//
// Children are computed lazily so we can clear `ctx.isRoot` before the walk:
// otherwise `isRoot` would leak into only the first child, leaving the
// fragment without `needsScopeComment` and the rest of the children
// unscoped.
//
// `needsScopeComment` is suppressed for an empty stub (e.g. self-closing
// `<Async />`) — a bare bf-scope comment with no element sibling makes the
// runtime fall back to `comment.parentElement` as the proxy scope, hydrating
// the broken component against its parent container.
function stubFragment(
  ctx: TransformContext,
  node: ts.Node,
  computeChildren: () => IRNode[],
): IRFragment {
  const isFragmentRoot = ctx.isRoot
  ctx.isRoot = false
  const children = computeChildren()
  return {
    type: 'fragment',
    children,
    needsScopeComment: (isFragmentRoot && children.length > 0) || undefined,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function providerCallbackKeys(value: IRProp, contextName: string, ctx: TransformContext): string[] | undefined {
  if (value.value.kind !== 'expression') return undefined
  const callbacks = contextCallbackKeys(contextName, ctx.analyzer, ctx.scope)
  return callbacks.size ? [...callbacks] : undefined
}

function transformProviderElement(
  node: ts.JsxElement,
  ctx: TransformContext,
  tagName: string
): IRProvider | IRFragment {
  const contextName = tagName.slice(0, -'.Provider'.length)
  const props = processComponentProps(node.openingElement.attributes, ctx)
  const valueProp = props.find(p => p.name === 'value')

  if (!valueProp) {
    reportMissingRequiredProp(ctx, node.openingElement, tagName, 'value')
    return stubFragment(ctx, node, () => transformChildren(node.children, ctx))
  }

  const children = transformChildren(node.children, ctx)

  return {
    type: 'provider',
    contextName,
    callbackKeys: providerCallbackKeys(valueProp, contextName, ctx),
    valueProp,
    children,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function transformSelfClosingProviderElement(
  node: ts.JsxSelfClosingElement,
  ctx: TransformContext,
  tagName: string
): IRProvider | IRFragment {
  const contextName = tagName.slice(0, -'.Provider'.length)
  const props = processComponentProps(node.attributes, ctx)
  const valueProp = props.find(p => p.name === 'value')

  if (!valueProp) {
    reportMissingRequiredProp(ctx, node, tagName, 'value')
    return stubFragment(ctx, node, () => [])
  }

  return {
    type: 'provider',
    contextName,
    callbackKeys: providerCallbackKeys(valueProp, contextName, ctx),
    valueProp,
    children: [],
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

// =============================================================================
// Async Streaming Boundary Transformation
// =============================================================================

function transformAsyncElement(
  node: ts.JsxElement,
  ctx: TransformContext
): IRNode {
  const props = processComponentProps(node.openingElement.attributes, ctx)
  const fallbackProp = props.find(p => p.name === 'fallback')

  if (!fallbackProp) {
    reportMissingRequiredProp(ctx, node.openingElement, 'Async', 'fallback')
    return stubFragment(ctx, node, () => transformChildren(node.children, ctx))
  }

  // Parse the fallback JSX expression into an IR node
  const fallbackNode = parseFallbackProp(fallbackProp, ctx, node)

  const children = transformChildren(node.children, ctx)
  const id = `a${ctx.asyncIdCounter++}`

  return {
    type: 'async',
    id,
    fallback: fallbackNode,
    children,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

/**
 * Parse the fallback prop's JSX expression into an IR node.
 * The fallback is typically a JSX element: fallback={<Skeleton />}
 */
function parseFallbackProp(
  prop: IRProp,
  ctx: TransformContext,
  parentNode: ts.Node
): IRNode {
  // The JSX-as-prop case is now structurally captured by processComponentProps
  // as a `jsx-children` AttrValue variant — pluck the IR node directly.
  if (prop.value.kind === 'jsx-children' && prop.value.children.length > 0) {
    return prop.value.children[0]
  }

  // Fallback to a text node with the prop value's string form
  return {
    type: 'text',
    value: prop.value.kind === 'literal' ? prop.value.value : prop.value.kind === 'expression' ? prop.value.expr : '',
    loc: getSourceLocation(parentNode, ctx.sourceFile, ctx.filePath),
  }
}

function transformSelfClosingAsyncElement(
  node: ts.JsxSelfClosingElement,
  ctx: TransformContext
): IRNode {
  const props = processComponentProps(node.attributes, ctx)
  const fallbackProp = props.find(p => p.name === 'fallback')

  if (!fallbackProp) {
    reportMissingRequiredProp(ctx, node, 'Async', 'fallback')
    return stubFragment(ctx, node, () => [])
  }

  // The JSX-as-prop case is structurally captured by processComponentProps
  // as a `jsx-children` AttrValue variant — pluck the IR node directly.
  let fallbackNode: IRNode
  if (fallbackProp.value.kind === 'jsx-children' && fallbackProp.value.children.length > 0) {
    fallbackNode = fallbackProp.value.children[0]
  } else {
    fallbackNode = {
      type: 'text',
      value: fallbackProp.value.kind === 'literal'
        ? fallbackProp.value.value
        : fallbackProp.value.kind === 'expression'
          ? fallbackProp.value.expr
          : '',
      loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    }
  }

  const id = `a${ctx.asyncIdCounter++}`

  return {
    type: 'async',
    id,
    fallback: fallbackNode,
    children: [],
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

/**
 * Lower `<Region>{children}</Region>` to a plain wrapper element carrying the
 * `bf-region` marker (spec/router.md "Regions"). The id is deterministic —
 * `<file scope>:<index>` — so a layout that compiles to one shared partial
 * emits the *same* id across every page that composes it, which is what the
 * client router matches on. An explicit `id="…"` (a string literal) is used
 * instead. `<Region asChild>` puts the marker on its single element child
 * rather than a wrapper `<div>`. `<Region>` is recognised by its
 * `@barefootjs/client` import (import-scoped, not a bare tag-name match —
 * #1915). Any other prop, or a child `asChild` cannot mark, is BF028.
 */
interface RegionProps {
  id: string | null
  asChild: boolean
}

function reportRegion(ctx: TransformContext, node: ts.Node, message: string, suggestion: string): void {
  ctx.analyzer.errors.push(
    createError(ErrorCodes.INVALID_REGION_USAGE, getSourceLocation(node, ctx.sourceFile, ctx.filePath), {
      severity: 'error',
      message,
      suggestion: { message: suggestion },
    }),
  )
}

/** A static string from an attribute initializer: `id="x"` or `id={'x'}`. */
function staticAttrString(init: ts.JsxAttributeValue | undefined): string | null {
  if (!init) return null
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression) {
    const e = init.expression
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text
  }
  return null
}

/** `asChild`, `asChild={true}` → true; `asChild={false}` → false; anything else → null. */
function staticAttrBoolean(init: ts.JsxAttributeValue | undefined): boolean | null {
  if (!init) return true
  if (!ts.isJsxExpression(init) || !init.expression) return null
  if (init.expression.kind === ts.SyntaxKind.TrueKeyword) return true
  if (init.expression.kind === ts.SyntaxKind.FalseKeyword) return false
  return null
}

function readRegionProp(attr: ts.JsxAttribute, props: RegionProps, ctx: TransformContext): void {
  const name = attr.name.getText(ctx.sourceFile)
  if (name === 'id') {
    const id = staticAttrString(attr.initializer)
    if (id === null) {
      reportRegion(ctx, attr, '<Region> id must be a string literal.', 'Write the id as a literal, e.g. id="nav".')
    } else if (!isValidRegionId(id)) {
      reportRegion(ctx, attr, `<Region> id "${id}" may only contain letters, digits, '_', '.', ':' and '-'.`,
        'Use an id made of letters, digits, _ . : -.')
    } else {
      props.id = id
    }
    return
  }
  if (name === 'asChild') {
    const value = staticAttrBoolean(attr.initializer)
    if (value === null) {
      reportRegion(ctx, attr, '<Region> asChild must be a literal true or false.', 'Write asChild or asChild={false}.')
    } else {
      props.asChild = value
    }
    return
  }
  reportRegion(ctx, attr, `<Region> does not take a "${name}" prop.`, '<Region> takes only id and asChild; put other attributes on an element inside it.')
}

function readRegionProps(attrs: ts.JsxAttributes, ctx: TransformContext): RegionProps {
  const props: RegionProps = { id: null, asChild: false }
  for (const attr of attrs.properties) {
    if (ts.isJsxAttribute(attr)) {
      readRegionProp(attr, props, ctx)
    } else {
      reportRegion(ctx, attr, '<Region> does not take spread props.', '<Region> takes only id and asChild, written as literals.')
    }
  }
  return props
}

/** The region id: the explicit one, else `<file scope>:<index>`. The index advances either way. */
function regionId(node: ts.Node, props: RegionProps, ctx: TransformContext): string {
  const derived = `${ctx.regions.fileScope ?? computeFileScope(ctx.filePath)}:${ctx.regions.counter++}`
  const id = props.id ?? derived
  if (ctx.regions.ids.has(id)) {
    reportRegion(ctx, node, `Two <Region>s in this file have the id "${id}".`,
      'Give each <Region> a distinct id: the router matches regions by id.')
  }
  ctx.regions.ids.add(id)
  return id
}

/** `<Region asChild>`: the single element child, marked as the region. */
function regionOnChild(node: ts.JsxElement, id: string, ctx: TransformContext): IRElement | null {
  // `transformChildren` already drops JSX formatting whitespace; any text left
  // (an `&nbsp;`, a `{' '}`) renders, so it counts as a child.
  const kids = transformChildren(node.children, ctx)
  const only = kids[0]
  if (kids.length === 1 && only.type === 'element' && only.regionId === undefined) {
    return { ...only, regionId: id }
  }
  reportRegion(ctx, node, '<Region asChild> needs exactly one HTML element child (not a component, an expression or text).',
    'Wrap the content in one element, or drop asChild to get a wrapper <div>.')
  return null
}

function regionWrapper(node: ts.Node, id: string, children: (ctx: TransformContext) => IRNode[], ctx: TransformContext): IRElement {
  // Mirror transformHtmlElement's isRoot bookkeeping so the region's children
  // are not mistaken for component roots.
  const needsScope = ctx.isRoot
  ctx.isRoot = false

  return {
    type: 'element',
    tag: 'div',
    attrs: [],
    events: [],
    ref: null,
    children: children(ctx),
    slotId: null,
    needsScope,
    regionId: id,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function transformRegionElement(
  node: ts.JsxElement,
  ctx: TransformContext
): IRElement {
  const props = readRegionProps(node.openingElement.attributes, ctx)
  const id = regionId(node, props, ctx)
  if (props.asChild) {
    const marked = regionOnChild(node, id, ctx)
    if (marked) return marked
    return regionWrapper(node, id, () => [], ctx)
  }
  return regionWrapper(node, id, c => transformChildren(node.children, c), ctx)
}

function transformSelfClosingRegionElement(
  node: ts.JsxSelfClosingElement,
  ctx: TransformContext
): IRElement {
  const props = readRegionProps(node.attributes, ctx)
  const id = regionId(node, props, ctx)
  if (props.asChild) {
    reportRegion(ctx, node, '<Region asChild> needs exactly one HTML element child (not a component, an expression or text).',
      'Wrap the content in one element, or drop asChild to get a wrapper <div>.')
  }
  return regionWrapper(node, id, () => [], ctx)
}

// =============================================================================
// Component Transformation
// =============================================================================

function transformComponentElement(
  node: ts.JsxElement,
  ctx: TransformContext,
  name: string
): IRComponent {
  const props = processComponentProps(node.openingElement.attributes, ctx)

  // Consume isRoot so it doesn't leak into slot children.
  // Components don't have needsScope; the adapter handles scope placement
  // for root components via isRootOfClientComponent / __instanceId.
  ctx.isRoot = false

  // Mark children as parent-owned so their slot IDs get the ^ prefix.
  // Elements passed as children to a component are owned by the parent scope,
  // not the child component's scope. The ^ prefix tells the runtime to search
  // all descendants (ignoring scope boundaries) when looking up these elements.
  const prevInsideComponentChildren = ctx.insideComponentChildren
  ctx.insideComponentChildren = true
  const children = transformChildren(node.children, ctx)
  ctx.insideComponentChildren = prevInsideComponentChildren

  // Always assign slotId to child components.
  // Even if no reactive props are passed from parent, the child may have internal state
  // (createSignal, createMemo) that requires hydration via findScope().
  // Component slot IDs never get ^ prefix (forComponent=true).
  // ^ is reserved for native elements owned by the parent but rendered in child scope.
  const slotId = generateSlotId(ctx, true)

  // Propagate slotId to loop children so they use the parent's marker
  propagateSlotIdToLoops(children, slotId)

  return {
    type: 'component',
    name,
    props,
    propsType: null, // Will be resolved later
    children,
    template: name.toLowerCase(),
    slotId,
    ...(isDynamicTagLocal(name, ctx) ? { dynamicTag: true } : {}),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function transformSelfClosingComponent(
  node: ts.JsxSelfClosingElement,
  ctx: TransformContext,
  name: string
): IRComponent {
  const props = processComponentProps(node.attributes, ctx)

  // Consume isRoot so it doesn't leak to subsequent siblings.
  // See transformComponentElement for details.
  ctx.isRoot = false

  // Always assign slotId to child components.
  // Even if no reactive props are passed from parent, the child may have internal state
  // (createSignal, createMemo) that requires hydration via findScope().
  // Component slot IDs never get ^ prefix (forComponent=true).
  const slotId = generateSlotId(ctx, true)

  return {
    type: 'component',
    name,
    props,
    propsType: null,
    children: [],
    template: name.toLowerCase(),
    slotId,
    ...(isDynamicTagLocal(name, ctx) ? { dynamicTag: true } : {}),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

// =============================================================================
// Fragment Transformation
// =============================================================================

/**
 * Check if a fragment is "transparent" (just passes through children).
 * Pattern: <>{children}</>, <>{props.children}</>, or the children prop
 * through another binding (`<>{kids}</>` for `{ children: kids }`).
 * Transparent fragments don't need scope markers on their children.
 */
function isTransparentFragment(
  node: ts.JsxFragment,
  ctx: TransformContext
): boolean {
  // Filter out whitespace-only text nodes
  const children = node.children.filter(child => {
    if (ts.isJsxText(child)) {
      return cleanJsxWhitespace(child.text) !== ''
    }
    return true
  })

  // Must have exactly one child
  if (children.length !== 1) return false

  const child = children[0]

  // Child must be a JSX expression
  if (!ts.isJsxExpression(child)) return false
  if (!child.expression) return false

  // A bare read of the component's own children prop, through whichever
  // binding reads it (`childrenReadOf`, #3572): the same answer the
  // expression node itself gets.
  const parsed = parseExpression(child.expression.getText(ctx.sourceFile).trim())
  return childrenReadOf(parsed, ctx.analyzer, ctx.scope) === 'bare'
}

// #1335: a fragment-wrapped jsx-children prop value lands as
// `IRFragment{ needsScopeComment: true, children: [IRElement{ needsScope: false }] }`
// because `transformFragment` runs while `ctx.isRoot` is still true at the
// processComponentProps call site. The comment-based scope marker is
// meaningful only at the component-render root; for a hoisted-children
// prop the inner element must instead participate in #1320's
// `bf-s="__BF_PARENT_SCOPE__"` placeholder path. Unwrap the single-element
// case here so the IR shape mirrors the bare-element form. Multi-element
// fragments stay unchanged (out of scope per #1335) — the comment-marker
// approach in direction 2 is the follow-up.
function unwrapHoistedFragment(node: IRNode): IRNode {
  if (
    node.type !== 'fragment' ||
    !node.needsScopeComment ||
    node.children.length !== 1
  ) {
    return node
  }
  const only = node.children[0]
  if (only.type !== 'element') return node
  return { ...only, needsScope: true }
}

// #2732: a `needsScopeComment` fragment's five hydration markers move to
// the wrapping comment, but `data-key` needs to stay on an element (see
// `IRElement.keyAttr`'s docstring for why). Mark the first ELEMENT among
// `children` — immutably (`{ ...el, keyAttr: { name: BF_KEY } }`), matching
// the rest of this file's post-hoc IR tagging (e.g. `unwrapHoistedFragment`)
// rather than mutating the child in place. No `value`: this fragment relays
// whatever key its OWN caller supplies at runtime (#2753's "mechanism 2" —
// see `IRElement.keyAttr`), not a locally-known expression.
function markDataKeyCarrier(children: IRNode[]): IRNode[] {
  for (let i = 0; i < children.length; i++) {
    const marked = markCarrierIn(children[i])
    if (!marked) continue
    const out = children.slice()
    out[i] = marked
    return out
  }
  return children
}

/**
 * The marked copy of `node` if this subtree can render an element in first
 * position, or null if it cannot.
 *
 * Descends through a nested `fragment` (no DOM of its own) and through
 * `conditional`, because a fragment whose only top-level
 * child is a ternary or `&&` is still a single-visual-root row —
 * `{done ? <li class="done"/> : <li/>}` renders exactly one `<li>`. A flat
 * `children.findIndex(c => c.type === 'element')` returns -1 there and
 * silently reproduces #2732's own symptom for a shape the fix was supposed
 * to cover.
 *
 * BOTH branches are marked, not just one: they are mutually exclusive at
 * render time, so whichever is taken carries the key, and marking only
 * `whenTrue` would drop it exactly when the condition is false.
 */
function markCarrierIn(node: IRNode): IRNode | null {
  if (node.type === 'element') {
    // Never overwrite an element that already resolved a LOCAL loop key
    // (mechanism 1, `resolveLoopKeyAttr` below) — that can only happen if
    // this same element is simultaneously a `.map()` row root AND this
    // fragment's relay carrier, and the local, concretely-known expression
    // is strictly more useful than the relay marker.
    if ((node as IRElement).keyAttr) return null
    return { ...(node as IRElement), keyAttr: { name: BF_KEY } }
  }
  if (node.type === 'conditional') {
    const cond = node as IRConditional
    const whenTrue = markCarrierIn(cond.whenTrue)
    const whenFalse = markCarrierIn(cond.whenFalse)
    if (!whenTrue && !whenFalse) return null
    return { ...cond, whenTrue: whenTrue ?? cond.whenTrue, whenFalse: whenFalse ?? cond.whenFalse }
  }
  if (node.type === 'fragment') {
    // A fragment nested directly inside the root fragment (`<><><li/></></>`)
    // renders no DOM of its own, so its first element is the row's first
    // element too — the one the CSR runtime stamps the key on
    // (`component.ts`'s `roots.find(isElement)`, #2735).
    const frag = node as IRFragment
    const children = markDataKeyCarrier(frag.children)
    return children === frag.children ? null : { ...frag, children }
  }
  return null
}

function transformFragment(
  node: ts.JsxFragment,
  ctx: TransformContext
): IRFragment {
  // For fragment roots, we need to mark ALL direct element children with needsScope
  // This is because fragments don't render a DOM element, so each child needs the scope marker
  // to enable proper hydration queries across siblings
  const isFragmentRoot = ctx.isRoot

  // Detect transparent fragment (Context Provider pattern)
  const isTransparent = isFragmentRoot && isTransparentFragment(node, ctx)

  // When using comment-based scope, children should NOT get needsScope from ctx.isRoot
  if (isFragmentRoot && !isTransparent) {
    ctx.isRoot = false
  }

  const children = transformChildren(node.children, ctx)

  // Fragment root gets a comment-based scope marker instead of element attributes
  const needsScopeComment = (isFragmentRoot && !isTransparent) || undefined

  return {
    type: 'fragment',
    children: needsScopeComment ? markDataKeyCarrier(children) : children,
    transparent: isTransparent || undefined,
    needsScopeComment,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

// =============================================================================
// Children Transformation
// =============================================================================

function transformChildren(
  children: ts.NodeArray<ts.JsxChild>,
  ctx: TransformContext
): IRNode[] {
  const result: IRNode[] = []

  for (let i = 0; i < children.length; i++) {
    const child = children[i]

    // Skip empty JSX expressions (comments only, no expression content)
    // Note: @client directive is now detected in prefix style within transformExpression()
    if (ts.isJsxExpression(child) && !child.expression) {
      continue
    }

    const transformed = transformNode(child, ctx)
    if (transformed) {
      // `transformText` (the only producer of `type: 'text'` reached from
      // here — a `JsxText` child) already returns `null` for a node the
      // JSX whitespace rule says renders nothing, and keeps a node whose
      // cleaned value is a meaningful single space (`<b>a</b> <i>b</i>`,
      // #3237). Re-checking `.value.trim() === ''` here duplicated that
      // decision with a looser rule that silently discarded exactly that
      // meaningful space — the "one decision, two implementations"
      // pattern CLAUDE.md's Reference Adapter section calls out. Trust
      // the single source of truth instead of re-deciding here.
      result.push(transformed)
    }
  }

  return result
}

// =============================================================================
// Text Transformation
// =============================================================================

/**
 * True for the literals that render NOTHING in JSX child position per
 * JSX semantics: `null`, `undefined`, `true`, `false` — including
 * transparently wrapped spellings (`{(null)}`, `{null as any}`,
 * `{undefined!}`). Deliberately narrow: `0`, `NaN`, and `''` are NOT
 * here (`0` renders "0"; `''` renders empty by stringification), and a
 * dynamic expression that EVALUATES to null is a runtime concern the
 * client runtime / adapters own, not a compile-time fold.
 *
 * `undefined` is an Identifier, not a keyword, and CAN be legally
 * shadowed (`const undefined = 1` — lint-hostile but valid JS); the
 * shadowed binding's VALUE must render, so the identifier only folds
 * when nothing in the binding environment (imports, locals, props,
 * signals, memos, active loop params) binds the name.
 */
function isRenderNothingLiteral(expr: ts.Expression, ctx: TransformContext): boolean {
  let e = expr
  while (
    ts.isParenthesizedExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isSatisfiesExpression(e) ||
    ts.isNonNullExpression(e)
  ) {
    e = e.expression
  }
  return (
    e.kind === ts.SyntaxKind.NullKeyword ||
    e.kind === ts.SyntaxKind.TrueKeyword ||
    e.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(e) &&
      e.text === 'undefined' &&
      !isNameBoundInEnv('undefined', makeBindingEnv(ctx)))
  )
}

function transformText(node: ts.JsxText, ctx: TransformContext): IRText | null {
  // Normalize whitespace the way JSX itself does (TypeScript/Babel/React
  // agree): a text node is split on line breaks, and only whitespace that
  // sits at a line break — the leading run of a non-first line, the
  // trailing run of a non-last line — is trimmed away; empty lines are
  // dropped and the rest are rejoined with a single space. Whitespace
  // that does NOT straddle a line break (interior runs on one line, or
  // the entirety of a single-line text node) is left exactly as written.
  // A naive `\s+` collapse over the whole node (the previous behavior)
  // over-trims: `<div>\n  Light\n</div>` compiled to `" Light "` instead
  // of `"Light"` (#3237).
  const text = cleanJsxWhitespace(node.text)

  // Empty STRING, not empty-after-trim: a single-line text node made
  // entirely of whitespace (no line break) is a meaningful single space
  // in JSX — `<b>a</b> <i>b</i>` — and `cleanJsxWhitespace` already
  // reduces a multi-line, indentation-only node (no line break survives
  // the per-line trim) to `''`. Checking `.trim() === ''` here would
  // discard that meaningful single space too.
  if (text === '') {
    return null
  }

  return {
    type: 'text',
    // JSX decodes character references at parse time (`&copy;` IS the
    // text `©`), so the IR carries the DECODED value — the semantics —
    // and each adapter re-escapes for its own emission context.
    // Decode AFTER whitespace normalization: `&nbsp;` yields U+00A0,
    // which `\s+` would otherwise collapse into a plain space.
    value: decodeEntities(text),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

/**
 * JSX's whitespace-cleanup rule for a text child, as TypeScript, Babel and
 * React all implement it (see e.g. Babel's `cleanJSXElementLiteralChild`):
 *
 *   - Split the raw text on line breaks.
 *   - A tab is treated as a space.
 *   - On every line except the first, strip the leading run of spaces
 *     (it is indentation introduced by the line break, not authored text).
 *   - On every line except the last, strip the trailing run of spaces
 *     (same reasoning, from the other side).
 *   - Drop lines that are empty after that trim.
 *   - Join what's left with a single space.
 *
 * A single-line text node (no line break at all) is both "first" and
 * "last", so neither trim applies and the text passes through untouched —
 * `<b>a</b> <i>b</i>`'s single-space text node, or `const x = 1;  ` inside
 * a `<pre>`, keep their interior whitespace exactly as written.
 */
function cleanJsxWhitespace(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/)
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const isFirstLine = i === 0
    const isLastLine = i === lines.length - 1
    let line = lines[i].replace(/\t/g, ' ')
    if (!isFirstLine) line = line.replace(/^ +/, '')
    if (!isLastLine) {
      let end = line.length
      while (end > 0 && line[end - 1] === ' ') end--
      line = line.slice(0, end)
    }
    if (line !== '') kept.push(line)
  }
  return kept.join(' ')
}

// =============================================================================
// Expression Transformation
// =============================================================================

function transformExpression(
  node: ts.JsxExpression,
  ctx: TransformContext
): IRNode | null {
  if (!node.expression) return null

  const expr = node.expression

  // Check for @client directive in prefix style: {/* @client */ expr}.
  // Detection is centralised in `hasLeadingClientDirective` so JSX-child,
  // attribute, and component-prop positions agree — a substring match on
  // `getFullText()` would false-positive on string literals or trailing
  // comments containing "@client".
  const isClientOnly = hasLeadingClientDirective(expr, ctx.sourceFile)
    || exprReferencesModuleClientSignal(expr, ctx)

  return transformExpressionInner(expr, ctx, node, isClientOnly)
}

/**
 * Inner dispatch for JSX-child expressions. Separated so a substituted
 * expression (e.g. inlining a branch scope variable's initializer at
 * the use site, #1409) can re-enter the dispatch chain with a
 * different `expr` than the original `node.expression`. The `node`
 * argument is preserved as the original JsxExpression so source
 * locations on the produced IR still point at the use site, not at
 * the substitution target.
 */
function transformExpressionInner(
  expr: ts.Expression,
  ctx: TransformContext,
  node: ts.JsxExpression,
  isClientOnly: boolean,
): IRNode | null {
  // #2092: `{cn\`base ${tone()}\`}` in JSX-child position — same desugar
  // as the attribute path (`getAttributeValue`), applied first so every
  // check below (JSX-constant inlining, the shared dispatcher, the
  // scalar fallback's `ctx.getJS`) sees the untagged template literal.
  expr = tryDesugarInterleaveTaggedTemplate(expr, ctx)

  // JSX render-nothing literals (#2171): `{null}` / `{undefined}` /
  // `{true}` / `{false}` in child position render NOTHING per JSX
  // semantics (`{0}` and `{''}` still render their stringification).
  // Folding here — Phase 1, before any adapter sees the node — is what
  // makes every backend agree: previously the literal fell through to
  // the scalar IRExpression fallback and each adapter stringified it
  // its own way (the Hono reference emitted the text "null" for
  // `{null}`, template adapters emitted "false" for `{false}`). The
  // conditional-branch path (`cond ? <a/> : null`) is NOT routed
  // through here and keeps its own null-branch handling.
  if (isRenderNothingLiteral(expr, ctx)) {
    return null
  }

  // Check for bare signal/memo identifier (BF044). A JSX text child is
  // inherently a RENDERED position — unlike a component prop, `{expr}`
  // here always becomes literal rendered output, never an opaque value
  // handed to a consumer to call later — so the check (top-level and
  // nested descent) always fires.
  checkBareSignalOrMemoIdentifier(expr, ctx, { renderedPosition: true })

  // #547: Inline a JSX constant referenced by identifier. Unique to JSX-child
  // position — conditional branches and return position don't resolve
  // Identifier to JSX. Keep outside the core so the core's Identifier case
  // stays classified as Scalar leaf per spec Appendix A.
  if (ts.isIdentifier(expr)) {
    const jsxNode = ctx.analyzer.jsxConstants.get(expr.text)
    if (jsxNode) {
      return transformNode(jsxNode, ctx)
    }

    // #1409: Same inlining for `const X = …` declared inside an
    // early-return `if`-block. The scope variable's initializer takes
    // the identifier's place — handles `<jsx/>` (JsxElement), dynamic
    // shapes (`cond ? <jsx/> : null`, `&&`, `??`), and scalar leaves
    // alike. Without this, a reference like `{/* @client */ aLocal}`
    // leaves the identifier in the emitted client JS at outer init
    // scope where `aLocal` doesn't exist — runtime
    // `ReferenceError: aLocal is not defined`.
    const branchInit = ctx._branchScopeVars?.get(expr.text)
    if (branchInit) {
      return transformExpressionInner(branchInit, ctx, node, isClientOnly)
    }

    // #1409 follow-up: same inlining for outer-scope consts whose
    // initializer holds JSX at a non-root position
    // (`cond ? <jsx/> : null`, `flag && <jsx/>`, `value ?? <jsx/>`).
    // The pure-JSX-literal case is handled by `jsxConstants` above;
    // these are picked up by the analyzer into `inlineableJsxConsts`
    // and routed through the same `transformExpressionInner` re-entry
    // so the dispatcher lowers the ternary / binary to IRConditional
    // with `clientOnly` propagated.
    const inlineableInit = ctx.analyzer.inlineableJsxConsts.get(expr.text)
    if (inlineableInit) {
      return transformExpressionInner(inlineableInit, ctx, node, isClientOnly)
    }
  }

  // Delegate all other JSX-structural dispatch to the shared core (#971).
  // The core handles ConditionalExpression / BinaryExpression (`&&`, `||`,
  // `??` with JSX right) / CallExpression (`.map`, inline JSX helper), plus
  // Transparent unwrapping and Scalar-leaf → null.
  const ir = transformJsxExpression(expr, ctx, isClientOnly)
  if (ir !== null) {
    // The pre-refactor behaviour only applied clientOnly/slotId post-processing
    // to IRConditional results (from the ternary / `&&` / `||` / `??` paths).
    // IRLoop handles `isClientOnly` internally via `transformMapCall`; other
    // shapes (IRElement / IRFragment / IRLoop / IRComponent from inline JSX
    // helpers) are unchanged. Mirror that exactly here.
    // A reactive brand-package condition (e.g. `form.field('x').error() &&
    // …`) can't be SSR-evaluated, so defer the whole conditional rather
    // than raising BF061 — same routing as a manual `/* @client */` (#1638).
    // Check `ir.type` first: `shouldAutoDeferReactiveBrand` only matters for
    // IRConditional, but walks the checker over `expr` — for every other
    // shape (in particular IRLoop, whose `expr` is a `.map()` callback body
    // full of JSX) that walk is both wasted work and, historically, exactly
    // what tripped the getJS trust-boundary assertion on a JSX-bearing node
    // (#2867/#2830).
    if (ir.type === 'conditional' && (isClientOnly || shouldAutoDeferReactiveBrand(expr, ctx))) {
      ir.clientOnly = true
      if (!ir.slotId) {
        ir.slotId = generateSlotId(ctx)
      }
    }
    return ir
  }

  // Scalar fallback — unchanged from pre-refactor.
  // BF062: catch nested await inside scalar expressions (e.g. {foo(await bar)})
  if (containsAwaitExpression(expr)) {
    ctx.analyzer.errors.push(
      createError(
        ErrorCodes.STAGE_AWAIT_IN_TEMPLATE,
        getSourceLocation(expr, ctx.sourceFile, ctx.filePath),
      ),
    )
    return {
      type: 'expression' as const,
      expr: 'undefined',
      typeInfo: null,
      reactive: false,
      slotId: null,
      loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
      origin: { phase: 'tick', scope: 'template', effect: 'pure', freeRefs: [] },
    } satisfies IRExpression
  }
  const exprText = ctx.getJS(expr)
  const freeRefs = resolveFreeRefs(expr, makeBindingEnv(ctx))
  const origin: OriginInfo = {
    phase: 'tick',
    scope: 'template',
    effect: 'pure',
    freeRefs,
  }
  // Combine the legacy regex/checker classifier with the new origin-based
  // result so memo-as-value (Case 2) and renamed-prop (Case 3) cases —
  // which the regex path misses — light up the reactive flag during the
  // migration period.
  const reactive = isReactiveTextRead(exprText, ctx, expr, origin)
  // @client expressions always need slotId and are treated as reactive for client-side evaluation
  // Expressions inside loops that reference the loop parameter need slotId
  // so fine-grained effects can target them for per-item signal updates.
  // REACTIVITY/slotId classifier — value bindings only (item/index/
  // destructure), NOT preamble locals: those already get their own
  // dedicated slot/region-patch machinery (#2447), so folding them in
  // here would double-allocate and (via `hasDynamicContent` reading this
  // same `reactive`-adjacent signal) move an unrelated row-root slotId
  // decision — see `BindingScope.valueBoundNames`'s doc comment
  // (#2482 Stage 1a Commit 2).
  const scopeValueNames = ctx.scope.valueBoundNames()
  const refsLoopParam = scopeValueNames.size > 0
    && Array.from(scopeValueNames).some(p => identifierPattern(p).test(exprText))

  // Compute AST-derived flags. `callsReactive` recognises signal-getter / memo
  // calls even inside deeper expressions (e.g., `format(count())`); `hasCalls`
  // is broader — any identifier() pattern. Both serve as Solid-style
  // wrap-by-default hints (#937): if the analyzer can't prove the expression
  // non-reactive but it contains calls, we allocate a slotId so the client JS
  // path can wrap the read in createEffect as a safe fallback.
  const callsReactive = exprCallsReactiveGetters(expr, ctx)
  const hasCalls = exprHasFunctionCalls(expr)

  const needsSlot = reactive || isClientOnly || refsLoopParam || callsReactive || hasCalls
  const slotId = needsSlot ? generateSlotId(ctx) : null

  return createTextExpression(expr, exprText, ctx, {
    reactive,
    slotId,
    clientOnly: isClientOnly || undefined,
    callsReactiveGetters: callsReactive || undefined,
    hasFunctionCalls: hasCalls || undefined,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    origin,
  })
}

// =============================================================================
// Conditional Transformation
// =============================================================================

/**
 * Inline a JSX-returning function call at the IR level (#569).
 *
 * Substitutes function parameters with call arguments in getJS output,
 * then transforms the function's JSX AST — producing proper IR nodes
 * (loops, conditionals, etc.) with unique scope IDs for each call site.
 */
function transformJsxFunctionCall(
  callExpr: ts.CallExpression,
  jsxFunc: { jsxReturn: ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment; params: string[] },
  ctx: TransformContext,
  _isClientOnly: boolean
): IRNode {
  return withHelperParamsSubstituted(callExpr, jsxFunc.params, ctx, () => {
    const result = transformNode(jsxFunc.jsxReturn, ctx)
    return result ?? {
      type: 'expression' as const,
      expr: 'null',
      typeInfo: null,
      reactive: false,
      slotId: null,
      loc: getSourceLocation(callExpr, ctx.sourceFile, ctx.filePath),
      origin: {
        phase: 'tick',
        scope: 'template',
        effect: 'pure',
        freeRefs: [],
      },
    }
  })
}

/**
 * Run `build` with the helper's parameters substituted by the call's
 * arguments, for both inliners (#569). The substitution is textual (`getJS`
 * output), so the free references the built IR records still name the
 * parameters, which resolve to nothing in the component. Afterwards each
 * parameter reference is replaced by the argument's own free references
 * (`rebindHelperParamRefs`), so a consumer that reads the IR instead of the
 * text sees that `render(count())` reads the `count` signal (#3509).
 */
function withHelperParamsSubstituted(
  callExpr: ts.CallExpression,
  params: readonly string[],
  ctx: TransformContext,
  build: (getText: (node: ts.Node) => string) => IRNode,
): IRNode {
  // Build substitution map: paramName → argument expression text
  const substitutions = new Map<string, string>()
  const argRefs = new Map<string, FreeReference[]>()
  const env = makeBindingEnv(ctx)
  for (let i = 0; i < params.length; i++) {
    const arg = callExpr.arguments[i]
    if (arg) {
      substitutions.set(params[i], ctx.getJS(arg))
      argRefs.set(params[i], resolveFreeRefs(arg, env))
    }
  }

  // Temporarily override getJS to apply parameter substitutions.
  // Capture analyzer.getJS (the base implementation) to avoid circular references.
  const baseGetJS = ctx.analyzer.getJS.bind(ctx.analyzer)
  const originalCtxGetJS = ctx.getJS
  const originalAnalyzerGetJS = ctx.analyzer.getJS

  const substitutedGetJS = (node: ts.Node) => {
    let text = baseGetJS(node)
    for (const [paramName, argExpr] of substitutions) {
      // Replacer function, not the string form: `argExpr` is arbitrary
      // caller-supplied JS text and may itself contain `$` sequences
      // (`$&`, `$1`, …) that `String.replace`'s string-replacement form
      // would interpret specially instead of inserting literally (#2592).
      text = text.replace(identifierPattern(paramName, 'g'), () => argExpr)
    }
    return text
  }

  ctx.getJS = substitutedGetJS
  ctx.analyzer.getJS = substitutedGetJS

  try {
    const result = build(substitutedGetJS)
    rebindHelperParamRefs(result, argRefs)
    return result
  } finally {
    ctx.getJS = originalCtxGetJS
    ctx.analyzer.getJS = originalAnalyzerGetJS
  }
}

function transformMultiReturnJsxFunctionCall(
  callExpr: ts.CallExpression,
  info: MultiReturnJsxInfo,
  ctx: TransformContext,
): IRNode {
  const loc = getSourceLocation(callExpr, ctx.sourceFile, ctx.filePath)
  return withHelperParamsSubstituted(callExpr, info.params, ctx, (getText) =>
    foldMultiReturnBranches(info, ctx, loc, getText))
}

/**
 * Fold an extracted multi-return branch structure (if/else-if chain or switch)
 * into a right-nested chain of `IRConditional` nodes, terminating in the
 * fallback (or `null`). Shared by the helper-function inliner
 * (`transformMultiReturnJsxFunctionCall`, which swaps `ctx.getJS` for a
 * param-substituting variant first) and the `.map()` callback-body fold
 * (Stage 2 of `spec/callback-fidelity.md`), which folds branches in the
 * loop-body context where the item binding is already in scope — no
 * substitution. `getText` stringifies condition / discriminant expressions
 * (the substituting variant for the former, `ctx.getJS` for the latter);
 * branch JSX is transformed via `transformNode`, which reads the (possibly
 * swapped) `ctx.getJS`.
 */
function foldMultiReturnBranches(
  info: MultiReturnJsxBranches,
  ctx: TransformContext,
  loc: SourceLocation,
  getText: (node: ts.Node) => string,
): IRNode {
  const nullExpr: IRExpression = {
    type: 'expression',
    expr: 'null',
    typeInfo: { kind: 'primitive', raw: 'null', primitive: 'null' },
    reactive: false,
    slotId: null,
    loc,
    origin: { phase: 'tick', scope: 'template', effect: 'pure', freeRefs: [] },
  }

  // Build the conditional chain from bottom up (last branch → first branch)
  let result: IRNode = info.fallback
    ? (transformNode(info.fallback, ctx) ?? nullExpr)
    : nullExpr

  for (let i = info.branches.length - 1; i >= 0; i--) {
    const branch = info.branches[i]

    // A switch fallthrough (`case 'a': case 'b': return X`) yields one branch
    // covering several case labels — OR-join them into `disc === a ||
    // disc === b`. A plain if-branch or a single case is just `[condition]`.
    const caseConds = info.switchDiscriminant
      ? [branch.condition, ...(branch.extraCaseConditions ?? [])]
      : [branch.condition]

    // Build condition text (`getText` applies param substitution when the
    // helper-function inliner supplies a substituting variant).
    let conditionText: string
    if (info.switchDiscriminant) {
      const discText = getText(info.switchDiscriminant)
      // Parenthesize both operands so a low-precedence case expression
      // (`case a ?? b:`, a ternary, …) keeps strict-equality semantics rather
      // than binding as `(disc === a) ?? b`. (#2377 review.)
      conditionText = caseConds.map(c => `(${discText}) === (${getText(c)})`).join(' || ')
    } else {
      conditionText = getText(branch.condition)
    }

    // For switch-sourced conditions, merge freeRefs/reactivity from the
    // discriminant and every case expression so prop rewrites and reactivity
    // detection cover the full `disc === a || disc === b` condition.
    const env = makeBindingEnv(ctx)
    const caseFreeRefs = caseConds.flatMap(c => resolveFreeRefs(c, env))
    const discFreeRefs = info.switchDiscriminant
      ? resolveFreeRefs(info.switchDiscriminant, env)
      : []
    const conditionOrigin: OriginInfo = {
      phase: 'tick',
      scope: 'template',
      effect: 'pure',
      freeRefs: [...discFreeRefs, ...caseFreeRefs],
    }
    const reactive = isReactiveExpression(conditionText, ctx, branch.condition)
      || isReactiveOrigin(conditionOrigin)
    const loopParamReactive = !reactive && referencesLoopParam(conditionText, ctx)
    const callsReactive = caseConds.some(c => exprCallsReactiveGetters(c, ctx))
      || (info.switchDiscriminant ? exprCallsReactiveGetters(info.switchDiscriminant, ctx) : false)
    const hasCalls = caseConds.some(c => exprHasFunctionCalls(c))
      || (info.switchDiscriminant ? exprHasFunctionCalls(info.switchDiscriminant) : false)
    const needsSlot = reactive || loopParamReactive || callsReactive || hasCalls
    const slotId = needsSlot ? generateSlotId(ctx) : null

    const whenTrue = branch.jsxReturn
      ? (transformNode(branch.jsxReturn, ctx) ?? nullExpr)
      : nullExpr

    // For switch conditions, build templateCondition from the discriminant and
    // every (prop-rewritten) case label, OR-joined for fallthrough.
    let templateCondition: string | undefined
    let lowered: MarkupProjection | undefined
    if (info.switchDiscriminant) {
      const discRewritten = rewriteBarePropRefs(
        getText(info.switchDiscriminant), info.switchDiscriminant, ctx
      )
      const discPart = discRewritten ?? getText(info.switchDiscriminant)
      templateCondition = caseConds.map(c => {
        const casePart = rewriteBarePropRefs(getText(c), c, ctx) ?? getText(c)
        return `(${discPart}) === (${casePart})`
      }).join(' || ')
    } else {
      lowered = lowerMarkupExpression(branch.condition, ctx, 'test')
      templateCondition = rewriteBarePropRefs(conditionText, branch.condition, ctx)
    }
    const conditional: IRConditional = {
      type: 'conditional',
      ...markupConditionFields(lowered, conditionText, templateCondition, conditionOrigin),
      conditionType: null,
      reactive,
      whenTrue,
      whenFalse: result,
      slotId,
      callsReactiveGetters: callsReactive || undefined,
      hasFunctionCalls: hasCalls || undefined,
      loc,
    }
    result = conditional
  }

  return result
}

function transformConditionalTest(
  expr: ts.Expression,
  text: string,
  ctx: TransformContext,
  isNullish = false,
) {
  const origin: OriginInfo = {
    phase: 'tick',
    scope: 'template',
    effect: 'pure',
    freeRefs: resolveFreeRefs(expr, makeBindingEnv(ctx)),
  }
  const reactive = isReactiveExpression(text, ctx, expr) || isReactiveOrigin(origin)
  const loopParamReactive = !reactive && referencesLoopParam(text, ctx)
  // Wrap-by-default fallback (#941): allocate a slot for calls the analyzer
  // could not prove reactive so the collector can still wrap the condition.
  const callsReactiveGetters = exprCallsReactiveGetters(expr, ctx) || undefined
  const hasFunctionCalls = exprHasFunctionCalls(expr) || undefined
  const needsSlot = reactive || loopParamReactive || callsReactiveGetters || hasFunctionCalls
  const slotId = needsSlot ? generateSlotId(ctx) : null

  const lowered = lowerMarkupExpression(expr, ctx, 'test')
  const projected = lowered && isNullish ? projectMarkup([lowered], ([value]) => `(${value}) != null`) : lowered
  const templateText = rewriteBarePropRefs(text, expr, ctx)
  return {
    ...markupConditionFields(
      projected,
      isNullish ? `${text} != null` : text,
      templateText && isNullish ? `${templateText} != null` : templateText,
      origin,
    ),
    reactive,
    slotId,
    callsReactiveGetters,
    hasFunctionCalls,
  }
}

function transformConditional(
  node: ts.ConditionalExpression,
  ctx: TransformContext
): IRConditional {
  const test = transformConditionalTest(node.condition, ctx.getJS(node.condition), ctx)
  const whenTrue = transformConditionalBranch(node.whenTrue, ctx)
  const whenFalse = transformConditionalBranch(node.whenFalse, ctx)

  return {
    type: 'conditional',
    ...test,
    conditionType: null,
    whenTrue,
    whenFalse,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

function transformLogicalAnd(
  node: ts.BinaryExpression,
  ctx: TransformContext
): IRConditional | null {
  // Keep the operand-valued operator for scalar children. The JSX
  // conditional path would discard a falsy but visible value such as 0.
  if (hasMarkupFunctions(ctx) && !containsJsxInExpression(node) && !callsJsxHelper(node, ctx) &&
      hasMarkupValueRead(node, ctx)) return null

  const test = transformConditionalTest(node.left, ctx.getJS(node.left), ctx)
  const whenTrue = transformConditionalBranch(node.right, ctx)
  const whenFalse: IRExpression = {
    type: 'expression',
    expr: 'null',
    typeInfo: { kind: 'primitive', raw: 'null', primitive: 'null' },
    reactive: false,
    slotId: null,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    origin: {
      phase: 'tick',
      scope: 'template',
      effect: 'pure',
      freeRefs: [],
    },
  }

  return {
    type: 'conditional',
    ...test,
    conditionType: null,
    whenTrue,
    whenFalse,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

/**
 * Check if an expression contains JSX elements anywhere in its subtree.
 */
function containsJsxInExpression(node: ts.Node): boolean {
  if (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node)
  ) {
    return true
  }
  return ts.forEachChild(node, containsJsxInExpression) ?? false
}

/**
 * Check if an expression calls a module/local JSX-returning helper (one
 * tracked in `jsxFunctions` / `jsxMultiReturnFunctions` for IR-level
 * inlining). Used alongside `containsJsxInExpression` so a map callback
 * body like `cond && themeLogo(t.id)` is recognised as renderable JSX
 * control flow even though it has no inline JSX literal (#1665).
 */
function callsJsxHelper(node: ts.Node, ctx: TransformContext): boolean {
  let found = false
  const visit = (n: ts.Node): void => {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text
      if (
        ctx.analyzer.jsxFunctions.has(name) ||
        ctx.analyzer.jsxMultiReturnFunctions.has(name)
      ) {
        found = true
        return
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

function containsAwaitExpression(node: ts.Node): boolean {
  if (ts.isAwaitExpression(node)) return true
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return false
  return ts.forEachChild(node, containsAwaitExpression) ?? false
}

/**
 * Transform nullish coalescing (??) and logical OR (||) with JSX fallback.
 *
 * - `a ?? b` → condition=`a != null`, whenTrue=`a`, whenFalse=`b`
 * - `a || b` → condition=`a`, whenTrue=`a`, whenFalse=`b`
 */
function transformNullishCoalescing(
  node: ts.BinaryExpression,
  ctx: TransformContext
): IRConditional {
  const left = hasMarkupFunctions(ctx) ? foldMarkupShortCircuit(node.left, ctx) : node.left
  const leftText = ctx.getJS(left)
  const isNullish = node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  const test = transformConditionalTest(left, leftText, ctx, isNullish)
  const whenTrue = createTextExpression(left, leftText, ctx, {
    reactive: test.reactive,
    slotId: null,
    callsReactiveGetters: test.callsReactiveGetters,
    hasFunctionCalls: test.hasFunctionCalls,
    loc: getSourceLocation(left, ctx.sourceFile, ctx.filePath),
    origin: test.origin,
  })
  if (test.hasFunctionCalls && hasMarkupFunctions(ctx) && hasReachableMarkupCall(left, ctx, whenTrue.expr !== leftText)) {
    refuseMarkupFunction(left, ctx, 'a JSX fallback would evaluate its left operand twice')
  }
  const whenFalse = transformConditionalBranch(node.right, ctx)

  return {
    type: 'conditional',
    ...test,
    conditionType: null,
    whenTrue,
    whenFalse,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
}

/**
 * JSX-embeddable expression dispatcher core (#971).
 *
 * Exhaustive `switch (expr.kind)` over every `ts.SyntaxKind` that
 * `ts.Expression` can hold, classified per the spec appendix
 * `spec/compiler.md` > Appendix A. Returns an `IRNode` for JSX-structural
 * kinds (element/fragment/conditional/binary-with-JSX/map/inline-JSX-helper),
 * unwraps and recurses for Transparent kinds, and returns `null` for
 * Scalar-leaf / Forbidden / Unreachable kinds so callers can apply their
 * own wrapper logic (scalar fallback, `@client` directive, scope wrapping).
 *
 * The `default` branch calls `assertNever` on a fully-narrowed union,
 * which makes a missing `case` a TypeScript compile-time error — not a
 * silent runtime drop. PR 6 of the #971 series adds a dedicated
 * regression test for this guarantee.
 */
type JsxEmbeddableExpression =
  // Transparent
  | ts.ParenthesizedExpression
  | ts.AsExpression
  | ts.SatisfiesExpression
  | ts.NonNullExpression
  | ts.TypeAssertion
  | ts.PartiallyEmittedExpression
  // JSX-structural
  | ts.JsxElement
  | ts.JsxFragment
  | ts.JsxSelfClosingElement
  | ts.ConditionalExpression
  | ts.BinaryExpression
  | ts.CallExpression
  // Scalar leaf
  | ts.Identifier
  | ts.StringLiteral
  | ts.NumericLiteral
  | ts.BigIntLiteral
  | ts.RegularExpressionLiteral
  | ts.NoSubstitutionTemplateLiteral
  | ts.TemplateExpression
  | ts.TaggedTemplateExpression
  | ts.TrueLiteral
  | ts.FalseLiteral
  | ts.NullLiteral
  | ts.ThisExpression
  | ts.SuperExpression
  | ts.ImportExpression
  | ts.PropertyAccessExpression
  | ts.ElementAccessExpression
  | ts.PrefixUnaryExpression
  | ts.PostfixUnaryExpression
  | ts.TypeOfExpression
  | ts.VoidExpression
  | ts.DeleteExpression
  | ts.NewExpression
  | ts.ObjectLiteralExpression
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.ClassExpression
  | ts.MetaProperty
  | ts.ExpressionWithTypeArguments
  | ts.CommaListExpression
  | ts.SyntheticExpression
  | ts.ArrayLiteralExpression
  // Forbidden in render position (errors promoted in PR 5)
  | ts.AwaitExpression
  | ts.YieldExpression
  // Unreachable at render position (parser prevents reaching here in well-formed sources)
  | ts.SpreadElement
  | ts.OmittedExpression
  | ts.JsxExpression
  | ts.JsxOpeningElement
  | ts.JsxOpeningFragment
  | ts.JsxClosingFragment
  | ts.JsxAttributes
  | ts.MissingDeclaration

function assertNever(expr: never): never {
  const kind = (expr as { kind?: number } | null)?.kind
  throw new Error(
    `transformJsxExpression: unhandled ts.SyntaxKind ${kind !== undefined ? ts.SyntaxKind[kind] : 'unknown'} ` +
      `(kind=${kind}). Update spec/compiler.md Appendix A and the switch in jsx-to-ir.ts.`,
  )
}

/** The JSX-structural `&&` / `||` / `??` shapes; any other binary operator is a scalar (`null`). */
function transformBinaryJsxExpression(
  node: ts.BinaryExpression,
  ctx: TransformContext,
  isClientOnly: boolean,
): IRNode | null {
  const op = node.operatorToken.kind
  if (op === ts.SyntaxKind.AmpersandAmpersandToken) return transformLogicalAnd(node, ctx)
  if (op !== ts.SyntaxKind.QuestionQuestionToken && op !== ts.SyntaxKind.BarBarToken) return null
  if (containsJsxInExpression(node.right) || callsJsxHelper(node.right, ctx)) {
    return transformNullishCoalescing(node, ctx)
  }
  // A non-JSX right operand is a scalar, except over a `.map()` whose
  // fallback is dead.
  const map = mapWithDeadFallback(node, ctx)
  return map ? transformJsxExpression(map, ctx, isClientOnly) : null
}

function transformJsxExpression(
  expr: ts.Expression,
  ctx: TransformContext,
  isClientOnly = false,
): IRNode | null {
  const node: JsxEmbeddableExpression = expr as JsxEmbeddableExpression
  switch (node.kind) {
    // --- Transparent: unwrap and recurse ---
    case ts.SyntaxKind.ParenthesizedExpression:
    case ts.SyntaxKind.AsExpression:
    case ts.SyntaxKind.SatisfiesExpression:
    case ts.SyntaxKind.NonNullExpression:
    case ts.SyntaxKind.TypeAssertionExpression:
    case ts.SyntaxKind.PartiallyEmittedExpression:
      return transformJsxExpression(node.expression, ctx, isClientOnly)

    // --- JSX-structural: delegate to shape transformer ---
    case ts.SyntaxKind.JsxElement:
      return transformJsxElement(node, ctx)
    case ts.SyntaxKind.JsxFragment:
      return transformFragment(node, ctx)
    case ts.SyntaxKind.JsxSelfClosingElement:
      return transformSelfClosingElement(node, ctx)
    case ts.SyntaxKind.ConditionalExpression:
      return transformConditional(node, ctx)
    case ts.SyntaxKind.BinaryExpression:
      return transformBinaryJsxExpression(node, ctx, isClientOnly)
    case ts.SyntaxKind.CallExpression: {
      const mapMethod = getMapLikeMethod(node)
      if (mapMethod) {
        // `isClientOnly` gates sort/filter extraction inside transformMapCall
        // (client-only loops keep the map callback verbatim). Thread through
        // so JSX-child position preserves pre-refactor behaviour.
        const mapResult = transformMapCall(node, ctx, isClientOnly, mapMethod)
        if (mapResult) return mapResult
      }
      const callee = node.expression
      if (ts.isIdentifier(callee)) {
        const jsxFunc = ctx.analyzer.jsxFunctions.get(callee.text)
        if (jsxFunc) {
          return transformJsxFunctionCall(node, jsxFunc, ctx, isClientOnly)
        }
        const multiJsxFunc = ctx.analyzer.jsxMultiReturnFunctions.get(callee.text)
        if (multiJsxFunc) {
          return transformMultiReturnJsxFunctionCall(node, multiJsxFunc, ctx)
        }
      }
      return null
    }

    // --- Scalar leaf: caller emits IRExpression ---
    case ts.SyntaxKind.Identifier:
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NumericLiteral:
    case ts.SyntaxKind.BigIntLiteral:
    case ts.SyntaxKind.RegularExpressionLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
    case ts.SyntaxKind.TemplateExpression:
    case ts.SyntaxKind.TaggedTemplateExpression:
    case ts.SyntaxKind.TrueKeyword:
    case ts.SyntaxKind.FalseKeyword:
    case ts.SyntaxKind.NullKeyword:
    case ts.SyntaxKind.ThisKeyword:
    case ts.SyntaxKind.SuperKeyword:
    case ts.SyntaxKind.ImportKeyword:
    case ts.SyntaxKind.PropertyAccessExpression:
    case ts.SyntaxKind.ElementAccessExpression:
    case ts.SyntaxKind.PrefixUnaryExpression:
    case ts.SyntaxKind.PostfixUnaryExpression:
    case ts.SyntaxKind.TypeOfExpression:
    case ts.SyntaxKind.VoidExpression:
    case ts.SyntaxKind.DeleteExpression:
    case ts.SyntaxKind.NewExpression:
    case ts.SyntaxKind.ObjectLiteralExpression:
    case ts.SyntaxKind.ArrowFunction:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.ClassExpression:
    case ts.SyntaxKind.MetaProperty:
    case ts.SyntaxKind.ExpressionWithTypeArguments:
    case ts.SyntaxKind.CommaListExpression:
    case ts.SyntaxKind.SyntheticExpression:
    case ts.SyntaxKind.ArrayLiteralExpression:
      return null

    // --- Forbidden in render position ---
    case ts.SyntaxKind.AwaitExpression:
      ctx.analyzer.errors.push(
        createError(
          ErrorCodes.STAGE_AWAIT_IN_TEMPLATE,
          getSourceLocation(node, ctx.sourceFile, ctx.filePath),
        ),
      )
      return {
        type: 'expression' as const,
        expr: 'undefined',
        typeInfo: null,
        reactive: false,
        slotId: null,
        loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
        origin: { phase: 'tick', scope: 'template', effect: 'pure', freeRefs: [] },
      } satisfies IRExpression
    case ts.SyntaxKind.YieldExpression:
      return null

    // --- Unreachable at render position ---
    // Parser prevents these in well-formed sources; listed for exhaustiveness
    // so an upstream TypeScript change that repurposes one of these kinds
    // surfaces as a compile error here instead of silently drifting.
    case ts.SyntaxKind.SpreadElement:
    case ts.SyntaxKind.OmittedExpression:
    case ts.SyntaxKind.JsxExpression:
    case ts.SyntaxKind.JsxOpeningElement:
    case ts.SyntaxKind.JsxOpeningFragment:
    case ts.SyntaxKind.JsxClosingFragment:
    case ts.SyntaxKind.JsxAttributes:
    case ts.SyntaxKind.MissingDeclaration:
      return null

    default:
      return assertNever(node)
  }
}

function transformConditionalBranch(
  node: ts.Expression,
  ctx: TransformContext,
): IRNode {
  const ir = transformJsxExpression(node, ctx)
  if (ir !== null) return ir

  // Scalar / null / forbidden / unreachable kinds fall through to branch-level
  // IRExpression. This preserves the pre-refactor behaviour where a
  // non-JSX-structural expression in a conditional branch renders as its JS
  // value. `null` specifically renders as empty via the adapter's scalar
  // pathway.
  const exprText = ctx.getJS(node)
  const branchOrigin: OriginInfo = {
    phase: 'tick',
    scope: 'template',
    effect: 'pure',
    freeRefs: resolveFreeRefs(node, makeBindingEnv(ctx)),
  }
  const callsReactive = exprCallsReactiveGetters(node, ctx)
  const hasCalls = exprHasFunctionCalls(node)
  const reactive = isReactiveExpression(exprText, ctx, node) || isReactiveOrigin(branchOrigin)
  // A branch whose entire value is a bare loop-item read (`row.label`) sets
  // neither `reactive` nor `callsReactive`: `render-item` is deliberately
  // excluded from `REACTIVE_BINDING_KINDS` (types.ts) because per-item
  // reactivity flows through the loop's own per-item signal accessor, not
  // this origin-based classification, and there is no call to trip
  // `callsReactive`/`hasCalls` either. Without a slotId here, a keyed loop
  // row that changes value without its condition flipping has nothing for
  // `collectLoopChildReactiveTexts` (ir-to-client-js/reactivity.ts) to
  // attach an update effect to, and the branch is frozen at its
  // mount-time value forever (the loop-branch-stale-text defect). Read the
  // freeRefs this function already computed above — no new parse, and no
  // regex re-scan of `exprText` (contrast the legacy `referencesLoopParam`
  // used by the sibling `transformConditional`/`transformLogicalAnd`
  // condition-side decisions, which token-matches the loop param name
  // against expression TEXT and can false-match inside an unrelated string
  // literal branch like `"this row is empty"`).
  const refsLoopParam = branchOrigin.freeRefs?.some(r => r.kind === 'render-item') ?? false
  // A call can read a signal or prop where the branch's own text names none
  // (`say()` of a `function say()`), which the classifiers above do not follow
  // (#4373). A name the row binds hides the component's. A branch that may
  // hold an element the caller built is not re-evaluated.
  const callerValue = hasCalls && branchReadsCallerValue(node, ctx)
  const callReaches = hasCalls && !callerValue && reachesReactive(
    [...extractFreeIdentifiersFromNode(node)].filter(name => !ctx.scope.isBound(name)),
    ctx.analyzer,
  )
  const needsSlot = reactive || callsReactive || refsLoopParam || callReaches
  const slotId = needsSlot ? generateSlotId(ctx) : null
  return createTextExpression(node, exprText, ctx, {
    reactive,
    slotId,
    callsReactiveGetters: callsReactive || undefined,
    hasFunctionCalls: hasCalls || undefined,
    ...(callerValue && { readsCallerValue: true as const }),
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    origin: branchOrigin,
  })
}

// =============================================================================
// Map Call (Loop) Transformation
// =============================================================================

function isMapCall(node: ts.CallExpression): boolean {
  return getMapLikeMethod(node) === 'map'
}

function getMapLikeMethod(node: ts.CallExpression): 'map' | 'flatMap' | null {
  if (!ts.isPropertyAccessExpression(node.expression)) return null
  const name = node.expression.name.text
  if (name === 'map') return 'map'
  if (name === 'flatMap') return 'flatMap'
  return null
}

/**
 * Check if a node is a filter() call.
 * Returns the filter's array expression and callback if it's a filter call.
 */
function isFilterCall(node: ts.Expression): { array: ts.Expression; callback: ts.Expression } | null {
  if (!ts.isCallExpression(node)) return null
  if (!ts.isPropertyAccessExpression(node.expression)) return null
  if (node.expression.name.text !== 'filter') return null
  if (node.arguments.length !== 1) return null

  return {
    array: node.expression.expression,
    callback: node.arguments[0],
  }
}

/**
 * Check if a node is a sort() or toSorted() call.
 * Returns the sort's array expression, callback, and method name.
 */
function isSortCall(node: ts.Expression): { array: ts.Expression; callback: ts.Expression; method: 'sort' | 'toSorted' } | null {
  if (!ts.isCallExpression(node)) return null
  if (!ts.isPropertyAccessExpression(node.expression)) return null
  const methodName = node.expression.name.text
  if (methodName !== 'sort' && methodName !== 'toSorted') return null
  if (node.arguments.length !== 1) return null

  return {
    array: node.expression.expression,
    callback: node.arguments[0],
    method: methodName,
  }
}

/**
 * Check if a node is an `.entries()`, `.keys()`, or `.values()` call
 * (zero-arg, property-access form). Returns the underlying array expression
 * and the iteration shape so `transformMapCall` can strip the iterator
 * method and record it on the IRLoop.
 */
function isIteratorShapeCall(
  node: ts.Expression,
): { array: ts.LeftHandSideExpression; shape: 'entries' | 'keys' | 'values' } | null {
  if (!ts.isCallExpression(node)) return null
  if (!ts.isPropertyAccessExpression(node.expression)) return null
  if (node.arguments.length !== 0) return null
  const name = node.expression.name.text
  if (name !== 'entries' && name !== 'keys' && name !== 'values') return null
  return { array: node.expression.expression, shape: name }
}

/**
 * Check if a node is the STATIC `Object.entries(x)` / `Object.keys(x)` /
 * `Object.values(x)` call form (#2168 object-entries-map) — the
 * one-argument form where `x` is a plain object/Record being iterated,
 * as opposed to {@link isIteratorShapeCall}'s zero-arg instance-method
 * form (`arr.entries()`) on an actual array. Returns the object
 * expression (any expression — `props.x`, `x ?? {}`, not just a bare
 * identifier) and the iteration shape so `transformMapCall` can strip
 * the `Object.<method>(...)` wrapper and record it on the IRLoop as
 * `objectIteration` (see that field's docstring in `types.ts` for why
 * this is a distinct field from `iterationShape`, not a shared one).
 */
function isObjectIteratorCall(
  node: ts.Expression,
): { object: ts.Expression; shape: 'entries' | 'keys' | 'values' } | null {
  if (!ts.isCallExpression(node)) return null
  if (!ts.isPropertyAccessExpression(node.expression)) return null
  if (!ts.isIdentifier(node.expression.expression)) return null
  if (node.expression.expression.text !== 'Object') return null
  if (node.arguments.length !== 1) return null
  const name = node.expression.name.text
  if (name !== 'entries' && name !== 'keys' && name !== 'values') return null
  return { object: node.arguments[0], shape: name }
}

type SortExtractionResult = {
  result: IRLoopSort | null
  unsupportedReason?: string
}

/**
 * Extract sort comparator info from a `.sort(cmp)` / `.toSorted(cmp)`
 * callback at the chained `.sort().map()` detection site (#2018 P5). Parses the
 * callback into a generic `arrow` (params + body) and gates the loop-hoist on
 * the same finite catalogue `sortComparatorFromArrow` recognises (so a
 * comparator the localeCompare fallback can't model stays client-side, exactly
 * as before). The carried {@link IRLoopSort} feeds the SSR adapter's evaluator
 * (eval-first) and the client's JS round-trip. Accepted catalogue: subtraction
 * (`a.f - b.f`, `a - b`, reverse for desc), `.localeCompare`, and the
 * relational-ternary sign forms; any of them `||`-chained for multi-key.
 *
 * A bare identifier callback (`.sort(byPrice)`, #2090) is resolved one hop
 * through {@link resolveSortComparatorIdentifier} — a module- or
 * component-scope `const byPrice = (a, b) => …` or `function byPrice(a, b)
 * {…}` — before falling into the same arrow + catalogue gate below, so a
 * resolved reference is byte-for-byte equivalent to inlining it. Alias
 * chains (`const c2 = c1`) and imported/prop identifiers are NOT followed —
 * they surface a distinct "could not be resolved" BF021.
 */
function extractSortComparator(
  callback: ts.Expression,
  _method: 'sort' | 'toSorted',
  ctx: TransformContext
): SortExtractionResult {
  // Surface the OUTER callback source — users see the string they wrote
  // (for an identifier callback, `ctx.getJS` returns just the bare name).
  const outerRaw = ctx.getJS(callback)
  const unsupported = (): SortExtractionResult => ({
    result: null,
    unsupportedReason:
      `Sort comparator '${outerRaw}' is not a supported shape. Accepted:\n` +
      `  (a, b) => a - b\n` +
      `  (a, b) => a.field - b.field\n` +
      `  (a, b) => a.localeCompare(b)\n` +
      `  (a, b) => a.field.localeCompare(b.field)\n` +
      `  (a, b) => a.field > b.field ? 1 : a.field < b.field ? -1 : 0\n` +
      `  any of the above '||'-chained for multi-key tie-breaks\n` +
      `(reverse the operands for descending order).`,
  })

  let resolvedNode: ts.Expression = callback
  if (ts.isIdentifier(callback)) {
    const resolved = resolveSortComparatorIdentifier(callback.text, ctx)
    if (!resolved) {
      return {
        result: null,
        unsupportedReason:
          `Sort comparator '${outerRaw}' could not be resolved to a local function — ` +
          `declare it in the same file or inline it.`,
      }
    }
    resolvedNode = resolved
  }

  if (!ts.isArrowFunction(resolvedNode) && !ts.isFunctionExpression(resolvedNode)) {
    return {
      result: null,
      unsupportedReason: 'Sort comparator must be an arrow function or function expression',
    }
  }
  const arrow = tsNodeToParsedExpr(resolvedNode)
  if (arrow.kind !== 'arrow' || arrow.params.length !== 2) return unsupported()
  // Gate on the same catalogue the localeCompare fallback recovers, so the
  // hoist decision (and thus the SSR/client split) is byte-for-byte unchanged.
  if (sortComparatorFromArrow(arrow) === null) return unsupported()
  return {
    result: {
      arrow,
      paramA: arrow.params[0],
      paramB: arrow.params[1],
      raw: stringifyParsedExpr(arrow.body),
    },
  }
}

/**
 * Resolve a bare-identifier sort comparator callback (`.sort(byPrice)`,
 * #2090) to its underlying arrow / function-expression node, ONE HOP only
 * — no alias chains (`const c2 = c1` is not followed; `c2` resolves to the
 * identifier `c1`, not a function, and is left unresolved).
 *
 * A name bound BOTH as a const and as a `function` declaration is refused
 * outright. In valid JS that collision only occurs across scopes (a
 * same-scope redeclaration is a syntax error), and `FunctionInfo` does not
 * carry the source scope — component-body `function` declarations are
 * hoisted to module scope for client emission, so its `isModule` reflects
 * EMISSION placement, not lexical position. Picking either binding would
 * risk compiling the comparator the call site can't actually see (Copilot
 * review on #2091), so the ambiguity resolves to the loud unresolved
 * BF021 instead of a guess. Within a single kind, the existing
 * shadowing-aware lookups apply (`findLocalConst` / `findLocalFunction`:
 * component scope beats module scope, last in source order); a binding
 * that isn't an arrow / function expression fails resolution without any
 * cross-kind fallback.
 *
 * Returns null when the name doesn't resolve to a local arrow /
 * function-expression — covers the cross-kind ambiguity, a non-function
 * const, an import, a prop, or a name with no local binding at all. The
 * caller surfaces BF021 either way; the specific message (off-catalogue
 * vs. unresolved) is decided by the caller, not here.
 */
function resolveSortComparatorIdentifier(name: string, ctx: TransformContext): ts.Expression | null {
  const constInfo = findLocalConst(name, ctx.analyzer)
  const fnInfo = findLocalFunction(name, ctx.analyzer)
  if (constInfo && fnInfo) return null
  if (constInfo) {
    const ast = parseConstInitializer(constInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  if (fnInfo) {
    const ast = parseFunctionInfoAsExpr(fnInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  return null
}

/**
 * Resolve a bare-identifier callback passed to a value-position higher-order
 * array method (`tags.map(format)`, `.filter`, `.sort`, … — any name in
 * {@link CALLBACK_METHODS}, #2206) to its underlying arrow / function-
 * expression node — the SAME one-hop, ambiguity-refuses lookup #2090
 * established for `.sort(fnref)` comparators (`resolveSortComparatorIdentifier`
 * above). Kept as its own small function (mirroring the existing
 * `resolveInterleaveTagIdentifier` precedent below) rather than sharing code
 * with the sort resolver, so each call site's refusal semantics stay
 * independently reviewable.
 *
 * Only needs `AnalyzerContext` (not a full `TransformContext`) because its
 * caller, {@link resolveCallbackMethodFunctionReferences}, runs as a
 * post-parse pass over an already-built `ParsedExpr` tree — no live
 * `ts.Node`/source-file binding is available or needed, since
 * `parseConstInitializer` / `parseFunctionInfoAsExpr` re-parse the
 * analyzer's stored declaration TEXT into a fresh, isolated source file.
 */
function resolveCallbackMethodFunctionReferenceIdentifier(name: string, analyzer: AnalyzerContext): ts.Expression | null {
  const constInfo = findLocalConst(name, analyzer)
  const fnInfo = findLocalFunction(name, analyzer)
  if (constInfo && fnInfo) return null
  if (constInfo) {
    const ast = parseConstInitializer(constInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  if (fnInfo) {
    const ast = parseFunctionInfoAsExpr(fnInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  return null
}

/**
 * Post-parse pass (#2206): walk a `ParsedExpr` tree and resolve every
 * `<recv>.<CALLBACK_METHODS method>(<bare identifier>, …rest)` call's
 * callback argument to its declaration, so `tags.map(format).join(' ')`
 * compiles exactly as if `format`'s body had been written inline
 * (`tags.map(t => '#' + t).join(' ')`) — the shape `asCallbackMethodCall`
 * (expression-parser.ts) already recognizes and every adapter's `map_eval`
 * (#2073) already lowers.
 *
 * Runs AFTER `parseExpression`, not threaded into it, because the
 * value-returning `.map(cb)` form is recognized generically downstream of
 * parsing (`asCallbackMethodCall`'s `arrow.kind !== 'arrow'` check), not
 * during it — `convertNode` already happily produces a generic `call` node
 * with an `identifier` arg for `tags.map(format)` with no special-casing
 * needed there. An unresolvable reference (import, non-function const,
 * alias chain, cross-kind ambiguity — see
 * {@link resolveCallbackMethodFunctionReferenceIdentifier}) or a resolved
 * body that can't fold to a single expression is left untouched: the
 * `identifier` arg passes through as-is, and `asCallbackMethodCall`'s
 * existing arrow-kind check still refuses it with the current BF101,
 * unchanged.
 *
 * A spliced-in resolved arrow's OWN body is not re-walked (`visit` returns
 * it as-is rather than recursing) — a bare-identifier callback declared
 * INSIDE another resolved declaration (`const outer = xs => xs.map(inner).join(',')`
 * used as `rows.map(outer)`) stays unresolved and BF101-refuses, same as
 * before #2206. This is a deliberate one-hop limit, not an oversight: naively
 * recursing risks an infinite loop on a self-referential declaration
 * (`const f = xs => xs.map(f)`), which would need a resolution stack to
 * detect — out of scope here. Fails safe (refuses loudly rather than
 * mis-rendering); see the pinned-refusal test in map-function-reference.test.ts.
 *

 * `bound` tracks names that are lexically shadowed at the current walk
 * position — an enclosing arrow's own params (`rows.map(fn => fn.tags.map(fn)…)`
 * — so a bare identifier that refers to a PARAMETER rather than a same-file
 * const/function is never resolved against the const/function tables
 * (Fable review, #2214): it grows exactly like {@link freeVarsInBody}'s own
 * `bound` set, at the SAME `arrow` case. The initial call from
 * `attachParsedExpressions` seeds it with the enclosing loop rows' bound
 * names too (a loop's item variable shadows a same-named module const the
 * same way a callback arrow's param does — `origin.freeRefs` already tags
 * such a name `kind: 'render-item'`, this walk now honors it).
 */
function resolveCallbackMethodFunctionReferences(
  expr: ParsedExpr,
  analyzer: AnalyzerContext,
  bound: ReadonlySet<string>,
): ParsedExpr {
  function visit(e: ParsedExpr, bound: ReadonlySet<string>): ParsedExpr {
    switch (e.kind) {
      case 'literal':
      case 'identifier':
      case 'regex':
      case 'unsupported':
        return e
      case 'call': {
        const callee = visit(e.callee, bound)
        const args = e.args.map(a => visit(a, bound))
        if (
          callee.kind === 'member' && !callee.computed &&
          CALLBACK_METHODS.has(callee.property) &&
          args[0]?.kind === 'identifier' &&
          !bound.has(args[0].name)
        ) {
          const resolved = resolveCallbackMethodFunctionReferenceIdentifier(args[0].name, analyzer)
          const arrow = resolved ? tsNodeToParsedExpr(resolved) : null
          if (arrow && arrow.kind === 'arrow') args[0] = arrow
        }
        return { ...e, callee, args }
      }
      case 'member':
        return { ...e, object: visit(e.object, bound) }
      case 'index-access':
        return { ...e, object: visit(e.object, bound), index: visit(e.index, bound) }
      case 'binary':
      case 'logical':
        return { ...e, left: visit(e.left, bound), right: visit(e.right, bound) }
      case 'unary':
        return { ...e, argument: visit(e.argument, bound) }
      case 'conditional':
        return { ...e, test: visit(e.test, bound), consequent: visit(e.consequent, bound), alternate: visit(e.alternate, bound) }
      case 'template-literal':
        return { ...e, parts: e.parts.map(p => (p.type === 'expression' ? { ...p, expr: visit(p.expr, bound) } : p)) }
      case 'array-literal':
        return { ...e, elements: e.elements.map(el => visit(el, bound)) }
      case 'array-method':
        // `e.args` is a fixed-length tuple for some `method` variants (e.g.
        // `flat`'s `args: []`) — `.map(visit)` preserves length/order (a
        // callback resolution never adds/removes args), so this is a
        // same-shape cast, not a structural change. TS can't verify the
        // per-`method` tuple-length invariant across a `.map`, hence the
        // whole-object cast rather than a narrower one.
        return {
          ...e,
          object: visit(e.object, bound),
          args: e.args.map(a => visit(a, bound)),
          ...(e.method === 'flat' && e.depthExpr ? { depthExpr: visit(e.depthExpr, bound) } : {}),
        } as ParsedExpr
      case 'object-literal':
        return {
          ...e,
          properties: e.properties.map(p => (p.kind === 'spread' ? { ...p, expr: visit(p.expr, bound) } : { ...p, value: visit(p.value, bound) })),
        }
      case 'arrow': {
        const inner = e.params.length === 0 ? bound : new Set([...bound, ...e.params])
        return rewriteArrow(e, child => visit(child, inner))
      }
    }
  }
  return visit(expr, bound)
}

/**
 * {@link isSupported} for a `.filter()` predicate, plus the unclaimed
 * `toLocale*` refusal no adapter emitter reaches from here. The addition is off
 * on a runtime that runs the predicate verbatim (an unsupported predicate is not
 * hoisted, so refusing there would change its output).
 */
function filterPredicateSupport(predicate: ParsedExpr, ctx: TransformContext): { supported: boolean; reason?: string } {
  const support = isSupported(predicate)
  if (!support.supported || ctx.analyzer.acceptsCallbackBody?.('filter')) return support
  const metadata = ctx.analyzer.loweringMetadata?.()
  if (!metadata) return support
  const reason = unclaimedLocaleCallReason(predicate, prepareLoweringMatchers(metadata))
  return reason === null ? support : { supported: false, reason }
}

/**
 * Result type for extractFilterPredicate. The predicate is always an expression:
 * a block body is normalized to one via `foldBlockToExpr` +
 * `predicateTernaryToLogical` (#2040).
 */
type FilterPredicateResult = {
  param: string
  predicate?: ParsedExpr
  raw: string
  templateRaw?: string
}

/**
 * Extraction result that carries an optional unsupported reason.
 * When unsupportedReason is set, the predicate cannot be compiled to marked template.
 */
type FilterExtractionResult = {
  result: FilterPredicateResult | null
  unsupportedReason?: string
}

/**
 * Extract filter predicate info from an arrow function.
 * Performs early parsing to get ParsedExpr AST (expression body)
 * or ParsedStatement[] (block body).
 *
 * Returns FilterExtractionResult with unsupportedReason when the predicate
 * cannot be compiled to a marked template.
 */
function extractFilterPredicate(
  callback: ts.Expression,
  ctx: TransformContext
): FilterExtractionResult {
  if (!ts.isArrowFunction(callback)) return { result: null }
  if (callback.parameters.length < 1) return { result: null }

  const firstParam = callback.parameters[0]

  // Destructured filter param (#1443, #1530, #1531, #1532).
  // `extractFilterPredicate` itself doesn't carry destructure rewrites
  // — those run inside the adapter's `parseExpression` pass over the
  // raw array text (the surrounding `setArray(mapSource)` keeps the
  // whole `items().filter(({a, ...rest}) => …)` chain in the array
  // string, and the adapter's higher-order path lowers it the same
  // way it would for a hand-written `(_t) => _t.a` shape).
  //
  // Validate-only here so refusal reasons from the parser — including
  // the #1532 Mode B "rest as value" path and the rest/declared-key
  // collision — surface as `unsupportedReason`. The caller turns that
  // into BF021 (with the `@client` workaround); for shapes the parser
  // accepts, leaving `result: null` with no reason preserves the
  // existing adapter raw-text lowering path.
  if (!ts.isIdentifier(firstParam.name)) {
    // Block body + destructured param: `parseBlockBody` doesn't carry
    // the destructure rewrite and `parseExpression` only handles
    // expression-body arrows. Surface BF021 so the user gets a
    // deterministic pointer at the predicate + `/* @client */` escape
    // instead of letting it slip through to a later BF101 (#1532 review).
    if (ts.isBlock(callback.body)) {
      return {
        result: null,
        unsupportedReason:
          'Block body in a destructured filter param is not supported. Workaround: use an expression-body arrow, or add /* @client */.',
      }
    }
    const raw = ctx.getJS(callback)
    const parsed = parseExpression(raw)
    if (parsed.kind === 'unsupported') {
      return { result: null, unsupportedReason: parsed.reason }
    }
    if (parsed.kind === 'arrow') {
      const support = filterPredicateSupport(parsed.body, ctx)
      if (!support.supported) {
        return { result: null, unsupportedReason: support.reason }
      }
    }
    return { result: null }
  }

  const param = firstParam.name.getText(ctx.sourceFile)

  // Block body arrow functions: filter(t => { const f = filter(); ... }).
  // Normalize the value-producing block into a single boolean predicate
  // expression (#2040): let-inline + early-return/`if` → ternary, then the
  // boolean-context ternary → `&&`/`||` so it flows through the same expression
  // predicate path as `filter(t => !t.done)` — no per-adapter block-condition
  // renderer. Idempotent reactive getter reads (`const f = filter()`) are
  // treated as pure so a signal read on several branches still folds.
  if (ts.isBlock(callback.body)) {
    const raw = ctx.getJS(callback.body)
    const statements = parseBlockBody(callback.body, ctx.sourceFile, (n) => ctx.getJS(n))
    if (!statements) {
      return { result: null, unsupportedReason: 'Block body filter predicate cannot be parsed for server-side rendering' }
    }
    const folded = foldBlockToExpr(statements, { pureCallNames: getReactiveGetterNames(ctx) })
    if (!folded.ok) {
      return { result: null, unsupportedReason: folded.reason }
    }
    const predicate = predicateTernaryToLogical(folded.expr)
    const support = filterPredicateSupport(predicate, ctx)
    if (!support.supported) {
      return { result: null, unsupportedReason: support.reason }
    }
    const unbound = unboundFilterParamReason(callback, predicate, ctx)
    if (unbound) return { result: null, unsupportedReason: unbound }
    return withTemplatePredicate({ param, predicate, raw }, callback, ctx)
  }

  // Expression body: filter(t => !t.done)
  const raw = ctx.getJS(callback.body)
  const predicate = parseExpression(raw)

  // Check if predicate is supported for SSR
  const support = filterPredicateSupport(predicate, ctx)
  if (!support.supported) {
    return { result: null, unsupportedReason: support.reason }
  }
  const unbound = unboundFilterParamReason(callback, predicate, ctx)
  if (unbound) return { result: null, unsupportedReason: unbound }

  return withTemplatePredicate({ param, predicate, raw }, callback, ctx)
}

/**
 * Attach the predicate's client-template text (`templateRaw`, #3845): `raw`
 * with each destructured-prop read rewritten to `_p.<key>`, the same rewrite
 * `templateArray` gets. The predicate's own parameters are bound for the
 * rewrite, so `filter((one) => one)` keeps its parameter even when a prop is
 * named `one`.
 *
 * The rewrite is structural only. A block body is rewritten as the body of
 * an arrow (`() => { … }`), so its `let` / `const` shadow a prop for their
 * block and a `var` for the whole body (`walkWithScope`). The regex fallback
 * is never used: it cannot see an inner binding and would turn
 * `const one = 'a'` into `const _p.one = 'a'`. A text that does not parse is
 * refused as off-subset, like any other predicate the compiler cannot
 * model.
 */
function withTemplatePredicate(
  result: FilterPredicateResult,
  callback: ts.ArrowFunction,
  ctx: TransformContext,
): FilterExtractionResult {
  const savedScope = ctx.scope
  const params = new Set<string>()
  for (const p of callback.parameters) collectBindingNames(p.name, params)
  ctx.scope = savedScope.enterCallback([...params])
  try {
    const templateRaw = rewritePredicateBody(result.raw, callback.body, ctx)
    if (templateRaw === null) {
      return { result: null, unsupportedReason: 'Filter predicate cannot be rewritten for the client template' }
    }
    return { result: templateRaw === undefined ? result : { ...result, templateRaw } }
  } finally {
    ctx.scope = savedScope
  }
}

/** Arrow head a block-bodied predicate is parsed under, so its body is a function body. */
const BLOCK_PREDICATE_HEAD = '() => '

/** The structural prop rewrite of a predicate body: `null` when it cannot be done. */
function rewritePredicateBody(raw: string, body: ts.ConciseBody, ctx: TransformContext): string | undefined | null {
  if (!ts.isBlock(body)) return rewriteBarePropRefsStructural(raw, body, ctx)
  const rewritten = rewriteBarePropRefsStructural(`${BLOCK_PREDICATE_HEAD}${raw}`, body, ctx)
  if (rewritten === undefined || rewritten === null) return rewritten
  return rewritten.startsWith(BLOCK_PREDICATE_HEAD) ? rewritten.slice(BLOCK_PREDICATE_HEAD.length) : null
}

/**
 * A loop filter's predicate is evaluated per element with only the element
 * bound, so `filter((x, i) => i > 0)` cannot lift into `IRLoop.filterPredicate`:
 * the index would resolve from the enclosing scope instead (see
 * `unboundCallbackParamRead`).
 */
function unboundFilterParamReason(
  callback: ts.ArrowFunction,
  predicate: ParsedExpr,
  ctx: TransformContext,
): string | undefined {
  const params = callback.parameters.map(p => p.name.getText(ctx.sourceFile))
  const unbound = unboundCallbackParamRead('filter', { kind: 'arrow', params, body: predicate })
  return unbound === null ? undefined : unboundCallbackParamReason('filter', unbound)
}

/** Whether every value of `type` is an array or a tuple, or one that `also` admits. */
function isArrayValued(type: ts.Type, checker: ts.TypeChecker, also: (type: ts.Type) => boolean = () => false): boolean {
  if (type.isUnion()) return type.types.every(member => isArrayValued(member, checker, also))
  return checker.isArrayType(type) || checker.isTupleType(type) || also(type)
}

const isStringType = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.StringLike) !== 0

/**
 * `LoopParamBinding.ownLength` of the binding `key` in `pattern`: set for a
 * `length` destructured from a value the checker types as a string or an
 * array. Every array pattern around it has to read an array: one over a
 * string iterates it by code point (`[{ length }]` off `'😀a'` is 2), which no
 * index read gives. A pattern with a default is left out, since the template
 * adapters read the value without applying it.
 */
function ownLengthMark(
  pattern: ts.ObjectBindingPattern, key: string, checker: ts.TypeChecker | null | undefined,
): Pick<LoopParamBinding, 'ownLength'> {
  if (key !== 'length' || !checker) return {}
  if (!isArrayValued(checker.getTypeAtLocation(pattern), checker, isStringType)) return {}
  let current: ts.BindingPattern = pattern
  while (!current.parent.initializer) {
    if (!ts.isBindingElement(current.parent)) return { ownLength: true }
    current = current.parent.parent
    if (ts.isArrayBindingPattern(current) && !isArrayValued(checker.getTypeAtLocation(current), checker)) return {}
  }
  return {}
}

/** `pattern` reads a name declared in a method callback (`.map(row => …)`) around its own callback. */
function readsEnclosingCallbackName(pattern: ts.BindingName): boolean {
  const own = new Set<string>()
  collectBindingNames(pattern, own)
  const reads = new Set([...extractFreeIdentifiersFromNode(pattern)].filter(name => !own.has(name)))
  if (reads.size === 0) return false

  const declared = new Set<string>()
  const collect = (n: ts.Node): void => {
    if (ts.isParameter(n) || ts.isVariableDeclaration(n)) collectBindingNames(n.name, declared)
    else if (ts.isFunctionDeclaration(n) && n.name) declared.add(n.name.text)
    ts.forEachChild(n, collect)
  }
  const ownCallback = pattern.parent.parent
  for (let n = ownCallback?.parent; n; n = n.parent) {
    if (!ts.isArrowFunction(n) && !ts.isFunctionExpression(n)) continue
    if (ts.isCallExpression(n.parent) && ts.isPropertyAccessExpression(n.parent.expression)) collect(n)
  }
  return [...reads].some(name => declared.has(name))
}

/**
 * Build the list of destructured bindings for a `.map()` callback parameter.
 *
 * Returns:
 * - `null` when the parameter is a plain identifier (no destructuring).
 * - `{ unsupported: true }` when the pattern contains a non-literal computed
 *   property key — that shape can't be expressed as a fixed accessor path
 *   and is surfaced as `BF025`.
 * - An array of `LoopParamBinding` otherwise.
 *
 * Fixed bindings carry a JS accessor suffix in `path`; rest bindings carry
 * the parent prefix plus a `rest` descriptor that the emitter expands to a
 * runtime residual expression. See the `LoopParamBinding` jsdoc.
 */
function extractLoopParamBindings(
  pattern: ts.BindingName,
  checker?: ts.TypeChecker | null,
): LoopParamBinding[] | { unsupported: true } | null {
  if (ts.isIdentifier(pattern)) return null

  const bindings: LoopParamBinding[] = []
  let unsupported = false
  // The pattern is emitted as written, where a name of an outer row's callback
  // may be an accessor function or out of scope.
  const readsOuterRow = readsEnclosingCallbackName(pattern)

  // Authoritative IdentifierName classification, built on TS's own
  // `isIdentifierStart` / `isIdentifierPart` primitives so the rule is
  // Unicode-aware and stays aligned with whatever spelling TS itself
  // considers a legal identifier. Single source of truth for both the
  // `.foo` vs `["foo"]` accessor decision (below) AND the residual-object
  // destructure-pattern quoting consumed downstream by the emitter, which
  // reads `RestExcludeKey.isIdent` rather than re-running its own
  // identifier regex (#1244 patterns D and F).
  const isIdent = (key: string): boolean => {
    if (key.length === 0) return false
    for (let i = 0; i < key.length; ) {
      const cp = key.codePointAt(i)!
      const ok = i === 0
        ? ts.isIdentifierStart(cp, ts.ScriptTarget.Latest)
        : ts.isIdentifierPart(cp, ts.ScriptTarget.Latest)
      if (!ok) return false
      i += cp > 0xFFFF ? 2 : 1
    }
    return true
  }

  const appendDotAccess = (prefix: string, key: string): string => {
    return isIdent(key)
      ? `${prefix}.${key}`
      : `${prefix}[${codeSafeStringLiteral(key)}]`
  }

  const walk = (
    p: ts.ArrayBindingPattern | ts.ObjectBindingPattern,
    prefix: string,
    segments: readonly LoopBindingPathSegment[],
    // A default on the way to a binding: no fixed path yields its value.
    viaDefault: { pattern?: string },
  ): void => {
    if (unsupported) return
    const defaulted = (el: ts.BindingElement) => el.initializer && !readsOuterRow ? { pattern: pattern.getText() } : viaDefault
    if (ts.isArrayBindingPattern(p)) {
      const elements = p.elements
      for (let index = 0; index < elements.length; index++) {
        if (unsupported) return
        const el = elements[index]
        if (ts.isOmittedExpression(el)) continue
        if (el.dotDotDotToken) {
          // TS already rejects rest tokens in non-final slots and rest targets
          // that are not plain identifiers at parse time; reaching either
          // branch here means an upstream tool produced a malformed AST. Throw
          // instead of falling through to BF025 so the stack points at the
          // broken caller. See #1311.
          internalInvariant(
            index === elements.length - 1,
            'extractLoopParamBindings: array rest token in non-final position (parser should reject)',
          )
          internalInvariant(
            ts.isIdentifier(el.name),
            'extractLoopParamBindings: array rest target is not an identifier (parser should reject)',
          )
          bindings.push({
            name: el.name.text,
            path: prefix,
            rest: { kind: 'array', from: index },
            segments,
            ...viaDefault,
          })
          return
        }
        const path = `${prefix}[${index}]`
        const nextSegments = [...segments, { kind: 'index', index } as const]
        if (ts.isIdentifier(el.name)) {
          bindings.push({ name: el.name.text, path, segments: nextSegments, ...defaulted(el) })
        } else {
          walk(el.name, path, nextSegments, defaulted(el))
        }
      }
      return
    }
    // ObjectBindingPattern
    const collectedKeys: RestExcludeKey[] = []
    const elements = p.elements
    for (let i = 0; i < elements.length; i++) {
      if (unsupported) return
      const el = elements[i]
      if (el.dotDotDotToken) {
        // Same parser-enforced shape constraint as array rest: must be last,
        // must be a plain identifier. `exclude` is the list of sibling keys
        // destructured at this level so the emitter can subtract them at
        // runtime — each entry already carries its `isIdent` classification so
        // no further regex runs downstream.
        internalInvariant(
          i === elements.length - 1,
          'extractLoopParamBindings: object rest token in non-final position (parser should reject)',
        )
        internalInvariant(
          ts.isIdentifier(el.name),
          'extractLoopParamBindings: object rest target is not an identifier (parser should reject)',
        )
        bindings.push({
          name: el.name.text,
          path: prefix,
          rest: { kind: 'object', exclude: collectedKeys },
          segments,
          ...viaDefault,
        })
        return
      }
      let keyText: string | null = null
      if (el.propertyName) {
        const pn = el.propertyName
        if (ts.isIdentifier(pn)) keyText = pn.text
        else if (ts.isStringLiteral(pn)) keyText = pn.text
        else if (ts.isNumericLiteral(pn)) keyText = pn.text
        else { unsupported = true; return }
      } else if (ts.isIdentifier(el.name)) {
        keyText = el.name.text
      } else {
        unsupported = true
        return
      }
      const keyIsIdent = isIdent(keyText)
      collectedKeys.push({ key: keyText, isIdent: keyIsIdent })
      const path = appendDotAccess(prefix, keyText)
      const nextSegments = [...segments, { kind: 'field', key: keyText, isIdent: keyIsIdent } as const]
      if (ts.isIdentifier(el.name)) {
        bindings.push({ name: el.name.text, path, segments: nextSegments, ...ownLengthMark(p, keyText, checker), ...defaulted(el) })
      } else {
        walk(el.name, path, nextSegments, defaulted(el))
      }
    }
  }

  if (ts.isArrayBindingPattern(pattern) || ts.isObjectBindingPattern(pattern)) {
    walk(pattern, '', [], {})
    if (unsupported) return { unsupported: true }
    return bindings
  }
  return null
}

// =============================================================================
// Loop key helpers (BF023 / BF024)
// =============================================================================

/** Find the `key` JsxAttribute on an opening element, or undefined if absent. */
function findKeyJsxAttribute(
  opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): ts.JsxAttribute | undefined {
  for (const prop of opening.attributes.properties) {
    if (ts.isJsxAttribute(prop) && prop.name.getText() === 'key') {
      return prop
    }
  }
  return undefined
}

/**
 * Recover the loop's `keyFn` source expression from the first child of a
 * `.map(...)` body.
 *
 * Direct cases (`element`, `component`) read the `key` attribute / prop
 * directly. Conditional bodies (`<cond ? <a key={X}/> : <b key={X}/>>`,
 * #1098) recurse into both branches: if every branch resolves to the same
 * key expression — compared after stripping insignificant whitespace —
 * that expression is lifted to mapArray's keyFn argument. Heterogeneous
 * keys, missing branches, or a non-string key value bail to `null` and
 * mapArray falls back to index-based reconciliation as before.
 *
 * The string-equality check is intentionally conservative: a reactive
 * conditional whose branches read `it.key` only one branch would silently
 * pick the wrong reconciliation strategy if we tried to unify them, so we
 * accept identical text and reject everything else.
 */
function extractLoopKey(node: IRNode): string | null {
  if (node.type === 'element') {
    const keyAttr = node.attrs.find((a) => a.name === 'key')
    if (!keyAttr) return null
    return keyAttrValueToExpr(keyAttr.value)
  }
  if (node.type === 'component') {
    const keyProp = node.props.find((p) => p.name === 'key')
    if (!keyProp) return null
    return keyAttrValueToExpr(keyProp.value)
  }
  if (node.type === 'conditional') {
    const a = extractLoopKey(node.whenTrue)
    if (a === null) return null
    const b = extractLoopKey(node.whenFalse)
    if (b === null) return null
    return normalizeKeyExpr(a) === normalizeKeyExpr(b) ? a : null
  }
  if (node.type === 'fragment') {
    // #2763: a `.map()` body returning a fragment (`<><li key={..}/><li/></>`)
    // reads the key off its FIRST element, not first node — same "first
    // element, not first node" rule as `IRElement.keyAttr`'s docstring and
    // `markCarrierIn`'s relay case, skipping whitespace-only text the way
    // `branchHasNoElement` does. Recursing through `extractLoopKey` (rather
    // than requiring `type === 'element'` directly) lets a nested
    // conditional/fragment first child resolve too.
    const first = node.children.find(
      (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
    )
    return first ? extractLoopKey(first) : null
  }
  return null
}

/**
 * Project the `key={...}` AttrValue into the raw expression string used
 * by `loopKeyFn` for `mapArray`'s key callback. Only `expression`,
 * `literal`, and `template` make sense as key sources at runtime.
 */
function keyAttrValueToExpr(v: AttrValue): string | null {
  switch (v.kind) {
    case 'expression': return v.expr
    case 'literal': return codeSafeStringLiteral(v.value)
    case 'template': return null
    default: return null
  }
}

/**
 * Collapse insignificant whitespace so equivalent expressions written
 * with different formatting (`it.key` vs `it .key`) compare equal.
 * Whitespace inside string literals, regex literals, comments, and the
 * literal-string portions of template literals is preserved.
 *
 * Drives the per-branch key comparison in `extractLoopKey` — two
 * keys count as equal when their normalized forms match, so the
 * collapse just has to be *consistent* across branches, not faithful
 * to the original spelling.
 */
function normalizeKeyExpr(expr: string): string {
  let out = ''
  for (const tok of iterateJsTokens(expr)) {
    // Whitespace and newlines in expression context are insignificant.
    // Comments, strings, regex, and template-literal bodies are emitted
    // as their own single tokens by `iterateJsTokens`, so this skip
    // does not touch the whitespace inside them.
    if (tok.kind === ts.SyntaxKind.WhitespaceTrivia
        || tok.kind === ts.SyntaxKind.NewLineTrivia) {
      continue
    }
    out += expr.slice(tok.pos, tok.end)
  }
  return out
}

type KeyProblem = 'missing' | 'nullable-type'

/**
 * True when at least one branch of `cond` (or its nested conditionals)
 * is an explicit `null` / `undefined` literal — the shape the catalog
 * "key={0}, key={false}, key={null}" item carves out as user-opted-in.
 *
 * Used by `classifyKeyProblem` to gate the conditional bypass of the
 * type-based nullable check. Without this narrowing, a ternary like
 * `key={cond ? item.id : item.fallback}` (where `fallback?: string`)
 * would also skip the check and silently drop a legitimate
 * inferred-nullability diagnostic.
 */
function conditionalHasExplicitNullishBranch(cond: ts.ConditionalExpression): boolean {
  return branchHasExplicitNullish(cond.whenTrue) || branchHasExplicitNullish(cond.whenFalse)
}

function branchHasExplicitNullish(branch: ts.Expression): boolean {
  let b: ts.Expression = branch
  while (ts.isParenthesizedExpression(b)) b = b.expression
  if (b.kind === ts.SyntaxKind.NullKeyword) return true
  if (ts.isIdentifier(b) && b.text === 'undefined') return true
  if (ts.isConditionalExpression(b)) return conditionalHasExplicitNullishBranch(b)
  return false
}

/**
 * Classify a key expression as problematic or fine.
 * Returns a KeyProblem string when the key is missing or has a
 * type-system-derived nullable type, or null when the key looks valid.
 *
 * Explicit literal `null` / `undefined` (`key={null}`, `key={undefined}`),
 * and ternary chains whose branches reach those literals, are intentionally
 * NOT flagged: the user wrote the value verbatim, mapArray's `String()`
 * coercion produces a deterministic per-item key (`"null"`, `"undefined"`,
 * `"0"`, `"false"`), and React's own behaviour for those values is a
 * runtime warning rather than a hard compile error. Surfacing them as
 * BF023 ("Missing key") was misleading both as a code (the key IS present)
 * and as a category (a single-item ternary that resolves to `null` for
 * one branch is perfectly fine reconciliation-wise). The type-based
 * `nullable-type` check is preserved for INFERRED nullability
 * (`item.id` where `id?: string`) — those are surface bugs the user
 * didn't make a deliberate choice about. (#1244 catalog "key={0},
 * key={false}, key={null}".)
 */
function classifyKeyProblem(
  keyAttr: ts.JsxAttribute | undefined,
  checker: ts.TypeChecker | null,
): KeyProblem | null {
  if (!keyAttr) return 'missing'

  // `key` without an initializer is a JSX boolean shorthand → no value.
  if (!keyAttr.initializer) return 'missing'

  // `key={}` — empty expression (syntax oddity, treat as missing).
  if (ts.isJsxExpression(keyAttr.initializer) && !keyAttr.initializer.expression) {
    return 'missing'
  }

  let expr: ts.Expression | undefined
  if (ts.isStringLiteral(keyAttr.initializer)) {
    // `key="..."` — always safe
    return null
  } else if (ts.isJsxExpression(keyAttr.initializer)) {
    expr = keyAttr.initializer.expression
  }

  if (!expr) return null

  // Explicit `key={null}` / `key={undefined}` — user-written value;
  // accepted as a runtime-coerced string key.
  if (expr.kind === ts.SyntaxKind.NullKeyword) return null
  if (ts.isIdentifier(expr) && expr.text === 'undefined') return null

  // Conditional expressions that include an explicit `null` / `undefined`
  // literal in any branch (possibly nested) are the user opting into a
  // per-item differentiated key with a falsy branch
  // (`key={i === 0 ? 0 : i === 1 ? false : null}`). The type-based
  // check below would see the branch union (`T | null`) and
  // false-positive — bypass for the deliberate-opt-in case only. A
  // ternary with NO explicit literal branch (`key={cond ? item.id :
  // item.fallback}` where `fallback?: string`) still runs the type
  // check, so inferred nullability is still surfaced.
  if (ts.isConditionalExpression(expr) && conditionalHasExplicitNullishBranch(expr)) return null

  // Type-based nullable check for INFERRED nullability (e.g. `item.id`
  // where `id?: string`). The user didn't explicitly opt into a null
  // key here; the type system caught a missing field at the source.
  if (checker) {
    const type = checker.getTypeAtLocation(expr)
    const isNullable = type.isUnion()
      ? type.types.some(
          (t) =>
            (t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) !== 0,
        )
      : (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) !== 0
    if (isNullable) return 'nullable-type'
  }

  return null
}

/** Build the suggestion message for a BF023/BF024 key error. */
function keyErrorSuggestion(problem: KeyProblem): string {
  if (problem === 'nullable-type') {
    return "The key prop's type may be null or undefined. Narrow it with a non-null assertion (e.g. `item.id!`) or change the source type to be required."
  }
  return 'Add a key prop, e.g. `<li key={item.id}>...</li>`. Use the second arrow parameter `(item, i) => ... key={i}` as a fallback for static lists.'
}

/**
 * Emit BF023 / BF024 if the root JSX element of a .map() callback is missing
 * a valid key attribute. Handles direct and ternary callback bodies.
 */
function checkLoopKey(
  callback: ts.ArrowFunction,
  ctx: TransformContext,
  isNested: boolean,
): void {
  const errorCode = isNested ? ErrorCodes.MISSING_KEY_IN_NESTED_LIST : ErrorCodes.MISSING_KEY_IN_LIST
  const checker = ctx.analyzer.checker

  // Walk a single JSX body shape and emit if needed. Returns true if inspectable.
  function checkOpening(
    opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement | null,
  ): void {
    if (!opening) return
    const keyAttr = findKeyJsxAttribute(opening)
    const problem = classifyKeyProblem(keyAttr, checker)
    if (!problem) return
    const locNode = keyAttr ?? opening
    ctx.analyzer.errors.push(
      createError(
        errorCode,
        getSourceLocation(locNode, ctx.sourceFile, ctx.filePath),
        { suggestion: { message: keyErrorSuggestion(problem) } },
      ),
    )
  }

  let body: ts.Node = callback.body
  if (ts.isBlock(body)) {
    const ret = body.statements.find(
      (s): s is ts.ReturnStatement => ts.isReturnStatement(s) && s.expression != null,
    )
    if (!ret?.expression) return
    body = ret.expression
  }
  while (ts.isParenthesizedExpression(body)) body = body.expression

  // Check a JSX operand (unwrapping parentheses) if it is an element.
  function checkJsxOperand(node: ts.Node): void {
    let n = node
    while (ts.isParenthesizedExpression(n)) n = n.expression
    if (ts.isJsxElement(n)) checkOpening(n.openingElement)
    else if (ts.isJsxSelfClosingElement(n)) checkOpening(n)
  }

  if (ts.isConditionalExpression(body)) {
    // Check both branches independently
    checkJsxOperand(body.whenTrue)
    checkJsxOperand(body.whenFalse)
    return
  }

  // Logical `cond && <jsx>` / `cond || <jsx>` / `a ?? <jsx>` whole-item
  // conditionals (#1665). The JSX operand renders 0-or-1 element per
  // iteration and still needs a key for correct reconciliation, exactly
  // like a ternary branch. Without this case the binary-expression body
  // silently skipped key validation.
  if (
    ts.isBinaryExpression(body) &&
    (body.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      body.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      body.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  ) {
    checkJsxOperand(body.left)
    checkJsxOperand(body.right)
    return
  }

  if (ts.isJsxElement(body)) { checkOpening(body.openingElement); return }
  if (ts.isJsxSelfClosingElement(body)) { checkOpening(body); return }
}

/**
 * True when a loop body's top-level shape resolves to two or more sibling
 * elements — either directly or through a top-level Fragment that flattens
 * to multiple roots. mapArray's per-key DOM tracking assumes one root per
 * item; multi-root bodies (e.g. `<><path/><path/></>`) need per-item
 * boundary markers and multi-root template cloning (#1212).
 */
/**
 * Recognize a flatMap PROJECTION body: a bare map-like call
 * (`it.tags.map(...)` / nested `.flatMap(...)`) as the whole body — either
 * an expression body (parenthesized or not) or a block whose ONLY statement
 * is `return <call>`. Anything carrying additional statements does not
 * qualify (it rides the structured-segments carrier instead). Returns the
 * call expression to lower as the loop's nested-loop child, or null.
 */
function flatMapProjectionCall(body: ts.ConciseBody): ts.CallExpression | null {
  let expr: ts.Expression | undefined
  if (ts.isBlock(body)) {
    const real = body.statements
    if (real.length !== 1 || !ts.isReturnStatement(real[0]) || !real[0].expression) return null
    expr = real[0].expression
  } else {
    expr = body
  }
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isCallExpression(expr)) return null
  if (!getMapLikeMethod(expr)) return null
  // The descriptor synthesis renders the inner callback's raw params into
  // the client accessor (`.map((tag, i) => ({ k, h }))`), which is only
  // sound for plain-identifier params — a destructure pattern rides the
  // segments carrier instead.
  const cb = expr.arguments[0]
  if (!cb || (!ts.isArrowFunction(cb) && !ts.isFunctionExpression(cb))) return null
  for (const p of cb.parameters) {
    if (!ts.isIdentifier(p.name)) return null
  }
  // The client descriptor is one element per flattened leaf, so the inner
  // callback must produce a single element root (a JSX element, or a ternary
  // whose branches are elements). Fragments / array literals ride the
  // segments carrier.
  let innerBody: ts.Node = cb.body
  if (ts.isBlock(innerBody)) {
    const ret = innerBody.statements.find(
      (s): s is ts.ReturnStatement => ts.isReturnStatement(s) && s.expression != null,
    )
    if (innerBody.statements.length !== 1 || !ret?.expression) return null
    innerBody = ret.expression
  }
  while (ts.isParenthesizedExpression(innerBody)) innerBody = innerBody.expression
  const isElementish = (n: ts.Node): boolean => {
    let m = n
    while (ts.isParenthesizedExpression(m)) m = m.expression
    if (ts.isJsxElement(m) || ts.isJsxSelfClosingElement(m)) return leafIsWirelessElement(m)
    if (ts.isConditionalExpression(m)) return isElementish(m.whenTrue) && isElementish(m.whenFalse)
    return false
  }
  if (!isElementish(innerBody)) return null
  return expr
}

/**
 * Syntactic pre-check that a projection leaf carries no per-element wiring —
 * no event handlers, spreads, component tags, or nested JSX-bearing loops.
 * Runs BEFORE the leaf is transformed (the accept/reject decision must not
 * leave transform side effects — slot ids, collected events — behind when
 * the shape falls back to the segments carrier, whose own transform would
 * then double-register them).
 */
function leafIsWirelessElement(el: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  let ok = true
  const visit = (n: ts.Node): void => {
    if (!ok) return
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      // Only a lowercase plain identifier (or a namespaced name like
      // `svg:path`) is an intrinsic element. A member/this tag
      // (`<icons.Tag/>`, `<this.Tag/>`) is a component per JSX semantics
      // regardless of case — the case test alone would let it through.
      const tagNode = n.tagName
      const isIntrinsic = ts.isIdentifier(tagNode)
        ? !/^[A-Z]/.test(tagNode.text)
        : ts.isJsxNamespacedName(tagNode)
      if (!isIntrinsic) { ok = false; return }
      for (const attr of n.attributes.properties) {
        if (ts.isJsxSpreadAttribute(attr)) { ok = false; return }
        if (ts.isJsxAttribute(attr)) {
          const name = attr.name.getText()
          if (isEventHandlerName(name)) { ok = false; return }
        }
      }
    }
    if (ts.isCallExpression(n) && getMapLikeMethod(n) && containsJsxInExpression(n)) {
      ok = false
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(el)
  return ok
}

function loopBodyIsMultiRoot(children: IRNode[]): boolean {
  const real = children.filter(
    (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
  )
  if (real.length === 0) return false
  if (real.length > 1) return true
  const only = real[0]
  if (only.type !== 'fragment') return false
  return loopBodyIsMultiRoot(only.children)
}

/**
 * True when a conditional branch does NOT render exactly one root element —
 * the element-less side of a whole-item conditional. Covers the empty branch
 * of `cond && <li/>` (`null`) and `cond ? <li/> : null`, and the scalar side
 * of `expr || <li/>` / `expr ?? <li/>` (the left operand renders as text or
 * nothing, never a tracked element). Any such branch makes the loop item
 * render 0-or-1 element across states, which the element-tracking `mapArray`
 * cannot represent — the loop must use anchored emission instead.
 *
 * Element / component branches return `false`; a fragment is element-like
 * only when it flattens to exactly one element child.
 */
function branchHasNoElement(node: IRNode): boolean {
  if (node.type === 'element' || node.type === 'component') return false
  if (node.type === 'conditional') {
    return branchHasNoElement(node.whenTrue) || branchHasNoElement(node.whenFalse)
  }
  if (node.type === 'fragment') {
    const real = node.children.filter(
      (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
    )
    return real.length !== 1 || branchHasNoElement(real[0])
  }
  // expression, text, and everything else: not a single tracked element.
  return true
}

/**
 * When the loop body is a single whole-item conditional with an element-less
 * branch (the #1665 shapes: `&&`, `|| <jsx>`, `?? <jsx>`, `? <jsx> : null`),
 * return that conditional so the caller can route the loop through anchored
 * emission. Returns `null` for single-element bodies and for both-branch-
 * element ternaries (which always render exactly one element and stay on the
 * legacy `mapArray` path).
 */
/**
 * Tag every component that is a loop item root — a DIRECT member of the
 * loop body, unwrapping through nested conditionals (`cond ? <A/> : <B/>`,
 * `cond && <A/>`) but NOT through elements or fragments. Mirrors the Hono
 * reference adapter's `renderConditional` ctx-forwarding exactly:
 * `isLoopItemRoot` threads through nested conditional branches (a bare
 * ternary/logical loop body, arbitrarily nested), but `renderElement` /
 * `renderFragment` never forward it to their children — a component nested
 * inside a plain element or fragment is never a loop item root, even if
 * that element/fragment is itself the loop's row. See #2444.
 */
function tagLoopItemRootComponents(nodes: readonly IRNode[]): void {
  for (const node of nodes) {
    if (node.type === 'component') {
      node.loopItemRoot = true
    } else if (node.type === 'conditional') {
      tagLoopItemRootComponents([node.whenTrue, node.whenFalse])
    }
  }
}

/**
 * Attach the loop's resolved key ATTRIBUTE (name + value) to the element(s)
 * that will actually render it — the write-side twin of `extractLoopKey`,
 * which reads the SAME `key={}` JSX attribute (#2753: the SSR-side row-key
 * decision is resolved once here, so the 9 SSR adapters stop re-deriving the
 * attribute name from their own depth tracking, and stop disagreeing about
 * whether an unkeyed row gets one at all).
 *
 * Mutates in place — `tagLoopItemRootComponents`'s style, run immediately
 * after `key`/`depth` resolve, on the same node objects `children` already
 * owns — rather than rebuilding the tree immutably: unlike `markCarrierIn`
 * (which hands a fresh tree back to a caller holding the old one), this runs
 * on IR this same function just built and is about to return, so there is
 * no stale external reference to protect.
 *
 * Deliberately does NOT remove the literal `key` entry from `.attrs`: the
 * CSR/client-JS codegen path (`ir-to-client-js/html-template.ts`'s
 * `resolvedKeyAttrName` helper, #2763) reads it back off `.attrs` too, but
 * only emits `data-key` when THIS field — `node.keyAttr` — is actually set;
 * a raw `key` attribute the SSR side didn't recognize as a row key (e.g. a
 * fragment-bodied row before #2763's fix) no longer gets baked client-side
 * either. Adapters skip the raw `key` attr in their generic `renderAttributes`
 * loop instead (Hono's own JSX runtime already drops it silently either way).
 *
 * `component` bodies are left untouched: a `<Comp key={x}/>` row root's key
 * is a PROP (`renderComponentProps`'s own `data-key` prop-forwarding), not
 * an `IRElement` — a separate mechanism #2753 did not measure as broken and
 * this change does not touch.
 */
function applyLoopKeyAttr(node: IRNode, name: string, value: string): void {
  if (node.type === 'element') {
    node.keyAttr = { name, value }
    return
  }
  if (node.type === 'conditional') {
    applyLoopKeyAttr(node.whenTrue, name, value)
    applyLoopKeyAttr(node.whenFalse, name, value)
    return
  }
  if (node.type === 'fragment') {
    // Write-side twin of `extractLoopKey`'s fragment case: stamp the SAME
    // first-real-child this key was read from, not every child, matching
    // the "first element, not first node" rule.
    const first = node.children.find(
      (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
    )
    if (first) applyLoopKeyAttr(first, name, value)
  }
}

/**
 * Give every SSR-portal element (`ssrPortalOwnerScope`) in a `.map()` row
 * the row's key attribute (#3318). SSR places such an element at its portal
 * outlet, outside the row, so its slot and owner scope alone cannot say
 * which row it belongs to; the row key on the element itself lets
 * hydration pair it with its row (`claimRowPortals`) and lets the loop's
 * delegated listener resolve the row from the element
 * (`closest('[data-key]')`). Every SSR adapter renders `IRElement.keyAttr`,
 * and the client templates render it from a `key` attribute, so the element
 * also gets a copy of the row root's `key` attribute; no adapter changes
 * are needed.
 *
 * Only a keyed top-level loop (`depth === 0`) is supported. A nested loop's
 * row key is not unique on its own and an unkeyed row has none, so a
 * portal element there is refused (BF064) rather than rendered at an
 * outlet nothing can pair. So is one forwarded as a child component's
 * `children` (or inside a provider / `<Async>`), where the row's key is not
 * this element's to render; one inside a reactive conditional in the row,
 * whose `ref` the conditional's branch runs rather than the row; and the
 * row root itself, whose move leaves no inline row for hydration to find.
 * Nested loops are skipped: their own construction applies this to their
 * rows (a nested loop's portaled row root is refused here, as it already
 * carries its `keyAttr`).
 */
function applyRowPortalKeyAttrs(
  children: IRNode[],
  key: string | null,
  depth: number,
  ctx: TransformContext,
): void {
  const refuse = (el: IRElement, reason: string): void => {
    ctx.analyzer.errors.push(
      createError(ErrorCodes.ROW_PORTAL_UNPAIRABLE, el.loc, {
        message:
          `A ref callback portals <${el.tag}> out of a .map() row, but ${reason}, so hydration cannot pair the ` +
          'portaled element with its row and its event handlers would stop running after hydration.',
        suggestion: {
          message:
            'Portal an element inside the root of a keyed top-level .map() row (`key={…}` on the row root), ' +
            "outside reactive conditionals and child components' children, or move the portal outside the loop.",
          escape: [{ kind: 'rewrite' }],
        },
      }),
    )
  }
  // `blocked` names why an element at this position cannot be paired with
  // its row; `null` means it can.
  const visit = (node: IRNode, blocked: string | null): void => {
    switch (node.type) {
      case 'element':
        if (node.ssrPortalOwnerScope) {
          // `applyLoopKeyAttr` stamps the row root (of this loop, or of a
          // nested loop already built) before this pass: a portaled row root
          // leaves no inline row for hydration to find.
          if (node.keyAttr) refuse(node, 'it is the root element of the row')
          else if (blocked) refuse(node, blocked)
          else if (key === null) refuse(node, 'the loop has no `key`')
          else if (depth > 0) refuse(node, 'the loop is nested inside another loop')
          else {
            node.keyAttr = { name: keyAttrName(depth), value: key }
            // The client templates render the row key from a `key` attribute
            // gated on `keyAttr`, as they do for the row root, so the element
            // carries a copy of the row root's.
            if (!node.attrs.some((a) => a.name === 'key')) {
              node.attrs.push(rowKeyAttribute(children) ?? { name: 'key', value: { kind: 'expression', expr: key }, loc: node.loc })
            }
          }
        }
        for (const c of node.children) visit(c, blocked)
        return
      case 'fragment':
        for (const c of node.children) visit(c, blocked)
        return
      case 'conditional': {
        // A reactive conditional (`slotId`) owns its branch's refs, which
        // the row's ref collection skips, so the row cannot adopt them.
        const inner = blocked ?? (node.slotId ? 'it is rendered inside a reactive conditional in the row' : null)
        visit(node.whenTrue, inner)
        visit(node.whenFalse, inner)
        return
      }
      case 'if-statement':
        visit(node.consequent, blocked)
        if (node.alternate) visit(node.alternate, blocked)
        return
      case 'component':
      case 'provider':
        for (const c of node.children) visit(c, blocked ?? "it is rendered inside another component's children")
        return
      case 'async':
        visit(node.fallback, blocked ?? "it is rendered inside another component's children")
        for (const c of node.children) visit(c, blocked ?? "it is rendered inside another component's children")
        return
      default:
        return
    }
  }
  for (const c of children) visit(c, null)
}

/** The `key` attribute the row's key was read from (`extractLoopKey`), when it is on an element. */
function rowKeyAttribute(children: IRNode[]): IRAttribute | null {
  const find = (node: IRNode): IRAttribute | null => {
    switch (node.type) {
      case 'element':
        return node.attrs.find((a) => a.name === 'key') ?? null
      case 'conditional':
        return find(node.whenTrue)
      case 'fragment': {
        const first = node.children.find(
          (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
        )
        return first ? find(first) : null
      }
      default:
        return null
    }
  }
  const first = children.find((c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim()))
  return first ? find(first) : null
}

function loopBodyItemConditional(children: IRNode[]): IRConditional | null {
  const real = children.filter(
    (c) => !(c.type === 'text' && typeof c.value === 'string' && !c.value.trim())
  )
  if (real.length !== 1) return null
  const only = real[0]
  if (only.type !== 'conditional') return null
  if (branchHasNoElement(only.whenTrue) || branchHasNoElement(only.whenFalse)) {
    return only
  }
  return null
}

/**
 * Hoist a key expression out of a whole-item conditional for `mapArray`'s
 * keyFn. Ignores element-less branches (they carry no element and thus no
 * key) and requires the rendering branch(es) to agree on the key expression.
 * Returns `null` when no key can be determined.
 */
function extractItemConditionalKey(cond: IRConditional): string | null {
  const a = branchHasNoElement(cond.whenTrue) ? null : extractLoopKey(cond.whenTrue)
  const b = branchHasNoElement(cond.whenFalse) ? null : extractLoopKey(cond.whenFalse)
  if (a !== null && b !== null) {
    return normalizeKeyExpr(a) === normalizeKeyExpr(b) ? a : null
  }
  return a ?? b
}

// =============================================================================
// `.map()` / `.flatMap()` lowering (#3424)
//
// `transformMapCall` is a coordinator over one function per decision the
// loop lowering makes, in the order the IR needs them:
//
//   1. `resolveLoopSource`        — which array is iterated, and what the
//                                   receiver chain lifted out of it
//   2. `resolveLoopRowParams`     — the names a row binds (item / index /
//                                   destructure paths)
//   3. `transformLoopCallbackBody` — the row's children, preamble and
//                                   flatMap carrier, under the row's scope
//   4. `refuseUnloweredJsxCallback` — the sound-or-loud structural net
//   5. `resolveLoopKey`           — the keyFn and the key attribute stamp
//   6. `applyPreambleBuilderPasses` / `markPreambleReactivity` — the
//                                   preamble's after-the-fact wiring
//   7. `classifyLoopArray`        — static vs. reconciled rendering
//
// Every helper keeps the exact statement order of the single function it was
// carved from, so diagnostics, slot ids and marker ids are emitted in the
// same sequence as before. The helpers are exported for their unit tests
// (`__tests__/map-call-decisions.test.ts`) and are not part of the package's
// public surface.
// =============================================================================

/** The `/* @client *\/` escape every DSL-only refusal below offers, for an expression position. */
const CLIENT_ONLY_EXPRESSION_SUGGESTION = 'Add /* @client */ to evaluate this expression on the client only'
/** The same escape, worded for a whole loop. */
const CLIENT_ONLY_LOOP_SUGGESTION = 'Add /* @client */ to render this loop on the client only'

/**
 * The loop's SOURCE after the receiver chain is recognised: the array
 * expression the loop iterates (`array`, its `_p.`-rewritten `templateArray`
 * twin, and the AST node it was read from), plus whatever the chain lifted
 * out of it — the filter predicate, the sort comparator, their order, and
 * the `.entries()` / `Object.entries()` iteration shape.
 */
export interface LoopSourcePlan {
  array: string
  templateArray: string | undefined
  /**
   * AST node `array` was read from, so the static-array decision can run
   * `exprHasFunctionCalls` on it. Starts as the full map source, which
   * matches the plain-`.map()` fallback.
   */
  arrayExpr: ts.Expression
  filterPredicate: FilterPredicateResult | undefined
  sortComparator: IRLoopSort | undefined
  chainOrder: 'filter-sort' | 'sort-filter' | undefined
  iterationShape: 'entries' | 'keys' | undefined
  objectIteration: 'entries' | 'keys' | 'values' | undefined
  /** `array` needs an empty fallback to keep a `?.` of the source (`optional-loop-source.ts`). */
  losesOptionalLink: boolean
}

/**
 * Strip an iterator wrapper off the map source and record its shape.
 *
 * `.entries()` / `.keys()` / `.values()` (the array instance-method form) is
 * stripped so adapters emit the right loop variable bindings; `.values()` is
 * a no-op (same as plain `.map()`) so it's stripped but not recorded. The
 * STATIC `Object.entries(x)` / `.keys(x)` / `.values(x)` form (#2168
 * object-entries-map) is a SEPARATE shape — see `isObjectIteratorCall`'s and
 * `IRLoop.objectIteration`'s docstrings — and there `'values'` DOES need
 * recording (`x` itself isn't iterable as a plain object). The inner
 * expression feeds the filter/sort chain detection. It is widened to
 * `ts.Expression` since `isObjectIteratorCall`'s stripped argument can be
 * any expression (`x ?? {}`, not just a `LeftHandSideExpression`).
 */
function stripIteratorWrapper(mapSource: ts.LeftHandSideExpression): {
  chainSource: ts.Expression
  iterationShape: LoopSourcePlan['iterationShape']
  objectIteration: LoopSourcePlan['objectIteration']
} {
  const iteratorInfo = isIteratorShapeCall(mapSource)
  if (iteratorInfo) {
    const iterationShape =
      iteratorInfo.shape === 'entries' ? 'entries'
      : iteratorInfo.shape === 'keys' ? 'keys'
      : undefined
    return { chainSource: iteratorInfo.array, iterationShape, objectIteration: undefined }
  }
  const objectIteratorInfo = isObjectIteratorCall(mapSource)
  if (objectIteratorInfo) {
    return {
      chainSource: objectIteratorInfo.object,
      iterationShape: undefined,
      objectIteration: objectIteratorInfo.shape,
    }
  }
  return { chainSource: mapSource, iterationShape: undefined, objectIteration: undefined }
}

/** `x`, `a.b`, `props.a.b`: a read that runs nothing and copies nothing. */
function isPlainPath(expr: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(expr)) return isPlainPath(expr.expression)
  return ts.isIdentifier(expr)
}

/** Whether `node` is the test of a branch that picks which element the row renders. */
function picksElement(node: ts.Node): boolean {
  const { parent } = node
  const isTest = ts.isIfStatement(parent) ? parent.expression === node
    : ts.isConditionalExpression(parent) ? parent.condition === node
    : ts.isBinaryExpression(parent) && parent.left === node
      && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  return isTest && containsJsx(parent) && rendersOnlyElements(parent)
}

/**
 * Whether the server render evaluates the read at `id` directly: in a JSX child
 * or a non-`on*`, non-`ref` attribute, of intrinsic elements all the way up to
 * `callback`, or with `tests` in a test that picks the row's element, outside any function and any `/* @client *\/` expression.
 */
function isServerRenderedRead(id: ts.Identifier, callback: ts.Node, sourceFile: ts.SourceFile, tests: boolean): boolean {
  let inJsx = false
  for (let node: ts.Node = id; node !== callback && node.parent; node = node.parent) {
    if (ts.isFunctionLike(node)) return false
    inJsx ||= tests && picksElement(node)
    if (ts.isJsxExpression(node)) {
      if (node.expression && hasLeadingClientDirective(node.expression, sourceFile)) return false
      inJsx = true
    } else if (ts.isJsxAttribute(node)) {
      if (/^(on[A-Z]|ref$)/.test(node.name.getText(sourceFile))) return false
    } else if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName
      if (!ts.isIdentifier(tag) || !/^[a-z]/.test(tag.text)) return false
    }
  }
  return inJsx
}

/** Whether `node` returns from the function it is written in. */
function containsReturn(node: ts.Node): boolean {
  if (ts.isReturnStatement(node)) return true
  return !ts.isFunctionLike(node) && (ts.forEachChild(node, child => containsReturn(child) || undefined) ?? false)
}

/** Whether evaluating `parent` always evaluates its child `node`. An unlisted parent answers false. */
function alwaysEvaluates(parent: ts.Node, node: ts.Node): boolean {
  if (ts.isConditionalExpression(parent)) return parent.condition === node
  if (ts.isIfStatement(parent)) return parent.expression === node
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind
    return parent.left === node || (op !== ts.SyntaxKind.AmpersandAmpersandToken
      && op !== ts.SyntaxKind.BarBarToken && op !== ts.SyntaxKind.QuestionQuestionToken)
  }
  if (ts.isBlock(parent)) {
    return !parent.statements.slice(0, parent.statements.indexOf(node as ts.Statement)).some(containsReturn)
  }
  if (ts.isCallExpression(parent) || ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) {
    return !ts.isOptionalChain(parent)
  }
  return ts.isJsxExpression(parent) || ts.isJsxElement(parent) || ts.isJsxSelfClosingElement(parent)
    || ts.isJsxOpeningElement(parent) || ts.isJsxFragment(parent) || ts.isJsxAttributes(parent)
    || ts.isJsxAttribute(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)
    || ts.isTemplateExpression(parent) || ts.isTemplateSpan(parent) || ts.isPrefixUnaryExpression(parent)
    || ts.isVariableDeclaration(parent) || ts.isVariableDeclarationList(parent)
    || ts.isVariableStatement(parent) || ts.isReturnStatement(parent)
}

/** Whether every row that runs `callback` evaluates the read at `id`. */
function isAlwaysEvaluated(id: ts.Node, callback: ts.Node): boolean {
  for (let node = id; node !== callback && node.parent; node = node.parent) {
    if (node.parent !== callback && !alwaysEvaluates(node.parent, node)) return false
  }
  return true
}

/** Every name a declaration's binding pattern declares. */
function declaredNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap(element => ts.isOmittedExpression(element) ? [] : declaredNames(element.name))
}

/**
 * The locals a block callback declares from `position`, directly or through an
 * earlier such local (`const pos = i; const next = pos + 1`).
 */
function localsReadingPosition(
  body: ts.ConciseBody, position: string, ignored: (id: ts.Identifier) => boolean,
): Set<string> {
  const derived = new Set<string>()
  if (!ts.isBlock(body)) return derived
  for (const statement of body.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!initializer) continue
      const reads = extractFreeIdentifiersFromNode(initializer, undefined, id => hasLexicalBinding(id, statement) || ignored(id))
      if (!reads.has(position) && ![...derived].some(local => reads.has(local))) continue
      for (const local of declaredNames(name)) derived.add(local)
    }
  }
  return derived
}

/**
 * Whether the callback's body reads its second param, the row's position: not
 * a same-named declaration of a nested scope, a key or markup. With
 * `renderedIn`, only a read {@link isServerRenderedRead} accepts counts, of
 * the param or of a local declared from it. `widened` also counts a test that
 * picks the row's element, and drops a read some rows never evaluate.
 */
function readsRowPosition(callback: ts.Expression | undefined, renderedIn?: ts.SourceFile, widened = false): boolean {
  if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return false
  const position = callback.parameters[1]?.name
  if (!position || !ts.isIdentifier(position)) return false
  const { body } = callback
  const unevaluated = (id: ts.Identifier) => widened && !isAlwaysEvaluated(id, callback)
  const skipped = (id: ts.Identifier, below: ts.Node) => isJsxMarkupName(id) || hasLexicalBinding(id, below)
    || unevaluated(id) || (renderedIn !== undefined && !isServerRenderedRead(id, callback, renderedIn, widened))
  if (extractFreeIdentifiersFromNode(body, undefined, id => skipped(id, callback)).has(position.text)) return true
  if (renderedIn === undefined) return false
  const locals = localsReadingPosition(body, position.text, unevaluated)
  if (locals.size === 0) return false
  // The body declares these names itself, so only a scope below it shadows one.
  const reads = extractFreeIdentifiersFromNode(body, undefined, id => skipped(id, body))
  return [...locals].some(local => reads.has(local))
}

/**
 * Whether every member of `type` is declared as a keyed object (a `Record`, an
 * interface, an object type), so never an array, a string or `any`.
 */
function isKeyedObjectType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.isUnion()) return type.types.every(member => isKeyedObjectType(member, checker))
  if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) return false
  if (checker.isArrayType(type) || checker.isTupleType(type) || type.getProperty('length')) return false
  return type.getProperties().length > 0 || checker.getIndexInfosOfType(type).length > 0
}

/**
 * The read under `source`'s `()`, `!` and `?? {}` / `|| {}` wrappers, when it
 * is a name or property path, or a call of a name with no arguments. Null for any
 * other spelling, `as` and `satisfies` included.
 */
function wrappedRead(source: ts.Expression): ts.Expression | null {
  if (ts.isParenthesizedExpression(source) || ts.isNonNullExpression(source)) return wrappedRead(source.expression)
  if (ts.isBinaryExpression(source)) {
    const op = source.operatorToken.kind
    const fallback = op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken
    return fallback && ts.isObjectLiteralExpression(source.right) && source.right.properties.length === 0
      ? wrappedRead(source.left)
      : null
  }
  if (ts.isCallExpression(source)) {
    return source.arguments.length === 0 && ts.isIdentifier(source.expression) ? source : null
  }
  return isPlainPath(source) ? source : null
}

/** Whether an array can be passed as `type`: numeric keys (a template-literal key may be one), or an index of `any`. */
function admitsArray(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (type.isUnion()) return type.types.some(member => admitsArray(member, checker))
  return type.getProperties().some(property => String(Number(property.name)) === property.name)
    || checker.getIndexInfosOfType(type).some(info =>
      (info.keyType.flags & (ts.TypeFlags.Number | ts.TypeFlags.TemplateLiteral)) !== 0 || (info.type.flags & ts.TypeFlags.Any) !== 0)
}

/** {@link isKeyedObjectType} of `read` past `undefined`, and no array passes for it. */
function readsOnlyKeyedObject(read: ts.Expression, checker: ts.TypeChecker): boolean {
  const type = checker.getNonNullableType(checker.getTypeAtLocation(read))
  return isKeyedObjectType(type, checker) && !admitsArray(type, checker)
}

/**
 * Whether a `.map()` directly over `Object.<method>(x)` keeps the authored call
 * as an ordinary array `.map()`, because stripping it loses the second param:
 * `index` binds the entry's key, or no row position at all. `entries` over a
 * name or property path keeps it for any read of that param, and `keys` /
 * `values` over one typed as a keyed object for a read the server renders
 * ({@link isServerRenderedRead}; over an array the key is the position).
 *
 * Beyond those, a template adapter may render the stripped loop correctly, so
 * the call is kept only where it cannot: rows that are all elements, a read
 * every row evaluates (a test that picks the element counts), a source spelled
 * as {@link wrappedRead} accepts and, for `keys` / `values`, a type no array
 * passes for.
 */
function keepsObjectCall(
  node: ts.CallExpression,
  stripped: ReturnType<typeof stripIteratorWrapper>,
  ctx: TransformContext,
): boolean {
  const { objectIteration, chainSource } = stripped
  if (!objectIteration || (node.expression as ts.PropertyAccessExpression).name.text !== 'map') return false
  const callback = node.arguments[0]
  const checker = ctx.analyzer.checker
  if (isPlainPath(chainSource)) {
    if (objectIteration === 'entries') return readsRowPosition(callback)
    if (!checker) return false
    if (isKeyedObjectType(checker.getTypeAtLocation(chainSource), checker)
      && readsRowPosition(callback, ctx.sourceFile)) return true
  }
  const read = wrappedRead(chainSource)
  if (!read || !readsRowPosition(callback, ctx.sourceFile, true)) return false
  if (objectIteration !== 'entries' && !(checker && readsOnlyKeyedObject(read, checker))) return false
  // `readsRowPosition` accepted the callback, so it is a function with a body.
  return rendersOnlyElements((callback as ts.ArrowFunction).body)
}

/**
 * An off-subset comparator / predicate stays in the array string for client
 * / SSR evaluation. The diagnostic is raised only when the target adapter's
 * runtime can't run the callback body verbatim (DSL); a JS-runtime adapter
 * runs it, so rejecting it would be a universal error for a DSL-only limit.
 * See spec/callback-fidelity.md.
 */
function refuseOffSubsetCallback(
  kind: 'sort' | 'filter',
  callback: ts.Expression,
  unsupportedReason: string | undefined,
  ctx: TransformContext,
  isClientOnly: boolean,
): void {
  if (isClientOnly || !unsupportedReason) return
  if (ctx.analyzer.acceptsCallbackBody?.(kind) ?? false) return
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN,
      getSourceLocation(callback, ctx.sourceFile, ctx.filePath),
      {
        message: `Expression cannot be compiled to marked template: ${unsupportedReason}`,
        suggestion: {
          message: CLIENT_ONLY_EXPRESSION_SUGGESTION,
        },
      }
    )
  )
}

/** Binds `array` / `templateArray` / `arrayExpr` on the plan from one AST node. */
type SetLoopArray = (expr: ts.Expression) => void

/**
 * Outermost call is a sort: `sort().map()` or `filter().sort().map()`.
 * A comparator the catalogue can't model keeps the whole chain (sort and
 * filter alike) in the array string for client evaluation.
 */
function resolveSortOuterChain(
  sortInfo: NonNullable<ReturnType<typeof isSortCall>>,
  mapSource: ts.Expression,
  plan: LoopSourcePlan,
  setArray: SetLoopArray,
  ctx: TransformContext,
  isClientOnly: boolean,
): void {
  const innerFilter = isFilterCall(sortInfo.array)
  const sortExtraction = extractSortComparator(sortInfo.callback, sortInfo.method, ctx)
  if (isClientOnly || !sortExtraction.result) {
    refuseOffSubsetCallback('sort', sortInfo.callback, sortExtraction.unsupportedReason, ctx, isClientOnly)
    // Keep sort (and filter if present) in array string for client evaluation
    setArray(mapSource)
    return
  }
  plan.sortComparator = sortExtraction.result
  if (!innerFilter) {
    // Simple sort().map()
    setArray(sortInfo.array)
    return
  }
  // filter().sort().map() pattern
  plan.chainOrder = 'filter-sort'
  const filterExtraction = extractFilterPredicate(innerFilter.callback, ctx)
  if (isClientOnly || !filterExtraction.result) {
    refuseOffSubsetCallback('filter', innerFilter.callback, filterExtraction.unsupportedReason, ctx, isClientOnly)
    // Keep entire chain in array for client evaluation
    setArray(mapSource)
    plan.sortComparator = undefined
    plan.chainOrder = undefined
    return
  }
  setArray(innerFilter.array)
  plan.filterPredicate = filterExtraction.result
}

/**
 * Outermost call is a filter: `filter().map()` or `sort().filter().map()`.
 * An off-subset predicate keeps the whole chain in the array string; an
 * off-subset INNER sort keeps only the sort there and still lifts the filter.
 */
function resolveFilterOuterChain(
  filterInfo: NonNullable<ReturnType<typeof isFilterCall>>,
  mapSource: ts.Expression,
  plan: LoopSourcePlan,
  setArray: SetLoopArray,
  ctx: TransformContext,
  isClientOnly: boolean,
): void {
  const innerSort = isSortCall(filterInfo.array)
  const filterExtraction = extractFilterPredicate(filterInfo.callback, ctx)
  if (isClientOnly || !filterExtraction.result) {
    refuseOffSubsetCallback('filter', filterInfo.callback, filterExtraction.unsupportedReason, ctx, isClientOnly)
    // Keep filter (and sort if present) in array for client evaluation
    setArray(mapSource)
    return
  }
  plan.filterPredicate = filterExtraction.result
  if (!innerSort) {
    // Simple filter().map(). `setArray` (not a bare `array =` assignment) so
    // `templateArray` carries the `_p.`-rewritten form — the module-scope
    // `template:` lambda can't see init's destructured prop locals, and a
    // bare destructured name there threw `ReferenceError` at runtime (#2222).
    setArray(filterInfo.array)
    return
  }
  // sort().filter().map() pattern
  plan.chainOrder = 'sort-filter'
  const sortExtraction = extractSortComparator(innerSort.callback, innerSort.method, ctx)
  if (isClientOnly || !sortExtraction.result) {
    refuseOffSubsetCallback('sort', innerSort.callback, sortExtraction.unsupportedReason, ctx, isClientOnly)
    // Keep sort in array for client evaluation, but keep filter extracted
    setArray(filterInfo.array)
    return
  }
  plan.sortComparator = sortExtraction.result
  setArray(innerSort.array)
}

/**
 * Decision 1 — recognise the receiver of `.map()` and decide what the loop
 * iterates. Chaining patterns on the map source:
 *
 * 1. `sort().map()` / `toSorted().map()`
 * 2. `filter().map()`
 * 3. `filter().sort().map()` (outermost = sort, inner = filter)
 * 4. `sort().filter().map()` (outermost = filter, inner = sort)
 * 5. `entries().map()` / `keys().map()` / `values().map()`, and the static
 *    `Object.entries(x).map()` family
 *
 * Every branch binds the array through `setArray` so `templateArray`
 * carries the `_p.`-rewritten form (#2222): the plain `.map()` fallback is
 * the most common loop shape and was the primary repro for the
 * bare-destructured-name ReferenceError.
 *
 * @internal exported for unit tests
 */
export function resolveLoopSource(
  node: ts.CallExpression,
  ctx: TransformContext,
  isClientOnly: boolean,
): LoopSourcePlan {
  const propAccess = node.expression as ts.PropertyAccessExpression
  const mapSource = propAccess.expression
  const stripped = stripIteratorWrapper(mapSource)
  const iteration: typeof stripped = keepsObjectCall(node, stripped, ctx)
    ? { chainSource: mapSource, iterationShape: undefined, objectIteration: undefined }
    : stripped
  const plan: LoopSourcePlan = {
    array: '',
    templateArray: undefined,
    arrayExpr: mapSource,
    filterPredicate: undefined,
    sortComparator: undefined,
    chainOrder: undefined,
    iterationShape: iteration.iterationShape,
    objectIteration: iteration.objectIteration,
    losesOptionalLink: false,
  }
  const setArray: SetLoopArray = (expr) => {
    plan.array = ctx.getJS(expr)
    plan.templateArray = rewriteBarePropRefs(plan.array, expr, ctx)
    plan.arrayExpr = expr
  }

  const filterInfo = isFilterCall(iteration.chainSource)
  const sortInfo = isSortCall(iteration.chainSource)
  if (sortInfo) {
    resolveSortOuterChain(sortInfo, mapSource, plan, setArray, ctx, isClientOnly)
  } else if (filterInfo) {
    resolveFilterOuterChain(filterInfo, mapSource, plan, setArray, ctx, isClientOnly)
  } else {
    setArray(iteration.chainSource)
  }
  // `Object.entries(x)` and its siblings are never nullish themselves.
  plan.losesOptionalLink = !(ts.isCallExpression(plan.arrayExpr) && isObjectIteratorCall(plan.arrayExpr))
    && losesOptionalLink(plan.arrayExpr, plan.iterationShape !== undefined)
  return plan
}

/** The names one loop row binds, read off the callback's parameter list. */
export interface LoopRowParams {
  param: string
  paramType: string | undefined
  index: string | null
  indexType: string | undefined
  paramBindings: LoopParamBinding[] | undefined
  /** Node whose checker type is the scalar item-type evidence (`IRLoop.itemType`). */
  itemTypeNode: ts.Node | undefined
}

/**
 * `.entries()` synthesises `[index, value]` — when the callback destructures
 * at most two slots, each a plain name or left empty, the names go straight into
 * `index` and `param` so the loop renders with proper bindings and the BF104
 * destructure-param refusal doesn't fire. `Object.entries(x)` synthesises
 * the SAME `[key, value]` 2-tuple shape (`index` just holds a string key
 * instead of a numeric position), so it reuses this exact extraction.
 * The slots are read by POSITION: a hole (`[, v]`) or a missing trailing slot
 * (`[k]`) takes a name nothing reads, never the other slot's.
 * Returns `null` for any other pattern, which falls through to the standard
 * destructure handling (and BF104 on template adapters).
 */
function entriesTupleBindings(
  pattern: ts.ArrayBindingPattern,
): { index: string; param: string; itemTypeNode: ts.Node | undefined } | null {
  if (pattern.elements.length > 2) return null
  const [first, second] = [0, 1].map(position => {
    const element = pattern.elements[position]
    return element && !ts.isOmittedExpression(element) ? element : undefined
  })
  if (first && !ts.isIdentifier(first.name)) return null
  if (second && !ts.isIdentifier(second.name)) return null
  // A rest slot holds an array, so it can't stand in for the other slot's name.
  if (first?.dotDotDotToken || (second?.dotDotDotToken && !first)) return null
  // A default beside an omitted slot stays in the authored pattern, which the
  // two names cannot carry.
  if ((!first || !second) && (first?.initializer || second?.initializer)) return null
  const key = first?.name as ts.Identifier | undefined
  const value = second?.name as ts.Identifier | undefined
  return { index: key?.text ?? '__bf_k', param: value?.text ?? '__bf_v', itemTypeNode: value }
}

/**
 * Whether every root `node` can render, in any branch, is written as an
 * intrinsic element or is nothing. A component tag is not, and neither is
 * anything that could stand for one (a name, a call): those answer false.
 */
function rendersOnlyElements(node: ts.Node): boolean {
  if (ts.isParenthesizedExpression(node)) return rendersOnlyElements(node.expression)
  if (ts.isJsxElement(node)) return isIntrinsicTag(node.openingElement.tagName)
  if (ts.isJsxSelfClosingElement(node)) return isIntrinsicTag(node.tagName)
  if (ts.isJsxFragment(node)) return node.children.every(rendersOnlyElements)
  if (ts.isJsxText(node)) return true
  if (ts.isJsxExpression(node)) return !node.expression || rendersOnlyElements(node.expression)
  if (ts.isConditionalExpression(node)) {
    return rendersOnlyElements(node.whenTrue) && rendersOnlyElements(node.whenFalse)
  }
  if (ts.isBinaryExpression(node)) {
    // The left of `&&` only decides; of `||` / `??` it can render too.
    const rightOnly = node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    return (rightOnly || rendersOnlyElements(node.left)) && rendersOnlyElements(node.right)
  }
  if (ts.isBlock(node) || ts.isIfStatement(node) || ts.isSwitchStatement(node) || ts.isCaseBlock(node)
    || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
    return ts.forEachChild(node, child =>
      ts.isStatement(child) || ts.isCaseBlock(child) || ts.isCaseOrDefaultClause(child)
        ? !rendersOnlyElements(child) || undefined
        : undefined,
    ) !== true
  }
  if (ts.isReturnStatement(node)) return !node.expression || rendersOnlyElements(node.expression)
  if (ts.isVariableStatement(node)) return true
  return node.kind === ts.SyntaxKind.NullKeyword
}

function isIntrinsicTag(tag: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text)
}

/**
 * Behind a `.filter()`, the keys of `.keys()` are the positions in the filtered
 * array, so `filter(p).keys().map(k => …)` is `filter(p).map((_, k) => …)` and
 * is recorded as that: the row is the element the predicate reads, and `k`
 * counts the kept rows. A callback that also reads a second param keeps the
 * `keys` shape, and so does one that names its param `_`, which a backend may
 * not be able to bind, or whose row is, or may be, a component: a backend
 * builds those rows from the source outside the template. Only `.map()` is
 * read this way.
 */
function readFilteredKeysAsPosition(callback: ts.ArrowFunction, source: LoopSourcePlan, row: LoopRowParams): void {
  if (source.iterationShape !== 'keys' || !source.filterPredicate) return
  if (row.paramBindings || row.param === '_' || readsRowPosition(callback) || !rendersOnlyElements(callback.body)) return
  source.iterationShape = undefined
  row.index = callback.parameters.length > 0 ? row.param : null
  row.indexType = row.paramType
  row.param = '__bf_v'
  row.paramType = undefined
  row.itemTypeNode = undefined
}

/**
 * Whether an unfiltered `keys().map(k => …)` is a shape whose client rows can
 * bind `k` as the position of `__bf_v` in the array. The client loop walks the
 * array itself, so without this `k` is bound to the element. Only an array,
 * an expression body of intrinsic elements, text and expressions, keyed by `k`,
 * outside any other loop.
 */
function keysRowIsArrayPosition(
  callback: ts.ArrowFunction,
  source: LoopSourcePlan,
  row: LoopRowParams,
  key: string | null,
  children: IRNode[],
  ctx: TransformContext,
): boolean {
  if (source.iterationShape !== 'keys' || source.filterPredicate || source.sortComparator) return false
  const checker = ctx.analyzer.checker
  if (callback.parameters.length !== 1 || !ts.isIdentifier(callback.parameters[0].name)) return false
  if (row.param === '_' || row.param === '__bf_v' || key !== row.param || ts.isBlock(callback.body)) return false
  const isElementRow = (node: IRNode): boolean =>
    node.type === 'text' || node.type === 'expression' || (node.type === 'element' && node.children.every(isElementRow))
  return children.length === 1 && children[0].type === 'element' && isElementRow(children[0])
    && !!checker && isArrayValued(checker.getTypeAtLocation(source.arrayExpr), checker)
}

/**
 * Destructured param (`([, cfg]) => ...`, `({ x, y }) => ...`): walk the
 * binding pattern into per-binding accessor paths so the client JS emitter
 * can rewrite references to `__bfItem().path` (#951). Rest elements
 * (`{ a, ...rest }`, `[first, ...tail]`) lower into a residual-object /
 * `.slice(n)` accessor at each reference. Only computed property keys remain
 * unsupported — those raise `BF025` and the emitter falls back to the #950
 * body-entry unwrap.
 */
function loopParamBindingsOrRefuse(
  firstParam: ts.ParameterDeclaration,
  ctx: TransformContext,
): LoopParamBinding[] | undefined {
  const bindingResult = extractLoopParamBindings(firstParam.name, ctx.analyzer.checker)
  if (bindingResult && !Array.isArray(bindingResult)) {
    ctx.analyzer.errors.push(
      createError(ErrorCodes.UNSUPPORTED_DESTRUCTURE_REST,
        getSourceLocation(firstParam, ctx.sourceFile, ctx.filePath),
      )
    )
    return undefined
  }
  return Array.isArray(bindingResult) ? bindingResult : undefined
}

/**
 * Decision 2 — the names a row binds: the item param (and its type text),
 * the index param, and the destructure accessor paths. An `.entries()`
 * shape takes its index from the 2-tuple destructure instead of a second
 * parameter.
 *
 * @internal exported for unit tests
 */
export function resolveLoopRowParams(
  callback: ts.ArrowFunction,
  source: Pick<LoopSourcePlan, 'iterationShape' | 'objectIteration' | 'filterPredicate' | 'arrayExpr'>,
  ctx: TransformContext,
): LoopRowParams {
  const row: LoopRowParams = {
    param: 'item',
    paramType: undefined,
    index: null,
    indexType: undefined,
    paramBindings: undefined,
    itemTypeNode: undefined,
  }
  const isEntriesShape = source.iterationShape === 'entries' || source.objectIteration === 'entries'
  if (callback.parameters.length > 0) {
    const firstParam = callback.parameters[0]
    row.itemTypeNode = firstParam
    row.param = firstParam.name.getText(ctx.sourceFile)
    if (firstParam.type) {
      row.paramType = firstParam.type.getText(ctx.sourceFile)
    }
    const tuple = isEntriesShape && ts.isArrayBindingPattern(firstParam.name)
      ? entriesTupleBindings(firstParam.name)
      : null
    if (tuple) {
      // Fully resolved into index + param by the iteration shape — no
      // paramBindings.
      row.index = tuple.index
      row.param = tuple.param
      row.itemTypeNode = tuple.itemTypeNode
      // The annotation types the whole pair, not the value name.
      row.paramType = undefined
    } else {
      row.paramBindings = loopParamBindingsOrRefuse(firstParam, ctx)
    }
  }
  if (callback.parameters.length > 1 && !isEntriesShape) {
    const secondParam = callback.parameters[1]
    row.index = secondParam.name.getText(ctx.sourceFile)
    if (secondParam.type) {
      row.indexType = secondParam.type.getText(ctx.sourceFile)
    }
  }
  // `([, v], i)`: the left-out key is the position, so `i` names the row index.
  // Not behind a `.filter()`, lifted out or left in the array expression.
  const position = callback.parameters[1]?.name
  if (
    source.iterationShape === 'entries' && !source.filterPredicate && !isIteratorShapeCall(source.arrayExpr)
    && row.index === '__bf_k' && row.param !== '__bf_v'
    && position && ts.isIdentifier(position) && readsRowPosition(callback)
  ) {
    row.index = position.text
  }
  return row
}

/** What one `.map()` callback body lowers to. */
export interface LoopBodyLowering {
  children: IRNode[]
  /**
   * Structured pre-return statements of a block-body callback (Stage 3 root
   * cure): JS text + compiled JSX leaves as segments, plus the raw TSX for
   * JSX-runtime SSR and the declared names (D5 key guard, {out} join).
   */
  preamble: MapCallbackPreamble | undefined
  flatMapCallback: FlatMapCallback | undefined
}

/**
 * Logical control flow (`cond && <X/>`, `a ?? themeLogo()`) as the map
 * body. This is not a JSX literal, ternary, or block, so without this the
 * dispatch would leave `children` empty and the whole `.map(...)` would fall
 * through to the reactive-text path — emitting the callback verbatim. That
 * left inline JSX uncompiled and module-level JSX helpers undeclared
 * (ReferenceError at hydration, #1665). Route the logical body through the
 * shared JSX expression transformer, which lowers it into an IRConditional
 * and inlines any JSX helper, exactly like the ternary form.
 *
 * Scoped deliberately to logical operators that actually render JSX (inline
 * literal or a tracked helper call): a bare call body (`map(t =>
 * renderItem(t))`) stays on the existing reactive-text path that #546 owns,
 * and a scalar logical body (`t.active && t.label`) keeps rendering its
 * value.
 */
function transformRenderableLogicalBody(
  expr: ts.Expression,
  ctx: TransformContext,
  isClientOnly: boolean,
): IRNode[] {
  if (!ts.isBinaryExpression(expr)) return []
  const op = expr.operatorToken.kind
  if (
    op !== ts.SyntaxKind.AmpersandAmpersandToken &&
    op !== ts.SyntaxKind.BarBarToken &&
    op !== ts.SyntaxKind.QuestionQuestionToken
  ) {
    return []
  }
  if (!containsJsxInExpression(expr) && !callsJsxHelper(expr, ctx)) return []
  const transformed = transformJsxExpression(expr, ctx, isClientOnly)
  return transformed ? [transformed] : []
}

/**
 * An expression-bodied callback (parentheses stripped): a JSX literal, a
 * ternary (`items.map(item => cond ? <A/> : <B/>)`), a flatMap array
 * literal (`items.flatMap(item => [<A/>, <B/>])`), or a renderable logical
 * expression.
 */
function transformLoopExpressionBody(
  body: ts.Expression,
  ctx: TransformContext,
  isClientOnly: boolean,
  method: 'map' | 'flatMap',
): IRNode[] {
  let inner = body
  while (ts.isParenthesizedExpression(inner)) {
    inner = inner.expression
  }
  if (ts.isJsxElement(inner) || ts.isJsxSelfClosingElement(inner) || ts.isJsxFragment(inner)) {
    const transformed = transformNode(inner, ctx)
    return transformed ? [transformed] : []
  }
  if (ts.isConditionalExpression(inner)) {
    return [transformConditional(inner, ctx)]
  }
  if (method === 'flatMap' && ts.isArrayLiteralExpression(inner)) {
    return transformArrayLiteralChildren(inner, ctx)
  }
  return transformRenderableLogicalBody(inner, ctx, isClientOnly)
}

/**
 * #2447 — a DSL adapter cannot execute `preamble.segments` (JS text), so it
 * lowers `declarations` (one per-row local each) and the row markup reads
 * them as locals. When the preamble isn't fully declarable there is nothing
 * to lower, and the adapter used to emit the row anyway, reading names it
 * never assigned: the class rendered empty, on every DSL backend, with no
 * diagnostic. Refuse loudly instead, with the same `/* @client *\/` escape as
 * the array-builder and flatMap gates.
 */
function refuseUndeclarablePreamble(
  preamble: MapCallbackPreamble,
  loc: SourceLocation,
  message: string,
  ctx: TransformContext,
  isClientOnly: boolean,
): void {
  if (preamble.declarations) return
  if (isClientOnly) return
  if (ctx.analyzer.acceptsCallbackBody?.('map') ?? false) return
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, loc, {
      message,
      suggestion: {
        message: CLIENT_ONLY_EXPRESSION_SUGGESTION,
      },
    })
  )
}

/**
 * Multi-return JSX block body (if/else-if chain or a `switch`, including
 * fallthrough case labels, optionally preceded by a `const`/`let` preamble)
 * — fold to a nested IRConditional so the loop renders each branch's
 * compiled template. Tried BEFORE the single-return path: otherwise the
 * trailing `return <fallback/>` would claim the single-return arm and the
 * leading `if (...) return <A/>` would leak verbatim into the map preamble
 * (the silent-verbatim-leak this fixes). Stage 2 of
 * spec/callback-fidelity.md. A branch-local `const` (inside a branch
 * block/case) or a statement-level nested loop is not folded
 * (`extractMultiReturnJsxBranches` returns null) and falls through to the
 * single-return path.
 *
 * The leading const/let preamble is emitted once per iteration, ahead of
 * the conditional — the same carrier the single-return path uses. A
 * JS-runtime adapter (and the browser under /* @client *\/) runs it
 * verbatim. The DSL refusal was narrowed by #2447: it used to refuse EVERY
 * branch preamble on a DSL target, on the premise that a loop-local can't
 * be carried into a conditional branch template. That premise stopped
 * holding once `declarations` lower to a per-row local — the fold emits the
 * conditional INSIDE the loop body, so a local declared ahead of it is in
 * scope in both arms (`{{$label := bf_upper .Kind}}{{if .On}}…{{$label}}…
 * {{else}}…`). What remains is the hazard for a preamble that CANNOT be
 * declared: nothing lowers, both branches read an unassigned name. So the
 * refusal keys off the same condition as the single-return gate.
 */
function lowerMultiReturnLoopBody(
  body: ts.Block,
  ctx: TransformContext,
  isClientOnly: boolean,
): Pick<LoopBodyLowering, 'children' | 'preamble'> | null {
  const multiReturn = extractMultiReturnJsxBranches(body, true)
  if (!multiReturn || multiReturn.branches.length === 0) return null
  const loc = getSourceLocation(body, ctx.sourceFile, ctx.filePath)
  const children = [foldMultiReturnBranches(multiReturn, ctx, loc, ctx.getJS)]
  const pre = multiReturn.preamble ?? []
  if (pre.length === 0) return { children, preamble: undefined }
  const preamble = preambleFromValueStatements(pre, ctx, body.statements)
  refuseUndeclarablePreamble(
    preamble,
    loc,
    'A .map() callback body with a preamble before its branches cannot be ' +
      'lowered to a template: the preamble is not a sequence of value ' +
      'declarations, so this backend has no per-row local to carry into the ' +
      'branches.',
    ctx,
    isClientOnly,
  )
  return { children, preamble }
}

/**
 * #2482 Stage 1a Commit 2 — the preamble-shadow scope window. The STRUCTURED
 * preamble (`MapCallbackPreamble`, built by `preambleFromValueStatements` /
 * `buildPreambleSegments` inside `run`) isn't known until well after the
 * return expression is transformed. But `transformNode(returnExpr, ctx)`
 * walks the return expression's own child expressions RIGHT THEN, so a
 * preamble-declared local shadowing an outer const/prop must already be
 * bound in `ctx.scope`, or `tryResolveTemplateSpanFromConst` /
 * `tryResolveIdentifierAsTemplateLiteral` / `rewriteBarePropRefs` bake the
 * OUTER value into every row instead of leaving the row-local unresolved
 * (#2222-family, the const/prop-shadow bug class).
 *
 * Fix: a lightweight declared-names-only pre-scan — the exact same
 * "statements before the return" shape the preamble collectors scan —
 * re-enters the row's `BindingScope` frame (off `savedScope`, the pre-loop
 * parent, so this REPLACES the param/index-only frame rather than stacking
 * a second one) with the preamble included, for the duration of `run`.
 * Restored to the preamble-less row scope right after: everything past this
 * window (the flatMap fallbacks and the rest of the loop lowering) must keep
 * observing EXACTLY the old (Commit 1) membership, since slotId-allocation
 * classifiers there read `ctx.scope.valueBoundNames()`, which never included
 * preamble names to begin with — only shadow guards need the widened view,
 * and only for this window.
 */
function withPreambleRowScope<T>(
  ctx: TransformContext,
  savedScope: BindingScope,
  row: LoopRowParams,
  body: ts.Block,
  returnStmt: ts.ReturnStatement,
  run: () => T,
): T {
  const preambleNames = new Set<string>()
  for (const stmt of body.statements) {
    if (stmt === returnStmt) break
    collectPreambleDeclaredNames(stmt, preambleNames)
  }
  if (preambleNames.size === 0) return run()
  const rowScopeBeforePreamble = ctx.scope
  ctx.scope = savedScope.enterLoopRow({
    param: row.param,
    index: row.index,
    paramBindings: row.paramBindings,
    preamble: { declaredNames: [...preambleNames] },
  })
  try {
    return run()
  } finally {
    // Window closed — restore the preamble-less row scope.
    ctx.scope = rowScopeBeforePreamble
  }
}

/**
 * Stage 3 of spec/callback-fidelity.md — the first statement before the
 * `return` that *constructs* JSX (the classic `const out = []; for (const c
 * of it.cells) out.push(<td>{c}</td>); return <tr>{out}</tr>` array-builder).
 * Scans only statements the preamble collector would reach — those *before*
 * `returnStmt` (it `break`s at the return). JSX in unreachable post-return
 * dead code is never spliced into the preamble, so it is not part of the
 * leak and must not trip the refusal.
 */
function findJsxBuildingPreambleStatement(
  body: ts.Block,
  returnStmt: ts.ReturnStatement,
): ts.Statement | undefined {
  for (const stmt of body.statements) {
    if (stmt === returnStmt) break
    if (containsJsxInExpression(stmt)) return stmt
  }
  return undefined
}

/**
 * Stage 3 / D4 (spec/callback-fidelity.md) — a `.map()` body that builds
 * JSX in a statement before its `return`. The preamble collector
 * reconstructs each statement with `ctx.getJS`, which strips *types* but not
 * JSX, so the raw `<td>{c}</td>` would splice verbatim into the emitted
 * client bundle — invalid JS, a silent syntax-error leak with no diagnostic.
 *
 * A JS-runtime adapter runs the callback body verbatim — each JSX leaf
 * lowers to a template-literal HTML string, the imperative control flow runs
 * as-is, and the element-array child ({out}) is joined into the row. A DSL
 * template runtime can't do this, so it refuses with the /* @client *\/
 * escape (which renders the loop client-only, where the browser — always JS
 * — runs the same body). Mirrors the const-preamble gate and the Stage-1
 * filter/sort sites (all consult `acceptsCallbackBody`).
 */
function lowerJsxBuildingPreamble(
  body: ts.Block,
  returnStmt: ts.ReturnStatement,
  jsxPreambleStmt: ts.Statement,
  children: IRNode[],
  ctx: TransformContext,
  isClientOnly: boolean,
): MapCallbackPreamble | undefined {
  const jsRuntime = isClientOnly || (ctx.analyzer.acceptsCallbackBody?.('map') ?? false)
  if (children.length === 0) {
    // The return shape produced no loop children (a bare identifier `return
    // out`, a ternary, any non-element return): there is no single template
    // root to host the built elements, so the loop IR can't exist and the
    // fallback would splice the raw callback — JSX included — verbatim into
    // an expression anchor (a silent leak on EVERY tier, /* @client */
    // included). Refuse loudly with restructuring guidance; the return-shape
    // holes pinned by map-body-no-silent-divergence.test.ts close here.
    ctx.analyzer.errors.push(
      createError(
        ErrorCodes.UNSUPPORTED_JSX_PATTERN,
        getSourceLocation(jsxPreambleStmt, ctx.sourceFile, ctx.filePath),
        {
          message:
            'A .map() callback that builds JSX in a statement before its ' +
            '`return` must return a single JSX element that embeds the ' +
            'built array — this return shape has no element root to host it.',
          suggestion: {
            message:
              'Wrap the result in one element root, e.g. `return <tr key={item.id}>{out}</tr>`.',
          },
        }
      )
    )
    return undefined
  }
  if (!jsRuntime) {
    ctx.analyzer.errors.push(
      createError(
        ErrorCodes.UNSUPPORTED_JSX_PATTERN,
        getSourceLocation(jsxPreambleStmt, ctx.sourceFile, ctx.filePath),
        {
          message:
            'A .map() callback that builds JSX in a statement before its ' +
            '`return` (for example pushing elements into an array in a loop) ' +
            'cannot be lowered to a template on this backend.',
          suggestion: {
            message: CLIENT_ONLY_LOOP_SUGGESTION,
          },
        }
      )
    )
    return undefined
  }
  const collected = buildPreambleSegments(body.statements, returnStmt, ctx)
  if (collected.refusalNode) {
    // A leaf carries wiring the verbatim path can't render (event handler,
    // component, nested loop, reactive slot, spread), or sits inside a
    // template literal (a segment boundary there would split the literal's
    // lexical state for downstream text transforms). Refuse loudly (D-E)
    // rather than emit a silently-degraded node.
    ctx.analyzer.errors.push(
      createError(
        ErrorCodes.UNSUPPORTED_JSX_PATTERN,
        getSourceLocation(collected.refusalNode, ctx.sourceFile, ctx.filePath),
        {
          message:
            'A JSX element built in a .map() callback preamble cannot carry ' +
            'event handlers, components, nested loops, or reactive expressions, ' +
            'and cannot sit inside a template literal — the verbatim render ' +
            'path builds it once, with no reactive wiring.',
          suggestion: {
            message:
              'Return the element directly (not through a preamble variable), ' +
              'or add /* @client */ to render the loop on the client only.',
          },
        }
      )
    )
    return undefined
  }
  return collected.preamble
}

/**
 * A value-only preamble (`(item) => { const label = ...; return <div>{label}
 * </div> }`): every statement before the `return`, carried as value
 * declarations, with the #2447 DSL gate.
 */
function lowerValuePreamble(
  body: ts.Block,
  returnStmt: ts.ReturnStatement,
  ctx: TransformContext,
  isClientOnly: boolean,
): MapCallbackPreamble | undefined {
  const valueStmts: ts.Statement[] = []
  for (const stmt of body.statements) {
    if (stmt === returnStmt) break
    valueStmts.push(stmt)
  }
  if (valueStmts.length === 0) return undefined
  const preamble = preambleFromValueStatements(valueStmts, ctx, body.statements)
  refuseUndeclarablePreamble(
    preamble,
    getSourceLocation(body, ctx.sourceFile, ctx.filePath),
    'A .map() callback preamble that is not a sequence of value ' +
      'declarations cannot be lowered to a template: this backend can ' +
      'declare a per-row local, but cannot run arbitrary statements per row.',
    ctx,
    isClientOnly,
  )
  return preamble
}

/**
 * Single-return block body: the returned JSX element (parentheses stripped)
 * becomes the row, and the statements before the `return` become the
 * preamble — the JSX-building carrier when one of them constructs JSX, the
 * value-declaration carrier otherwise.
 */
function lowerSingleReturnLoopBody(
  body: ts.Block,
  returnStmt: ts.ReturnStatement,
  ctx: TransformContext,
  isClientOnly: boolean,
): Pick<LoopBodyLowering, 'children' | 'preamble'> {
  let returnExpr = returnStmt.expression as ts.Expression
  while (ts.isParenthesizedExpression(returnExpr)) {
    returnExpr = returnExpr.expression
  }
  let children: IRNode[] = []
  if (ts.isJsxElement(returnExpr) || ts.isJsxSelfClosingElement(returnExpr) || ts.isJsxFragment(returnExpr)) {
    const transformed = transformNode(returnExpr, ctx)
    if (transformed) {
      children = [transformed]
    }
  }
  const jsxPreambleStmt = findJsxBuildingPreambleStatement(body, returnStmt)
  const preamble = jsxPreambleStmt
    ? lowerJsxBuildingPreamble(body, returnStmt, jsxPreambleStmt, children, ctx, isClientOnly)
    : lowerValuePreamble(body, returnStmt, ctx, isClientOnly)
  return { children, preamble }
}

/**
 * A block-bodied callback: the multi-return fold first, then the
 * single-return path (under the preamble-shadow scope window), then the
 * flatMap block fallback. A pure single-`return <call>` projection is NOT
 * taken by that fallback — it lowers to neutral IR in
 * `applyFlatMapFallbacks` (nested-loop child), which DSL adapters
 * templatize.
 */
function transformLoopBlockBody(
  body: ts.Block,
  callback: ts.ArrowFunction,
  row: LoopRowParams,
  savedScope: BindingScope,
  ctx: TransformContext,
  isClientOnly: boolean,
  method: 'map' | 'flatMap',
): LoopBodyLowering {
  const out: LoopBodyLowering = { children: [], preamble: undefined, flatMapCallback: undefined }
  const multi = method !== 'flatMap' ? lowerMultiReturnLoopBody(body, ctx, isClientOnly) : null
  if (multi) {
    out.children = multi.children
    out.preamble = multi.preamble
  }
  const returnStmt = out.children.length === 0
    ? body.statements.find(
        (s): s is ts.ReturnStatement => ts.isReturnStatement(s) && s.expression != null
      )
    : undefined
  if (returnStmt) {
    const single = withPreambleRowScope(ctx, savedScope, row, body, returnStmt, () =>
      lowerSingleReturnLoopBody(body, returnStmt, ctx, isClientOnly),
    )
    out.children = single.children
    out.preamble = single.preamble
  }
  // flatMap block body fallback: compile JSX inline when children couldn't
  // be extracted via the standard single-return path.
  if (method === 'flatMap' && out.children.length === 0 && !flatMapProjectionCall(body)) {
    out.flatMapCallback = buildFlatMapCallback(callback, body, ctx)
  }
  return out
}

/**
 * The flatMap-only fallbacks, in order:
 *
 * - PROJECTION body — the canonical `flatMap(it => it.tags.map(tag => <li
 *   key={...}/>))`, as an expression body or a single-`return` block. This is
 *   a pure nested-loop projection, so it lowers to NEUTRAL IR — an inner
 *   IRLoop as the loop's only child — which every SSR adapter can templatize
 *   (nested `{{range}}` on DSL backends), per spec/callback-fidelity.md's
 *   fidelity table ("single expr" row) and the array-literal flatMap
 *   precedent. Only bodies carrying STATEMENTS (early returns, consts) fall
 *   through to the segments carrier and its DSL gate. The client reconciles
 *   the flattened leaves through the descriptor mapArray path, synthesized
 *   from this same neutral IR (`renderFlatMapProjectionClientBody`); the
 *   leaf `key` renders as the usual nested-loop `data-key-1` on both the SSR
 *   and client string sides, and the flattened reconciliation identity
 *   (`data-key`) is stamped by mapArray from the inner loop's `key` field.
 * - EXPRESSION body containing JSX in a non-projection shape — e.g. a call
 *   wrapping JSX. The block-body form already rides the structured-segments
 *   carrier; an unbraced body is the same shape minus the braces, so it goes
 *   through the same door. Without this the dispatch falls to the
 *   IRExpression scalar path, which splices the raw callback — JSX included
 *   — verbatim into the client bundle: a silent SyntaxError that kills the
 *   whole component's hydration.
 * - A flatMapCallback carries the WHOLE body (statements included) as
 *   structured segments — the generic statements-before-return `preamble`
 *   the block-body path may have collected is a duplicate carrier. Worse, it
 *   isn't one: spliced into a mapArray renderItem it re-runs the body's
 *   control flow against the wrong binding shape (the audited `if
 *   (t().tags.length > maxTags) return [];` renderItem residue). The
 *   segments carrier is the single door; the shadow copy is dropped.
 * - Adapter gate (spec/callback-fidelity.md fidelity model): a flatMap body
 *   carried as structured segments runs verbatim on a JS runtime; a DSL
 *   template runtime cannot execute it at SSR — pre-gate, e.g. the Go
 *   adapter emitted `{{range …}}{{end}}` with an EMPTY body (silent
 *   divergence, the exact failure class the sound-or-loud invariant
 *   forbids). Refuse loudly with the /* @client *\/ escape, mirroring the
 *   const-preamble and array-builder gates.
 */
function applyFlatMapFallbacks(
  out: LoopBodyLowering,
  callback: ts.ArrowFunction,
  ctx: TransformContext,
  isClientOnly: boolean,
  method: 'map' | 'flatMap',
): void {
  if (method !== 'flatMap') return
  const body = callback.body
  if (out.children.length === 0 && !out.flatMapCallback) {
    const projection = flatMapProjectionCall(body)
    if (projection) {
      const transformed = transformJsxExpression(projection, ctx, isClientOnly)
      if (transformed && transformed.type === 'loop') {
        out.children = [transformed]
      }
    }
  }
  if (out.children.length === 0 && !out.flatMapCallback && !ts.isBlock(body)) {
    out.flatMapCallback = buildFlatMapCallback(callback, body, ctx)
  }
  if (!out.flatMapCallback) return
  out.preamble = undefined
  if (isClientOnly || (ctx.analyzer.acceptsCallbackBody?.('flatMap') ?? false)) return
  ctx.analyzer.errors.push(
    createError(
      ErrorCodes.UNSUPPORTED_JSX_PATTERN,
      getSourceLocation(body, ctx.sourceFile, ctx.filePath),
      {
        message:
          'A .flatMap() callback body with statements or a nested projection ' +
          'cannot be lowered to a template on this backend.',
        suggestion: {
          message: CLIENT_ONLY_LOOP_SUGGESTION,
        },
      }
    )
  )
}

/**
 * Run `fn` under the row's `BindingScope` frame. Registers the loop-bound
 * names so expressions referencing them get a slotId (#2482 Stage 1a): for
 * destructured patterns the frame binds the individual binding names —
 * `\b${param}\b` never matches a bare name like `cfg` when `param` is
 * `[, cfg]`, which would otherwise leave reactive-expression detection
 * silently broken for destructured callbacks. `fn` receives the pre-loop
 * parent scope (the frame the preamble-shadow window re-enters from). The
 * parent is restored by reference, not deleted-from, so a nested loop
 * reusing a param name can never corrupt the outer scope — the BindingScope
 * twin of the old "unregister loop params" delete block, which can never
 * miss an entry the add-site added.
 *
 * @internal exported for unit tests
 */
export function withLoopRowScope<T>(
  ctx: TransformContext,
  row: Pick<LoopRowParams, 'param' | 'index' | 'paramBindings'>,
  fn: (savedScope: BindingScope) => T,
): T {
  const savedScope = ctx.scope
  ctx.scope = ctx.scope.enterLoopRow({ param: row.param, index: row.index, paramBindings: row.paramBindings })
  ctx.loopDepth++
  try {
    return fn(savedScope)
  } finally {
    ctx.scope = savedScope
    ctx.loopDepth--
  }
}

/**
 * Decision 3 — lower the callback body into the row's children, preamble
 * and flatMap carrier. The caller has already entered the row's
 * `BindingScope` frame (`ctx.scope`, see `withLoopRowScope`) and bumped
 * `ctx.loopDepth`; `savedScope` is the pre-loop parent the preamble-shadow
 * window re-enters from.
 *
 * @internal exported for unit tests
 */
export function transformLoopCallbackBody(
  callback: ts.ArrowFunction,
  row: LoopRowParams,
  savedScope: BindingScope,
  ctx: TransformContext,
  isClientOnly: boolean,
  method: 'map' | 'flatMap',
): LoopBodyLowering {
  const body = callback.body
  const out: LoopBodyLowering = ts.isBlock(body)
    ? transformLoopBlockBody(body, callback, row, savedScope, ctx, isClientOnly, method)
    : { children: transformLoopExpressionBody(body, ctx, isClientOnly, method), preamble: undefined, flatMapCallback: undefined }
  applyFlatMapFallbacks(out, callback, ctx, isClientOnly, method)
  return out
}

/**
 * Decision 4 — the structural net (sound-or-loud, spec/callback-fidelity.md):
 * a callback body that carries an INLINE JSX literal but produced no loop
 * lowering must never fall through to the IRExpression scalar path —
 * `ctx.getJS` strips types, not JSX, so the raw `<li …>` would splice
 * verbatim into the emitted client bundle as a silent SyntaxError. Any
 * recognizer gap for a JSX-bearing shape becomes a loud diagnostic here
 * instead of a leak. (A JSX-helper CALL — `map(t => renderItem(t))` —
 * carries no inline JSX literal and legitimately stays on the reactive-text
 * path.)
 *
 * Entry-count gate: a more specific refusal already fired for THIS call
 * (e.g. the flatMap leaf-wiring check) — don't stack the generic message on
 * top of it. Comparing against the count captured at entry (not `=== 0`)
 * keeps the net armed when an unrelated diagnostic was recorded earlier in
 * the file — a warning elsewhere must never silence the leak guard for this
 * callback.
 *
 * @internal exported for unit tests
 */
export function refuseUnloweredJsxCallback(
  node: ts.CallExpression,
  ctx: TransformContext,
  method: 'map' | 'flatMap',
  diagCountAtEntry: number,
): void {
  const cb = node.arguments[0]
  const cbBody = cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) ? cb.body : undefined
  if (!cbBody || !containsJsxInExpression(cbBody)) return
  if (ctx.analyzer.errors.length !== diagCountAtEntry) return
  ctx.analyzer.errors.push(
    createError(
      ErrorCodes.UNSUPPORTED_JSX_PATTERN,
      getSourceLocation(cbBody, ctx.sourceFile, ctx.filePath),
      {
        message:
          `A .${method}() callback that builds JSX in this shape cannot be ` +
          'compiled — the JSX would leak verbatim into the client bundle. ' +
          'Recognized bodies: a JSX element/fragment, a ternary or ' +
          '&& / || / ?? expression, an array literal (flatMap), or a block ' +
          'body whose return the compiler can lower.',
        suggestion: {
          message:
            'Restructure the callback to return the JSX element directly ' +
            '(or via a block body with a plain `return`).',
        },
      }
    )
  )
}

/** The loop's keyFn source and whether the body is a whole-item conditional. */
export interface LoopKeyPlan {
  key: string | null
  bodyIsItemConditional: boolean
}

/**
 * Decision 5 — the row key. Emits BF023 / BF024 if the loop root element
 * lacks a valid key attribute, then looks for the loop's keyFn source on the
 * first child. `extractLoopKey` handles direct elements, child components,
 * and — crucially — ternary bodies (#1098): when every branch of an
 * `IRConditional` declares the same `key={EXPR}`, that EXPR is lifted out to
 * mapArray's keyFn so a shape change (e.g. `<polygon>` ↔ `<circle>`)
 * replaces the DOM node instead of mutating attributes on the wrong tag.
 * Whole-item conditional bodies (#1665): the loop item is a single
 * conditional whose at-least-one branch renders nothing, so an item shows
 * 0-or-1 element. The key lives inside the rendering branch, so it is
 * hoisted from there; the flag routes the loop through anchored emission
 * downstream.
 *
 * #2753: the row's key ATTRIBUTE (name + value) is resolved here, once, and
 * stamped onto the element(s) that render it — `null` (unkeyed) means no
 * `IRElement.keyAttr` at all, which is the correct final answer for every
 * adapter and the client runtime alike, not a hint they still have to gate.
 * See `IRElement.keyAttr` / `applyLoopKeyAttr`'s docstrings.
 *
 * @internal exported for unit tests
 */
export function resolveLoopKey(
  callback: ts.ArrowFunction,
  children: IRNode[],
  ctx: TransformContext,
  isNested: boolean,
  depth: number,
): LoopKeyPlan {
  if (children.length > 0) {
    checkLoopKey(callback, ctx, isNested)
  }
  const itemConditional = children.length > 0 ? loopBodyItemConditional(children) : null
  const bodyIsItemConditional = itemConditional !== null
  const key = itemConditional
    ? extractItemConditionalKey(itemConditional)
    : (children.length > 0 ? extractLoopKey(children[0]) : null)
  if (key !== null) {
    const resolvedKeyAttrName = keyAttrName(depth)
    if (itemConditional) {
      applyLoopKeyAttr(itemConditional, resolvedKeyAttrName, key)
    } else if (children.length > 0) {
      applyLoopKeyAttr(children[0], resolvedKeyAttrName, key)
    }
  }
  applyRowPortalKeyAttrs(children, key, depth, ctx)
  return { key, bodyIsItemConditional }
}

/**
 * Stage 3 / D5 (spec/callback-fidelity.md) — the keyFn is hoisted: `mapArray`
 * computes it from the raw item BEFORE the callback body runs, so the key
 * must be derivable from the item (and index), never from a value the
 * preamble computes. A key that reads a preamble-declared local would
 * compile to an unbound keyFn; refuse instead.
 */
function refusePreambleDerivedKey(
  node: ts.CallExpression,
  key: string | null,
  preamble: MapCallbackPreamble | undefined,
  ctx: TransformContext,
): void {
  if (!key || !preamble || preamble.declaredNames.length === 0) return
  const declaredNameSet = new Set(preamble.declaredNames)
  const keyRefs = extractFreeIdentifiersFromText(key)
  const usesLocal = [...keyRefs].some((r) => declaredNameSet.has(r))
  if (!usesLocal) return
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, getSourceLocation(node, ctx.sourceFile, ctx.filePath), {
      message:
        'A .map() loop key must be derivable from the loop item — it is ' +
        'evaluated before the callback body runs, so it cannot reference a ' +
        'value computed in the callback preamble.',
      suggestion: {
        message: 'Derive the key directly from the loop item (e.g. key={item.id}).',
      },
    })
  )
}

/**
 * Decision 6a — the JSX-building preamble's element-array children.
 *
 * Stage 3 / D4 — flag element-array children ({out}) built by the preamble
 * so Phase-2 string emission joins them instead of `String([])`-collapsing
 * them. Scoped to builderNames (leaf accumulators), NOT all declared locals
 * — a value-only `{label}` keeps its historical plain interpolation.
 *
 * Stage 3 root cure — a JSX-building preamble feeding a COMPONENT root is
 * refused: the component loop's rows are createComponent-driven ('dom-ops'
 * row construction), and a lowered HTML-string leaf passed as a prop would
 * silently diverge from SSR, where the same prop is a real JSX element.
 * Refused = not carried (the old "do NOT collect" principle): codegen still
 * runs on an errored compile, and the dom-ops backstop invariant must stay
 * a FUTURE-variant tripwire, not re-fire on shapes Phase 1 already refused
 * loudly. Returns the preamble to carry (`undefined` once refused).
 *
 * @internal exported for unit tests
 */
export function applyPreambleBuilderPasses(
  node: ts.CallExpression,
  children: IRNode[],
  preamble: MapCallbackPreamble | undefined,
  ctx: TransformContext,
): MapCallbackPreamble | undefined {
  if (!preamble || preamble.builderNames.length === 0) return preamble
  flagArrayChildExpressions(children, new Set(preamble.builderNames))
  if (children.length !== 1 || children[0].type !== 'component') return preamble
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, getSourceLocation(node, ctx.sourceFile, ctx.filePath), {
      message:
        'A .map() callback that builds JSX in its preamble cannot return a ' +
        'component: the built elements would reach the component as raw HTML ' +
        'strings on the client but as JSX elements at SSR (a silent divergence).',
      suggestion: {
        message:
          'Return a plain element root that embeds the array, or move the ' +
          'building logic inside the component.',
      },
    })
  )
  return undefined
}

/**
 * Extract childComponent info if the loop body is a single component. This
 * enables createComponent-based rendering with proper prop passing.
 */
function loopChildComponentOf(children: IRNode[]): IRLoopChildComponent | undefined {
  if (children.length !== 1 || children[0].type !== 'component') return undefined
  const comp = children[0] as IRComponent
  return {
    name: comp.name,
    slotId: comp.slotId,
    props: comp.props
      .filter((p) => p.name !== 'key') // key is handled separately
      .map((p) => ({
        name: p.name,
        value: p.value,
        isEventHandler: isEventHandlerName(p.name),
      })),
    children: comp.children,
  }
}

/** How the loop's array renders: static (prop) or reconciled (signal/memo/call). */
export interface LoopArrayClassification {
  callsReactive: boolean
  hasCalls: boolean
  isDirectPropArray: boolean
  isStaticArray: boolean
}

/**
 * Decision 7 — is the array static (prop) or dynamic (signal/memo)? Static
 * arrays don't need mapArray/mapArrayAnchored — SSR elements are hydrated
 * directly. Signal / memo arrays need mapArray for dynamic DOM updates.
 *
 * Solid-style wrap-by-default fallback (#943, follow-up to
 * #937/#939/#940/#941/#942): if the array expression AST contains a function
 * call but the analyzer can't recognise the callee as a signal / memo, we
 * still force reconciliation. `getItems().map(...)` where `getItems` is an
 * imported helper previously silent-dropped into the static-render path,
 * freezing the SSR-time list on the client. Over-reconciling an array that
 * happens to contain a pure call costs one extra `mapArray` per loop;
 * under-reconciling is the silent-drop bug this closes.
 *
 * Destructured map params (`([, cfg]) => ...`, `({ a, b }) => ...`, typed
 * forms) used to be excluded from the widening to avoid a latent crash in
 * the `mapArray` renderItem emitter — see #949 and the emitter-side
 * `destructureLoopParam` helper, which now unwraps the signal accessor at
 * renderItem body entry. No more skip.
 *
 * `objectIteration` (#2168 object-entries-map): `array` here is the STRIPPED
 * object expression (`Object.entries(x)`'s `x`), which can itself be a
 * static module-scope const object literal and would otherwise satisfy
 * every check — but a plain OBJECT has no `.forEach()`/`.map()` (the
 * static-array client codegen's own methods), unlike an actual array
 * literal. Force the dynamic `mapArray()` path instead, which this shape's
 * client-JS array-expr reconstruction (`applyObjectIterationWrap`,
 * `ir-to-client-js/utils.ts`) already handles correctly.
 *
 * @internal exported for unit tests
 */
export function classifyLoopArray(
  source: Pick<LoopSourcePlan, 'array' | 'arrayExpr' | 'objectIteration'>,
  method: 'map' | 'flatMap',
  ctx: TransformContext,
): LoopArrayClassification {
  const callsReactive = exprCallsReactiveGetters(source.arrayExpr, ctx)
  const hasCalls = exprHasFunctionCalls(source.arrayExpr)
  const isDirectPropArray = method !== 'flatMap' && isArrayExprDirectPropRef(source.arrayExpr, ctx)
  const isStaticArray =
    !isSignalOrMemoArray(source.array, ctx)
    && !isDirectPropArray
    && !hasCalls
    && !source.objectIteration
  return { callsReactive, hasCalls, isDirectPropArray, isStaticArray }
}

/**
 * Decision 6b — the preamble's after-the-fact reactivity wiring on a
 * signal-backed (non-static) loop. Static arrays are never recreated via
 * signals, so there is nothing to patch; they are skipped entirely.
 *
 * #2389 patch-on-update — a loop body with a preamble may reference a
 * preamble-declared local directly as a child expression (`{cells}`,
 * `{stateLabel}`). `mapArray` reuses the same DOM node on a same-key update,
 * re-running only the wired text/attr slots — this child has neither, so
 * without a dedicated region-patch effect it freezes at its mount-time
 * value.
 *
 * #2447 follow-up — the ATTRIBUTE twin of the regions. `class={cls}` where
 * the preamble declares `cls` froze at its row-construction value for the
 * same reason `{cells}` did, and for one extra reason on top: an attribute
 * only gets wired at all if its element carries a slot id, and
 * `hasReactiveAttributes` (which decides that at element-build time, before
 * any loop preamble is known) scores a bare local as non-reactive. So the
 * slot has to be granted HERE, in the same after-the-fact pass the regions
 * use — after which `collectLoopChildReactiveAttrs` classifies the attr and
 * the row effect re-runs the preamble ahead of the write.
 *
 * #2596 — the CONDITION-position twin. See
 * `markPreambleConditionalReactivity`'s docstring for why that one is gated
 * on `reactiveNames` (genuinely signal-derived) rather than the blanket
 * `declaredNames` the region/attr passes use.
 *
 * @internal exported for unit tests
 */
export function markPreambleReactivity(
  children: IRNode[],
  preamble: MapCallbackPreamble | undefined,
  isStaticArray: boolean,
  ctx: TransformContext,
): PreambleRegionSource[] | undefined {
  if (!preamble || isStaticArray) return undefined
  const declared = new Set(preamble.declaredNames)
  const preambleRegions = collectPreambleRegions(children, declared, ctx)
  markPreambleAttrSlots(children, declared, ctx)
  if (preamble.reactiveNames && preamble.reactiveNames.length > 0) {
    markPreambleConditionalReactivity(children, new Set(preamble.reactiveNames), ctx)
  }
  return preambleRegions
}

/**
 * Scalar operand evidence only. Inferring object rows here would bypass
 * adapters' existing row-structure capability checks and their diagnostics.
 */
function scalarLoopItemType(itemTypeNode: ts.Node | undefined, ctx: TransformContext): TypeInfo | null {
  const callbackType = itemTypeNode && ctx.analyzer.checker
    ? tsTypeToTypeInfo(ctx.analyzer.checker.getTypeAtLocation(itemTypeNode), ctx.analyzer.checker)
    : null
  if (!callbackType) return null
  if (callbackType.kind === 'primitive') return callbackType
  if (callbackType.kind === 'union' && callbackType.unionTypes?.every(t => t.kind === 'primitive')) {
    return callbackType
  }
  return null
}

function transformMapCall(
  node: ts.CallExpression,
  ctx: TransformContext,
  isClientOnly = false,
  method: 'map' | 'flatMap' = 'map'
): IRLoop | null {
  // Capture nesting depth before we register this map's own params.
  // ctx.scope is populated by the *outer* map; if any VALUE names (item/
  // index/destructure) are bound we are inside one. Reads
  // `valueBoundNames()`, not `boundNames()`, for consistency with the
  // other structural/reactivity consumers (#2482 Stage 1a Commit 2) —
  // though a bound outer-loop row always carries at least one value
  // binding regardless, so this can't actually change the answer.
  const isNested = ctx.scope.valueBoundNames().size > 0
  // Diagnostic count at entry — the structural net at the scalar fallthrough
  // de-dups against refusals fired DURING this call (leaf-wiring, DSL gates),
  // never against unrelated diagnostics recorded before it.
  const diagCountAtEntry = ctx.analyzer.errors.length
  // This loop's own depth (0 = outermost) is however many enclosing
  // loops are already active, captured before `ctx.loopDepth` below is
  // bumped for THIS loop's own descendants.
  const depth = ctx.loopDepth

  const source = resolveLoopSource(node, ctx, isClientOnly)

  // Only an arrow callback lowers to a loop; anything else (a function
  // reference, a function expression) falls through to the structural net
  // and the IRExpression scalar path.
  const callback = node.arguments[0]
  if (!ts.isArrowFunction(callback)) {
    refuseUnloweredJsxCallback(node, ctx, method, diagCountAtEntry)
    return null
  }

  const row = resolveLoopRowParams(callback, source, ctx)
  if (method === 'map') readFilteredKeysAsPosition(callback, source, row)
  const body = withLoopRowScope(ctx, row, (savedScope) =>
    transformLoopCallbackBody(callback, row, savedScope, ctx, isClientOnly, method),
  )

  const { children, flatMapCallback } = body
  // If no JSX children were found (e.g., callback returns a function call),
  // fall back to treating the entire expression as an IRExpression — unless
  // flatMap already built a compiled callback (flatMapCallback).
  if (children.length === 0 && !flatMapCallback) {
    refuseUnloweredJsxCallback(node, ctx, method, diagCountAtEntry)
    return null
  }

  const { key, bodyIsItemConditional } = resolveLoopKey(callback, children, ctx, isNested, depth)
  refusePreambleDerivedKey(node, key, body.preamble, ctx)
  const preamble = applyPreambleBuilderPasses(node, children, body.preamble, ctx)

  // A component that is a DIRECT member of the loop body (the row root, or
  // one of several flatMap-sibling roots) owns its own per-row identity and
  // gets a freshly randomized `bf-s` rather than deriving one from parent
  // scope + slot. Tag it here — the single place that knows which nodes are
  // direct loop-body members — so every backend can consult
  // `derivesScopeFromSlot()` instead of re-deriving this fact from a mutable
  // "am I inside a loop" flag.
  tagLoopItemRootComponents(children)

  const keysRowIsPosition = method === 'map' && !isNested && !isClientOnly
    && keysRowIsArrayPosition(callback, source, row, key, children, ctx)
  const childComponent = loopChildComponentOf(children)
  const bodyIsMultiRoot = loopBodyIsMultiRoot(children)
  const arrayKind = classifyLoopArray(source, method, ctx)
  const preambleRegions = markPreambleReactivity(children, preamble, arrayKind.isStaticArray, ctx)

  // Collect nested components for both static and dynamic arrays.
  // Static arrays: needed for initChild hydration.
  // Dynamic arrays with native root + component descendants: enables
  // mapArray/mapArrayAnchored with composite rendering (placeholder +
  // createComponent replacement).
  const nestedComponents = collectNestedComponents(children).filter(c => c.name !== childComponent?.name)

  const loop: IRLoop = {
    type: 'loop',
    method: method === 'flatMap' ? 'flatMap' : undefined,
    array: source.array,
    templateArray: source.templateArray,
    arrayType: null,
    itemType: scalarLoopItemType(row.itemTypeNode, ctx),
    param: row.param,
    index: row.index,
    key,
    keyReadsIndex: (row.index !== null && key !== null && extractFreeIdentifiersFromText(key).has(row.index)) || undefined,
    children,
    // Loops don't generate their own slotId; they inherit from parent element
    // The parent element will assign its slotId to the loop after transformation
    slotId: null,
    // Generate a unique marker id per loop call site so sibling `.map()`s
    // under the same parent each get their own `<!--bf-loop:<id>-->` /
    // `<!--bf-/loop:<id>-->` pair (#1087). Uses a dedicated counter (`l0`,
    // `l1`, ...) so element bf="sN" numbering stays stable across versions
    // and ssr-hydration-contract assertions don't shift when loops are added.
    markerId: `l${ctx.loopMarkerCounter++}`,
    isStaticArray: arrayKind.isStaticArray,
    isPropDerivedArray: arrayKind.isDirectPropArray || undefined,
    callsReactiveGetters: arrayKind.callsReactive || undefined,
    hasFunctionCalls: arrayKind.hasCalls || undefined,
    bodyIsMultiRoot: bodyIsMultiRoot || undefined,
    bodyIsItemConditional: bodyIsItemConditional || undefined,
    childComponent,
    nestedComponents,
    filterPredicate: source.filterPredicate,
    sortComparator: source.sortComparator,
    chainOrder: source.chainOrder,
    iterationShape: source.iterationShape,
    keysRowIsPosition: keysRowIsPosition || undefined,
    objectIteration: source.objectIteration,
    depth,
    clientOnly: isClientOnly || undefined,
    preamble,
    preambleRegions: preambleRegions && preambleRegions.length > 0 ? preambleRegions : undefined,
    paramType: row.paramType,
    indexType: row.indexType,
    paramBindings: row.paramBindings,
    arrayFreeIdentifiers: extractFreeIdentifiersFromNode(source.arrayExpr),
    flatMapCallback,
    loc: getSourceLocation(node, ctx.sourceFile, ctx.filePath),
  }
  if (!source.losesOptionalLink) return loop
  if (ctx.analyzer.acceptsCallbackBody?.('map') ?? false) return withEmptyFallback(loop)
  guardInClientJs(loop)
  return loop
}

/**
 * Transform elements of an ArrayLiteralExpression into IR children.
 * Used for flatMap arrow bodies like: `items.flatMap(item => [<A/>, <B/>])`
 */
function transformArrayLiteralChildren(
  arrayLiteral: ts.ArrayLiteralExpression,
  ctx: TransformContext
): IRNode[] {
  const children: IRNode[] = []
  for (const element of arrayLiteral.elements) {
    if (ts.isSpreadElement(element)) continue
    let inner: ts.Expression = element
    while (ts.isParenthesizedExpression(inner)) inner = inner.expression
    if (ts.isJsxElement(inner) || ts.isJsxSelfClosingElement(inner) || ts.isJsxFragment(inner)) {
      const transformed = transformNode(inner, ctx)
      if (transformed) children.push(transformed)
    }
  }
  return children
}

function containsJsx(node: ts.Node): boolean {
  if (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node)
  ) return true
  let found = false
  node.forEachChild(child => {
    if (!found) found = containsJsx(child)
  })
  return found
}

/**
 * Build a FlatMapCallback for complex flatMap bodies (conditional returns,
 * variable-assigned JSX, etc.). Accepts a block body OR an expression body
 * (`t => t.tags.map(tag => <li/>)`) — segment reconstruction and the SSR
 * rawBody are position-based, so both shapes flow through identically (a
 * block's text keeps its braces; an expression's text is a valid arrow body
 * as-is). Walks the callback body AST and carries it as structured segments
 * — JS text (types stripped) interleaved with compiled JSX-leaf IR — never
 * as a sentinel-bearing string (the write-side rule in CLAUDE.md; same shape
 * as the map-preamble carrier).
 */
function buildFlatMapCallback(
  callback: ts.ArrowFunction | ts.FunctionExpression,
  body: ts.Block | ts.Expression,
  ctx: TransformContext,
): FlatMapCallback | undefined {
  if (!containsJsx(body)) return undefined

  // Collect all JSX leaves — don't descend into a JSX node (transformNode
  // compiles its interior). A leaf under a template literal is refused (a
  // segment boundary there would split the literal's lexical state), same as
  // the map-preamble collector.
  const leafSpans: Array<{ start: number; end: number }> = []
  const leafIrs: IRNode[] = []
  const leafKeyAttrs: ts.JsxAttribute[] = []
  let refusalNode: ts.Node | undefined
  const collectJsx = (n: ts.Node, underTemplate: boolean): void => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
      if (underTemplate) refusalNode ??= n
      leafSpans.push({ start: n.getStart(ctx.sourceFile), end: n.getEnd() })
      if (!ts.isJsxFragment(n)) {
        const keyAttr = findKeyJsxAttribute(ts.isJsxElement(n) ? n.openingElement : n)
        if (keyAttr) leafKeyAttrs.push(keyAttr)
      }
      const ir = transformNode(n as ts.Expression, ctx)
      leafIrs.push(ir ?? { type: 'text', value: '', loc: getSourceLocation(n, ctx.sourceFile, ctx.filePath) })
      return
    }
    const inTemplate = underTemplate || ts.isTemplateExpression(n) || ts.isTaggedTemplateExpression(n)
    n.forEachChild((c) => collectJsx(c, inTemplate))
  }
  collectJsx(body, false)

  if (leafSpans.length === 0) return undefined
  if (refusalNode) {
    ctx.analyzer.errors.push(
      createError(
        ErrorCodes.UNSUPPORTED_JSX_PATTERN,
        getSourceLocation(refusalNode, ctx.sourceFile, ctx.filePath),
        {
          message:
            'A JSX element inside a template literal in a .flatMap() callback ' +
            'body cannot be compiled.',
          suggestion: { message: 'Build the element outside the template literal.' },
        }
      )
    )
    return undefined
  }

  // A leaf that carries wiring the descriptor render path can't honour —
  // an event handler, a component, a nested loop, or a spread — would be
  // silently dead DOM on the client (the leaf renders as a keyed HTML
  // string, patched wholesale on change, with no per-slot wiring). Refuse
  // loudly (sound-or-loud), mirroring `preambleFragmentNeedsWiring` for map
  // preambles — but deliberately NOT refusing reactive expressions: whole-
  // leaf patching covers those.
  for (const leafIr of leafIrs) {
    // The descriptor path renders each leaf as ONE keyed element — the
    // renderItem adopts `template.content.firstElementChild` and `patchLeaf`
    // patches a single element root. A fragment (or any non-element) root
    // would silently drop siblings client-side while SSR renders them all —
    // the exact divergence class this carrier forbids. Refuse loudly.
    if (leafIr.type !== 'element') {
      const loc = 'loc' in leafIr && leafIr.loc
        ? leafIr.loc
        : getSourceLocation(body, ctx.sourceFile, ctx.filePath)
      ctx.analyzer.errors.push(
        createError(
          ErrorCodes.UNSUPPORTED_JSX_PATTERN,
          loc,
          {
            message:
              'A JSX leaf produced by a .flatMap() callback must be a single ' +
              'element — a fragment or non-element root cannot ride the keyed ' +
              'descriptor path (each leaf hydrates and patches as one element).',
            suggestion: {
              message: 'Wrap the leaf content in a single keyed element.',
            },
          }
        )
      )
      return undefined
    }
    if (flatMapLeafNeedsWiring(leafIr)) {
      const loc = 'loc' in leafIr && leafIr.loc
        ? leafIr.loc
        : getSourceLocation(body, ctx.sourceFile, ctx.filePath)
      ctx.analyzer.errors.push(
        createError(
          ErrorCodes.UNSUPPORTED_JSX_PATTERN,
          loc,
          {
            message:
              'A JSX element produced by a .flatMap() callback cannot carry ' +
              'event handlers, components, nested loops, or spreads — the ' +
              'leaf renders as a keyed HTML string with no per-element wiring.',
            suggestion: {
              message:
                'Restructure so the interactive element lives in a .map() body — ' +
                'the descriptor path has no per-element wiring on any backend, ' +
                'so /* @client */ does not lift this.',
            },
          }
        )
      )
      return undefined
    }
  }

  const pieces = reconstructAsSegments(body, ctx.sourceFile, ctx.analyzer.typeExcludeRanges, leafSpans)
  const segments: PreambleSegment[] = pieces.map((piece) => {
    if ('marker' in piece) return { kind: 'jsx', ir: leafIrs[piece.marker] }
    // Template variant per segment, like buildPreambleSegments: the hydrate
    // registration template is module scope (`template: (_p) => ...`), so a
    // bare destructured-prop reference must rewrite to `_p.xxx` there —
    // `rewritePropsObjectRef` can't do it (destructured components have no
    // props object name to rewrite from).
    const tpl = rewriteBarePropRefs(piece.js, body, ctx)
    return tpl !== undefined && tpl !== piece.js
      ? { kind: 'js', text: piece.js, templateText: tpl }
      : { kind: 'js', text: piece.js }
  })

  const paramsText = callback.parameters.map(p => p.getText(ctx.sourceFile)).join(', ')

  return {
    params: `(${paramsText})`,
    segments,
    rawBody: flatMapRawBodyWithLeafKeys(body, leafKeyAttrs, ctx.sourceFile),
  }
}

/**
 * The raw TSX body a JSX-runtime SSR adapter evaluates, with every keyed
 * leaf's reconciliation attribute made explicit: ` data-key={String(<key>)}`
 * spliced in right after the leaf's own `key={…}` attribute. A JSX runtime
 * strips `key` from the rendered HTML, so without this the server row
 * carries no `data-key` while the client runtime stamps one on every row it
 * adopts or creates (`mapArray`'s `BF_KEY` default — the descriptor path
 * never passes a depth-suffixed name) — a pre-/post-hydration divergence on
 * exactly the attribute reconciliation keys on. `String(...)` matches the
 * client's `String(__bfD.k ?? __bfI)` stamping, and the runtime escapes the
 * value like any other attribute. Position-based splice over the AST's own
 * attribute spans — the body text is never pattern-matched.
 */
function flatMapRawBodyWithLeafKeys(
  body: ts.Block | ts.Expression,
  leafKeyAttrs: readonly ts.JsxAttribute[],
  sourceFile: ts.SourceFile,
): TsxSourceText {
  const text = body.getText(sourceFile)
  if (leafKeyAttrs.length === 0) return tsxSourceText(text)
  const bodyStart = body.getStart(sourceFile)
  const insertions = leafKeyAttrs
    .map((attr) => {
      const init = attr.initializer
      const keyText = init === undefined
        ? 'true'
        : ts.isJsxExpression(init)
          ? (init.expression?.getText(sourceFile) ?? 'undefined')
          : init.getText(sourceFile)
      return { at: attr.getEnd() - bodyStart, text: ` ${BF_KEY}={String(${keyText})}` }
    })
    .sort((a, b) => a.at - b.at)
  let out = ''
  let cursor = 0
  for (const { at, text: ins } of insertions) {
    out += text.slice(cursor, at) + ins
    cursor = at
  }
  out += text.slice(cursor)
  return tsxSourceText(out)
}

/**
 * Stage 3 / D4 (spec/callback-fidelity.md) — the collected JSX-bearing preamble
 * of an arbitrary `.map()` callback (an imperative array-builder), structured.
 */
interface PreambleCollection {
  preamble: MapCallbackPreamble
  /** Set when a leaf carries wiring the verbatim path can't render (D-E). */
  refusalNode?: ts.Node
}

/**
 * Does a flatMap segment leaf carry wiring the descriptor render path can't
 * honour? Narrower than {@link preambleFragmentNeedsWiring}: reactive
 * expressions are ALLOWED (the client renders each leaf as a keyed
 * `{ k, h }` descriptor and patches the whole leaf when its HTML changes),
 * but events, components, nested loops, and spreads have no wiring on that
 * path and would be silently dead.
 */
function flatMapLeafNeedsWiring(ir: IRNode): boolean {
  switch (ir.type) {
    case 'component':
    case 'loop':
      return true
    case 'element':
      if (ir.events.length > 0) return true
      if (ir.attrs.some((a) => a.name.startsWith('...'))) return true
      return ir.children.some(flatMapLeafNeedsWiring)
    case 'conditional':
      return (
        flatMapLeafNeedsWiring(ir.whenTrue) ||
        (ir.whenFalse ? flatMapLeafNeedsWiring(ir.whenFalse) : false)
      )
    case 'fragment':
      return ir.children.some(flatMapLeafNeedsWiring)
    default:
      return false
  }
}

/**
 * Does a compiled preamble JSX leaf carry wiring the verbatim render path can't
 * honour? The path builds each leaf once as an interpolated HTML string with no
 * reactive effects, event listeners, or child reconciliation — so an event
 * handler, a component, a nested loop, a reactive slot, or a spread would be
 * silently dropped. Refuse instead (D-E), never diverge silently.
 */
function preambleFragmentNeedsWiring(ir: IRNode): boolean {
  switch (ir.type) {
    case 'component':
    case 'loop':
      return true
    case 'element':
      if (ir.events.length > 0) return true
      // JSX spread (`<x {...rest} />`) keeps `name === '...'` as its marker.
      if (ir.attrs.some((a) => a.name.startsWith('...'))) return true
      return ir.children.some(preambleFragmentNeedsWiring)
    case 'expression':
      return ir.reactive === true
    case 'conditional':
      return (
        preambleFragmentNeedsWiring(ir.whenTrue) ||
        (ir.whenFalse ? preambleFragmentNeedsWiring(ir.whenFalse) : false)
      )
    case 'fragment':
      return ir.children.some(preambleFragmentNeedsWiring)
    default:
      return false
  }
}

/**
 * Stage 3 / D4 — walk loop-body children and flag each `IRExpression` child
 * that reads a builder name (e.g. `{out}`, `{[...out, row.text]}`). Phase-2
 * string emission then renders the value item by item: compiled leaves as
 * markup, everything else as text. JSX SSR adapters ignore the flag (their JSX
 * runtime does the same).
 */
function flagArrayChildExpressions(nodes: IRNode[], builders: ReadonlySet<string>): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'expression': {
        const refs = extractFreeIdentifiersFromText(node.expr)
        if ([...refs].some((r) => builders.has(r))) node.joinArrayChild = true
        break
      }
      case 'element':
      case 'fragment':
        flagArrayChildExpressions(node.children, builders)
        break
      case 'conditional':
        flagArrayChildExpressions(
          [node.whenTrue, ...(node.whenFalse ? [node.whenFalse] : [])],
          builders,
        )
        break
    }
  }
}

/**
 * #2389 patch-on-update — walk loop-body children and classify each
 * `IRExpression` whose free identifiers intersect `declared` (the enclosing
 * `.map()` preamble's `declaredNames`) as a preamble-patched region. Unlike
 * {@link flagArrayChildExpressions} (which only marks reads of a builder
 * name, for markup-or-text rendering), this is deliberately broader —
 * ANY expression reading a preamble local needs the region-patch effect,
 * whether it's a builder array (`{cells}`, `joinArrayChild` already set by
 * `flagArrayChildExpressions`, called earlier for the same `children`) or a
 * plain value (`{stateLabel}`).
 *
 * Reuses an existing `slotId` when the node already has one (e.g. it also
 * reads the loop param and so already qualified via the ordinary reactive-
 * text path) rather than allocating a second slot — `node.preambleRegion`
 * is the single source of truth downstream, so `collectLoopChildReactiveTexts`
 * can unconditionally defer to it.
 */
function collectPreambleRegions(
  nodes: IRNode[],
  declared: ReadonlySet<string>,
  ctx: TransformContext,
): PreambleRegionSource[] {
  const regions: PreambleRegionSource[] = []
  const visit = (list: IRNode[]): void => {
    for (const node of list) {
      switch (node.type) {
        case 'expression': {
          const refs = extractFreeIdentifiersFromText(node.expr)
          const usesPreambleLocal = [...refs].some((r) => declared.has(r))
          if (usesPreambleLocal) {
            if (!node.slotId) node.slotId = generateSlotId(ctx)
            node.preambleRegion = true
            node.reactive = true
            regions.push({
              slotId: node.slotId,
              expr: node.expr,
              joinArrayChild: node.joinArrayChild || undefined,
            })
          }
          break
        }
        case 'element':
        case 'fragment':
          visit(node.children)
          break
        case 'conditional':
          visit([node.whenTrue, ...(node.whenFalse ? [node.whenFalse] : [])])
          break
      }
    }
  }
  visit(nodes)
  return regions
}

/**
 * Grant a slot id to every loop-body element carrying an attribute that reads
 * a `.map()` preamble local (#2447 follow-up).
 *
 * Only the slot id is decided here; whether the attribute is *wired* is the
 * client-JS classifier's call (`collectLoopChildReactiveAttrs`, which takes
 * the same `declaredNames` set). Splitting it that way keeps this pass free of
 * reactivity policy — it removes the one obstacle the classifier cannot remove
 * for itself, since `hasReactiveAttributes` already ran when the element was
 * built and a slot id cannot be granted from the client-JS pass (the SSR
 * template is rendered from this same IR and would not carry the `bf` marker).
 *
 * Mirrors `collectPreambleRegions`' traversal exactly, conditional arms
 * included — an arm element gets its slot id here too, which costs nothing
 * when the arm's own wiring declines to use it.
 */
function markPreambleAttrSlots(
  nodes: IRNode[],
  declared: ReadonlySet<string>,
  ctx: TransformContext,
): void {
  const readsDeclared = (attr: IRAttribute): boolean => {
    if (attr.name === 'key') return false
    const value = attr.value
    if (value.kind !== 'expression' && value.kind !== 'template') return false
    const refs = attr.freeIdentifiers ?? extractFreeIdentifiersFromText(attrValueText(value))
    for (const r of refs) if (declared.has(r)) return true
    return false
  }
  const visit = (list: IRNode[]): void => {
    for (const node of list) {
      switch (node.type) {
        case 'element':
          if (!node.slotId && node.attrs.some(readsDeclared)) node.slotId = generateSlotId(ctx)
          visit(node.children)
          break
        case 'fragment':
          visit(node.children)
          break
        case 'conditional':
          visit([node.whenTrue, ...(node.whenFalse ? [node.whenFalse] : [])])
          break
      }
    }
  }
  visit(nodes)
}

/**
 * Grant the IR `reactive` flag (and a slot id) to a loop-body CONDITIONAL
 * whose condition bare-references a preamble local that is itself reactive
 * (#2596) — `reactiveNames`, computed by `computePreambleReactiveNames`.
 *
 * Root cause this closes: a plain (non-preamble) condition's `reactive` flag
 * comes from `isReactiveExpression`/`isReactiveOrigin` run against the
 * condition's OWN text at `transformConditional`/`transformLogicalAnd`/the
 * if-else-chain builder — none of which know about an enclosing loop's
 * `.map()` callback preamble (that's assembled and only becomes available
 * on `IRLoop` after `children` is already built, same ordering constraint
 * `collectPreambleRegions`/`markPreambleAttrSlots` work around). A condition
 * that's just a bare reference to a preamble local (`label ? <A/> : <B/>`)
 * therefore falls through every one of those classifiers with `reactive:
 * false` even when `label`'s initializer reads a signal — the classifiers
 * only ever see the token `label`, never its declaration.
 *
 * Deliberately narrower than `collectPreambleRegions`/`markPreambleAttrSlots`:
 * those two mark ANY reference to `declaredNames` because their region-patch
 * effect re-runs the WHOLE preamble unconditionally on row update, so a
 * merely item-derived local (`const label = item.title`) still ends up
 * correctly tracked by ordinary signal auto-tracking inside that effect —
 * marking it reactive there costs nothing extra. A conditional is different:
 * `reactive: true` here means Phase 2 wraps it in an `insert()` that swaps
 * whole DOM subtrees, which is real cost and, for an item-only local, pure
 * waste — the row already renders fresh whenever it's (re)constructed. So
 * this only fires for `reactiveNames`, the subset PROVEN to depend on an
 * actual external signal/memo/prop.
 *
 * Mirrors the sibling passes' traversal shape (conditional arms included).
 */
function markPreambleConditionalReactivity(
  nodes: IRNode[],
  reactiveNames: ReadonlySet<string>,
  ctx: TransformContext,
): void {
  if (reactiveNames.size === 0) return
  const visit = (list: IRNode[]): void => {
    for (const node of list) {
      switch (node.type) {
        case 'element':
        case 'fragment':
          visit(node.children)
          break
        case 'conditional': {
          if (!node.reactive) {
            const refs = extractFreeIdentifiersFromText(node.condition)
            if ([...refs].some((r) => reactiveNames.has(r))) {
              node.reactive = true
              if (!node.slotId) node.slotId = generateSlotId(ctx)
            }
          }
          visit([node.whenTrue, ...(node.whenFalse ? [node.whenFalse] : [])])
          break
        }
      }
    }
  }
  visit(nodes)
}

/**
 * Expression-bearing source text of an attribute value, for the
 * free-identifier scan. Only used as a FALLBACK — an attribute normally
 * carries `freeIdentifiers` from its own AST walk, and this reconstruction
 * exists for the few IR producers that don't populate it. Static string parts
 * are dropped so a literal word can never be mistaken for an identifier.
 */
function attrValueText(value: AttrValue): string {
  if (value.kind === 'expression') return value.expr
  if (value.kind !== 'template') return ''
  const out: string[] = []
  for (const p of value.parts) {
    if (p.type === 'expression') out.push(p.expr)
    else if (p.type === 'ternary') out.push(p.condition, p.whenTrue, p.whenFalse)
    else if (p.type === 'lookup') out.push(p.key)
  }
  return out.join(' ')
}

/**
 * Collect the names a binding introduces, recursing through object/array
 * destructuring patterns (`const { id: k } = r`, `const [k, ...rest] = xs`) so
 * the D5 key-derivability guard sees every preamble-scoped local — mirrors
 * `collectParamBindingNames`.
 */
function collectBindingNames(name: ts.BindingName, out: Set<string>): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text)
    return
  }
  // Object / array binding pattern; array holes are OmittedExpression, skipped.
  for (const el of name.elements) {
    if (ts.isBindingElement(el)) collectBindingNames(el.name, out)
  }
}

/** Names a preamble statement declares (const/let/var/function). */
function collectPreambleDeclaredNames(stmt: ts.Statement, out: Set<string>): void {
  if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      collectBindingNames(decl.name, out)
    }
  } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
    out.add(stmt.name.text)
  }
}

/**
 * Which {@link MapCallbackPreamble.declaredNames} are themselves reactive —
 * their OWN initializer reads a signal / memo / reactive prop, directly or
 * transitively through an earlier declaration in the same preamble (#2596).
 *
 * Reuses the same Phase-1 classifier (`isReactiveExpression`) already applied
 * to every non-preamble condition/attribute — this doesn't invent a second
 * reactivity heuristic, it runs the existing one over one more declaration
 * list. `ctx.patterns.constants` (the component-level constant chain
 * `isSignalOrMemoReference`/`isPropsReference` already walk) doesn't reach
 * these names — they're scoped to the `.map()` callback body, never added to
 * `ctx.patterns` — so without this pass a preamble local reading a signal is
 * invisible to the classifier.
 *
 * Value-declaration statements only (`const`/`let x = expr`, including
 * destructuring targets, which mark every bound name reactive together since
 * they share one initializer). A non-declaration preamble statement
 * (assignment, loop, side-effecting call) contributes no reactive names —
 * consistent with `neutralPreambleDeclarations`'s all-or-nothing DSL gate
 * treating anything past that as un-lowerable, though this walk (client/JS-
 * runtime SSR only) doesn't require the same all-or-nothing: it simply skips
 * what it can't classify.
 */
function computePreambleReactiveNames(
  statements: readonly ts.Statement[],
  ctx: TransformContext,
): Set<string> {
  const reactiveNames = new Set<string>()
  for (const stmt of statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!decl.initializer) continue
      const boundNames = new Set<string>()
      collectBindingNames(decl.name, boundNames)
      const initText = ctx.getJS(decl.initializer)
      const initFreeRefs = extractFreeIdentifiersFromNode(decl.initializer)
      const readsEarlierReactive = [...initFreeRefs].some((r) => reactiveNames.has(r))
      const isReactive = readsEarlierReactive || isReactiveExpression(initText, ctx, decl.initializer)
      if (isReactive) {
        for (const n of boundNames) reactiveNames.add(n)
      }
    }
  }
  return reactiveNames
}

/**
 * Build a {@link MapCallbackPreamble} from value-only (JSX-free) pre-return
 * statements — the Stage-2 fold preamble and the plain block-body preamble.
 * One `js` segment per statement, semicolon-normalized and space-joined
 * exactly as the former string carriers were.
 */
function preambleFromValueStatements(
  statements: readonly ts.Statement[],
  ctx: TransformContext,
  bodyStatements: readonly ts.Statement[],
): MapCallbackPreamble {
  const segments: PreambleSegment[] = []
  const typedParts: string[] = []
  const declared = new Set<string>()
  for (const stmt of statements) {
    collectPreambleDeclaredNames(stmt, declared)
    const js0 = ctx.getJS(stmt)
    const tjs0 = ctx.getTemplateJS(stmt)
    const raw0 = stmt.getText(ctx.sourceFile)
    const js = (js0.endsWith(';') ? js0 : js0 + ';') + ' '
    const tjs = (tjs0.endsWith(';') ? tjs0 : tjs0 + ';') + ' '
    typedParts.push(raw0.endsWith(';') ? raw0 : raw0 + ';')
    segments.push(tjs !== js ? { kind: 'js', text: js, templateText: tjs } : { kind: 'js', text: js })
  }
  const reactiveNames = computePreambleReactiveNames(statements, ctx)
  return {
    segments: trimPreambleSegments(segments),
    ssrText: tsxSourceText(typedParts.join(' ')),
    declaredNames: [...declared],
    // Value-only preambles accumulate no JSX, so no child needs the array join.
    builderNames: [],
    declarations: neutralPreambleDeclarations(statements, ctx, bodyStatements) ?? undefined,
    reactiveNames: reactiveNames.size > 0 ? [...reactiveNames] : undefined,
  }
}

/**
 * The DSL SSR half of a value preamble (#2447): every statement as a neutral
 * {@link PreambleValueDeclaration}, or `null` if any statement is not one.
 *
 * All-or-nothing — see `MapCallbackPreamble.declarations`. `null` is what the
 * Phase-1 gate turns into a loud refusal, so every rejection here must be a
 * shape a template language genuinely cannot express per row, not a shape this
 * function merely hasn't got round to.
 */
function neutralPreambleDeclarations(
  statements: readonly ts.Statement[],
  ctx: TransformContext,
  bodyStatements: readonly ts.Statement[],
): PreambleValueDeclaration[] | null {
  const out: PreambleValueDeclaration[] = []
  for (const stmt of statements) {
    // A non-declaration statement (assignment, `for`, a call for its side
    // effects) has no per-row template form at all.
    if (!ts.isVariableStatement(stmt)) return null
    for (const decl of stmt.declarationList.declarations) {
      // A destructuring binding declares several names from one initializer;
      // no adapter has a single per-row local form for that.
      if (!ts.isIdentifier(decl.name)) return null
      if (!decl.initializer) return null
      // #2797: a function-valued local (an event handler hoisted out of the
      // JSX attribute position, e.g. `const handleClick = () => {...}`) has
      // no template-expression form on any backend — no DSL here has a
      // callable value. But every adapter's own SSR component-prop builder
      // already skips an event-handler prop (`isEventHandlerName`)
      // outright, so a name read ONLY that way needs no SSR representation
      // at all — elide the declaration instead of refusing the whole
      // preamble. The client-JS preamble (`segments`, not `declarations`)
      // still carries the real closure; this only concerns what the DSL
      // SSR template sees.
      if (isFunctionLiteral(decl.initializer)) {
        if (everyReadIsEventHandlerPropValue(decl.name.text, bodyStatements)) continue
        return null
      }
      const valueParsed = tsNodeToParsedExpr(decl.initializer)
      // The same subset gate every other DSL-lowered expression passes
      // through. An adapter that additionally cannot emit a supported shape
      // (Go has no array-literal form, say) still records its own BF101 from
      // its own emitter — this only decides whether the shape is expressible
      // in principle.
      if (!isSupported(valueParsed).supported) return null
      out.push({
        name: decl.name.text,
        valueParsed,
        raw: decl.initializer.getText(ctx.sourceFile),
      })
    }
  }
  // Not `out.length > 0 ? out : null` — an all-elided preamble legitimately
  // has zero declarations to emit (see MapCallbackPreamble.declarations'
  // docstring); `[]` is what tells the Phase-1 gate "fully declared."
  return out
}

/** `const x = () => {...}` / `const x = function () {...}` — a callable value, never a template-expression shape. */
function isFunctionLiteral(node: ts.Expression): boolean {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node)
}

/**
 * Whether every read of `name` in `bodyStatements`, other than its own
 * binding site, sits inside an event-handler `JsxAttribute`'s
 * (`onClick`/`onInput`/...) value — i.e. `name={<ident>}` where the
 * attribute's own name passes {@link isEventHandlerName}, the exact
 * predicate every DSL adapter's own SSR prop-builder already uses to skip an
 * event-handler prop (e.g. `packages/adapter-jinja/src/adapter/
 * jinja-adapter.ts`'s `renderComponent`, `packages/adapter-go-template/...`'s
 * `prop.isEventHandler` check).
 *
 * Walks the raw preamble+return syntax rather than the already-built row IR
 * (`children`) deliberately: `neutralPreambleDeclarations` runs on the
 * PREAMBLE statements specifically, and the IR built from the return
 * expression doesn't retain a per-occurrence link back to which SOURCE
 * identifier fed a given `IREvent`/`IRProp` — re-deriving from syntax here
 * keeps the safety check self-contained rather than threading that link
 * through the IR builder for one caller.
 *
 * Conservative: a property-access name (`x.name`), a nested declaration's own
 * binding, or any other read shape (a text/attr expression, a NON-event
 * child prop, a call) fails this and falls through to the ordinary refusal —
 * this only widens the shapes that are SAFE to elide, never narrows what was
 * already accepted. Uses `ts.forEachChild`'s own short-circuit (a truthy
 * return stops the walk) rather than a separate mutable flag.
 */
function everyReadIsEventHandlerPropValue(name: string, bodyStatements: readonly ts.Statement[]): boolean {
  const findDisallowedRead = (node: ts.Node): true | undefined => {
    if (ts.isIdentifier(node) && node.text === name) {
      const isBindingName = ts.isVariableDeclaration(node.parent) && node.parent.name === node
      const isPropertyName = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node
      if (!isBindingName && !isPropertyName) {
        const jsxExpr = node.parent
        const attr = jsxExpr.parent
        const isEventHandlerAttrValue =
          ts.isJsxExpression(jsxExpr) &&
          ts.isJsxAttribute(attr) &&
          attr.initializer === jsxExpr &&
          ts.isIdentifier(attr.name) &&
          isEventHandlerName(attr.name.text)
        if (!isEventHandlerAttrValue) return true
      }
    }
    return ts.forEachChild(node, findDisallowedRead)
  }
  return !bodyStatements.some(findDisallowedRead)
}

/** Drop the trailing separator space from the final js segment. */
function trimPreambleSegments(segments: PreambleSegment[]): PreambleSegment[] {
  const last = segments[segments.length - 1]
  if (last?.kind === 'js') {
    const text = last.text.trimEnd()
    const templateText = last.templateText?.trimEnd()
    segments[segments.length - 1] = templateText !== undefined
      ? { kind: 'js', text, templateText }
      : { kind: 'js', text }
  }
  return segments
}

/** The names a node fills, and the expressions it fills them from. */
function bindingFill(node: ts.Node): { names: ts.BindingName[]; from: ts.Expression[] } | undefined {
  if (ts.isVariableDeclaration(node)) {
    return node.initializer && { names: [node.name], from: [node.initializer] }
  }
  if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
    return { names: node.initializer.declarations.map((d) => d.name), from: [node.expression] }
  }
  if (ts.isBinaryExpression(node) && ts.isIdentifier(node.left)) {
    const op = node.operatorToken.kind
    const assigns = op === ts.SyntaxKind.EqualsToken || op === ts.SyntaxKind.PlusEqualsToken
      || op === ts.SyntaxKind.QuestionQuestionEqualsToken || op === ts.SyntaxKind.BarBarEqualsToken
      || op === ts.SyntaxKind.AmpersandAmpersandEqualsToken
    return assigns ? { names: [node.left], from: [node.right] } : undefined
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
  const { expression: receiver, name } = node.expression
  if (!ts.isIdentifier(receiver) || (name.text !== 'push' && name.text !== 'unshift')) return undefined
  return { names: [receiver], from: node.arguments.map((a) => (ts.isSpreadElement(a) ? a.expression : a)) }
}

/**
 * A local filled from a builder holds built elements too (`const all =
 * [...out, row.text]`, `copy.push(...out)`, `all = out.concat(t)`), so it is a
 * builder for child rendering. Statements are read in source order.
 */
function addDerivedBuilderNames(
  statements: ts.NodeArray<ts.Statement>,
  returnStmt: ts.Statement | undefined,
  ctx: TransformContext,
  builders: Set<string>,
): void {
  if (builders.size === 0) return
  // A JSX-bearing source is already recorded by its leaf (`recordBuilderTarget`).
  const readsBuilder = (node: ts.Node): boolean =>
    !containsJsxInExpression(node) &&
    [...extractFreeIdentifiersFromText(ctx.getJS(node))].some((r) => builders.has(r))
  const visit = (node: ts.Node): void => {
    const fill = bindingFill(node)
    if (fill?.from.some(readsBuilder)) {
      for (const name of fill.names) collectBindingNames(name, builders)
    }
    node.forEachChild(visit)
  }
  for (const stmt of statements) {
    if (stmt === returnStmt) break
    visit(stmt)
  }
}

/**
 * Collect an arbitrary `.map()` callback's pre-return statements as structured
 * segments: JS text between JSX leaves becomes `js` segments (types stripped via
 * the same span-walk as `reconstructWithoutTypes`), each top-level JSX leaf
 * becomes a `jsx` segment carrying its compiled IR. No sentinel string ever
 * exists. Each leaf is checked against {@link preambleFragmentNeedsWiring}; a
 * leaf inside a template literal is refused (a segment boundary there would
 * split the literal's lexical state for downstream per-segment text
 * transforms).
 */
function buildPreambleSegments(
  statements: ts.NodeArray<ts.Statement>,
  returnStmt: ts.Statement | undefined,
  ctx: TransformContext,
): PreambleCollection {
  const segments: PreambleSegment[] = []
  const typedParts: string[] = []
  const declared = new Set<string>()
  const builders = new Set<string>()
  let refusalNode: ts.Node | undefined

  // Which local does this leaf accumulate into? The `push`/`unshift` receiver
  // (`out.push(<td/>)`), the assignment target, or the declaration target of a leaf-bearing
  // initializer (`const out = xs.map(x => <td/>)`). Only these names get the
  // `{out}` array-join child emission — a value-only local must keep its
  // plain interpolation (pinned by client-js-generation.test.ts #520).
  const recordBuilderTarget = (leaf: ts.Node, stmt: ts.Statement): void => {
    for (let n: ts.Node | undefined = leaf.parent; n && n !== stmt.parent; n = n.parent) {
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        (n.expression.name.text === 'push' || n.expression.name.text === 'unshift') &&
        ts.isIdentifier(n.expression.expression)
      ) {
        builders.add(n.expression.expression.text)
        return
      }
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
        builders.add(n.name.text)
        return
      }
      // `out = [<b/>, t]` after `let out`. No `return`: an enclosing
      // declaration or `push` holds the elements too.
      if (ts.isBinaryExpression(n) && ts.isIdentifier(n.left) && bindingFill(n)) {
        builders.add(n.left.text)
      }
    }
  }

  for (const stmt of statements) {
    if (stmt === returnStmt) break
    collectPreambleDeclaredNames(stmt, declared)

    // Top-level JSX leaves in this statement — don't descend into a JSX node
    // (transformNode compiles its interior). Mirrors buildFlatMapCallback.
    const leafSpans: Array<{ start: number; end: number }> = []
    const leafIrs: IRNode[] = []
    const collect = (n: ts.Node, underTemplate: boolean): void => {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
        if (underTemplate) refusalNode ??= n
        recordBuilderTarget(n, stmt)
        leafSpans.push({ start: n.getStart(ctx.sourceFile), end: n.getEnd() })
        const ir = transformNode(n as ts.Expression, ctx)
        if (ir && preambleFragmentNeedsWiring(ir)) refusalNode ??= n
        leafIrs.push(ir ?? { type: 'text', value: '', loc: getSourceLocation(n, ctx.sourceFile, ctx.filePath) })
        return
      }
      const inTemplate = underTemplate || ts.isTemplateExpression(n) || ts.isTaggedTemplateExpression(n)
      n.forEachChild((c) => collect(c, inTemplate))
    }
    collect(stmt, false)

    const raw0 = stmt.getText(ctx.sourceFile)
    typedParts.push(raw0.endsWith(';') ? raw0 : raw0 + ';')

    if (leafSpans.length === 0) {
      const js0 = ctx.getJS(stmt)
      const tjs0 = ctx.getTemplateJS(stmt)
      const js = (js0.endsWith(';') ? js0 : js0 + ';') + ' '
      const tjs = (tjs0.endsWith(';') ? tjs0 : tjs0 + ';') + ' '
      segments.push(tjs !== js ? { kind: 'js', text: js, templateText: tjs } : { kind: 'js', text: js })
      continue
    }

    const pieces = reconstructAsSegments(stmt, ctx.sourceFile, ctx.analyzer.typeExcludeRanges, leafSpans)
    for (const piece of pieces) {
      if ('marker' in piece) {
        segments.push({ kind: 'jsx', ir: leafIrs[piece.marker] })
      } else {
        // Per-segment template variant: the destructured-prop rewrite is a text
        // transform; leaf refusal above guarantees segment boundaries never
        // split a string/template literal's lexical state.
        const tpl = rewriteBarePropRefs(piece.js, stmt, ctx)
        segments.push(tpl !== undefined && tpl !== piece.js
          ? { kind: 'js', text: piece.js, templateText: tpl }
          : { kind: 'js', text: piece.js })
      }
    }
    // Statement separator + semicolon normalization (the raw text may omit `;`).
    const sep = raw0.endsWith(';') ? ' ' : '; '
    segments.push({ kind: 'js', text: sep })
  }

  addDerivedBuilderNames(statements, returnStmt, ctx, builders)

  return {
    preamble: {
      segments: trimPreambleSegments(segments),
      ssrText: tsxSourceText(typedParts.join(' ')),
      declaredNames: [...declared],
      builderNames: [...builders],
    },
    refusalNode,
  }
}

/**
 * Recursively collect all components nested within loop children.
 * Tracks loop nesting depth so composite element reconciliation knows
 * which components are inside inner loops (loopDepth > 0).
 */
export function collectNestedComponents(nodes: IRNode[]): IRLoopChildComponent[] {
  const result: IRLoopChildComponent[] = []

  function traverse(node: IRNode, loopDepth: number, innerLoopArray: string | undefined, insideConditional: boolean): void {
    if (node.type === 'component') {
      result.push({
        name: node.name,
        slotId: node.slotId,
        props: node.props
          .filter(p => p.name !== 'key')
          .map(p => ({
            name: p.name,
            value: p.value,
            isEventHandler: isEventHandlerName(p.name),
          })),
        children: node.children,
        loopDepth,
        innerLoopArray,
        insideConditional: insideConditional || undefined,
      })
      // Also traverse component children to find deeply nested components
      if (node.children) {
        node.children.forEach(c => traverse(c, loopDepth, innerLoopArray, insideConditional))
      }
    }
    if (node.type === 'element' && node.children) {
      node.children.forEach(c => traverse(c, loopDepth, innerLoopArray, insideConditional))
    }
    if (node.type === 'fragment' && node.children) {
      node.children.forEach(c => traverse(c, loopDepth, innerLoopArray, insideConditional))
    }
    if (node.type === 'loop' && node.children) {
      // Entering an inner loop — increment depth, record array expression.
      // Reset `insideConditional`: the loop body starts a fresh scope and its
      // own body-level conditionals are tracked by the inner loop's own
      // collection path.
      node.children.forEach(c => traverse(c, loopDepth + 1, authoredArray(node), false))
    }
    if (node.type === 'conditional') {
      traverse(node.whenTrue, loopDepth, innerLoopArray, true)
      traverse(node.whenFalse, loopDepth, innerLoopArray, true)
    }
    if (node.type === 'if-statement') {
      traverse(node.consequent, loopDepth, innerLoopArray, true)
      if (node.alternate) {
        traverse(node.alternate, loopDepth, innerLoopArray, true)
      }
    }
  }

  nodes.forEach(n => traverse(n, 0, undefined, false))
  return result
}

// =============================================================================
// Attribute Processing
// =============================================================================

interface ProcessedAttributes {
  attrs: IRAttribute[]
  events: IREvent[]
  ref: string | null
  /** See {@link isSsrPortalRefCallback}. */
  ssrPortalOwnerScope: boolean
}

// Spread expansion: shared between HTML attrs and component props.
//
// When the spread target is the destructured rest-prop and the analyzer
// closed its key set (e.g. `function X({ a, ...rest }: { a: A; b: B; c: C })`),
// we unroll into one entry per known key. Adapters can then emit each as a
// separate slot — this is what lets static keys stay static and dynamic
// keys keep their per-key reactivity. The catch-all `...` entry forces the
// runtime to spread at hydration time, which loses that per-key resolution
// and is reserved for cases where the key set isn't statically known.
//
// `closedRestSpreadSource` restricts unrolling to the rest-prop itself:
// arbitrary `{...someObject}` spreads can't be unrolled because we don't
// have a static key list for them.
//
// The shape returned satisfies both IRAttribute and IRProp.
function expandSpreadAttribute(
  attr: ts.JsxSpreadAttribute,
  ctx: TransformContext,
  constEntries?: ReadonlyArray<{ key: string; text: string }>,
  restFallbacks?: ReadonlyMap<string, RestKeyFallback>,
  overriddenKeys?: ReadonlySet<string>,
): Array<{
  name: string
  value: AttrValue
  loc: SourceLocation
  freeIdentifiers?: ReadonlySet<string>
  restExpandedKey?: boolean
  restFallback?: JsSourceText
  restRead?: JsSourceText
}> {
  const spreadExpr = ctx.getJS(attr.expression)
  const expandedKeys = ctx.analyzer.restPropsExpandedKeys
  const loc = getSourceLocation(attr, ctx.sourceFile, ctx.filePath)
  const spreadFreeIdentifiers = extractFreeIdentifiersFromNode(attr.expression)
  const source = closedRestSpreadSource(attr, ctx)
  if (source === null && refuseBodyRestSpreadUnderShadowedProps(attr, ctx)) return []

  if (source !== null) {
    // Expanded per-key attrs reference `${restName}.${key}` — `restName` is
    // the only free identifier (the `.${key}` tail is a member-access name,
    // not an identifier reference). `restExpandedKey` (#3057) marks these so
    // Phase 2 (`collectElements`) can bind them reactively off a live
    // `_p.<key>` read instead of the one-time `${restName}.${key}` snapshot
    // — see `IRAttribute.restExpandedKey`'s docstring. `source` is the
    // props object for a body rest (`closedRestSpreadSource`). A key an
    // earlier attribute also writes keeps that value when the caller
    // omitted it (`restFallbacks`, {@link closedRestFallbacks}).
    const perKeyFreeIds: ReadonlySet<string> = new Set([source])
    // A key a later attribute writes is that attribute's (`overriddenKeys`,
    // {@link closedRestKeysWrittenLater}): JSX keeps the last write.
    return expandedKeys.filter(key => !overriddenKeys?.has(key)).map(key => {
      const read = `${source}.${key}`
      const fallback = restFallbacks?.get(key)
      return {
        name: key,
        value: fallback === undefined
          ? AttrValueOf.expression(read)
          : AttrValueOf.expression(restKeyWithFallback(read, fallback.text), { templateExpr: restKeyWithFallback(read, fallback.templateText) }),
        loc,
        freeIdentifiers: fallback === undefined ? perKeyFreeIds : new Set([source, ...fallback.freeIdentifiers]),
        restExpandedKey: true,
        ...(fallback !== undefined && { restFallback: fallback.templateText, restRead: read }),
      }
    })
  }

  if (constEntries) return constEntries.map(({ key, text }) => ({ name: key, value: AttrValueOf.expression(text), loc }))

  // Allocate a component-scoped slot ID so adapters that need a
  // structured plumbing path (Go's `.Spread_N` struct field) can
  // address this spread without recomputing identity downstream
  // (#1407). Hono / Mojo ignore the field; only the Go adapter consumes
  // it. The closed-type expansion branch above returns before this
  // point, so closed-type rest spreads stay on the per-key fast path.
  const slotId = generateSpreadSlotId(ctx)
  const value = AttrValueOf.spread(spreadExpr, ctx.getTemplateJS(attr.expression), slotId)
  const callerBag = callerBagOfSpread(value, ctx)
  const shadowsPropsObject = spreadShadowsPropsObject(attr, ctx)
  return [{
    name: '...',
    value: callerBag || shadowsPropsObject
      ? {
          ...value,
          ...(callerBag && { callerBag }),
          ...(callerBag === 'rest' && { restOmittedKeys: restBagOmittedKeys(ctx.analyzer) }),
          ...(shadowsPropsObject && { shadowsPropsObject: true as const }),
        }
      : value,
    loc,
    freeIdentifiers: spreadFreeIdentifiers,
  }]
}

/**
 * The name each key of a closed-type rest spread (`{...rest}` with a
 * statically known key set, `IRMetadata.restPropsExpandedKeys`) is read
 * off, or null when `attr` is not one. A rest a body destructure of the
 * props object binds (`const { label, ...rest } = props`) holds the props
 * object's keys minus the ones the destructure takes, so its keys read the
 * props object (#3844): a template binds every declared prop as its own
 * variable, while its rest bag holds only undeclared keys. A loop row or
 * callback parameter spelled like the rest binding is that binding, not
 * the component's rest props (#3851).
 */
function closedRestSpreadSource(attr: ts.JsxSpreadAttribute, ctx: TransformContext): string | null {
  const restName = ctx.analyzer.restPropsName
  if (ctx.analyzer.restPropsExpandedKeys.length === 0 || !restName || ctx.scope.isBound(restName)) return null
  let expr: ts.Expression = attr.expression
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isIdentifier(expr) || !isRestBinding(expr.text, restName, ctx)) return null
  const source = ctx.analyzer.restPropsOmittedKeys && ctx.analyzer.propsObjectName ? ctx.analyzer.propsObjectName : restName
  // A body rest's keys read the props object, which a loop row or callback
  // parameter of the same name hides here: no spelling of the per-key read
  // reaches the component's props (`expandSpreadAttribute` refuses it).
  return source !== restName && ctx.scope.isBound(source) ? null : source
}

/**
 * Whether the use-site identifier `name` holds the component's rest props:
 * the rest binding itself, or a component-scope `const` alias hop of it
 * (`const a = rest`, through any number of hops). An alias reads the same
 * object, so its spread unrolls per key like the rest's own. A name the
 * enclosing loop rows or callbacks bind is that binding.
 */
function isRestBinding(name: string, restName: string, ctx: TransformContext): boolean {
  if (name === restName) return true
  if (ctx.scope.isBound(name)) return false
  return resolveAliasOrigin(childrenAliasHops(ctx.analyzer), name, n => (n === restName ? true : null)) === true
}

/**
 * BF101 for a spread of a props-object body rest (`const { a, ...rest } =
 * props`) where a loop row or callback parameter shadows the props
 * object's name (`rows.map(props => <li {...rest} />)`): its keys are read
 * off the props object, which that binding hides (#3854).
 */
function refuseBodyRestSpreadUnderShadowedProps(attr: ts.JsxSpreadAttribute, ctx: TransformContext): boolean {
  const restName = ctx.analyzer.restPropsName
  const propsName = ctx.analyzer.propsObjectName
  if (!restName || !propsName || !ctx.analyzer.restPropsOmittedKeys || ctx.analyzer.restPropsExpandedKeys.length === 0) return false
  if (ctx.scope.isBound(restName) || !ctx.scope.isBound(propsName)) return false
  let expr: ts.Expression = attr.expression
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isIdentifier(expr) || !isRestBinding(expr.text, restName, ctx)) return false
  ctx.analyzer.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `\`{...${restName}}\` spreads the component's props through a rest, inside a binding that shadows the props object's name \`${propsName}\`, so its keys have no spelling that reaches the component's props.`,
    loc: getSourceLocation(attr, ctx.sourceFile, ctx.filePath),
    suggestion: { message: `Rename the inner \`${propsName}\` binding.` },
  })
  return true
}

/**
 * What a closed-type rest spread's keys fall back to (#3851). JSX applies
 * attributes and spreads in order, and a spread overrides only with the
 * keys its object has: `<Chip tone="x" {...rest} />` keeps `tone="x"` when
 * the caller omitted `tone`. A closed rest spread is expanded into one
 * attribute per key the props type declares, so each key an earlier
 * attribute (or an expanded const spread) writes reads `rest.key ??
 * (earlier)` instead ({@link restKeyWithFallback}), and the earlier explicit
 * attribute is dropped: the expanded key now carries both values.
 *
 * `fallbacks` maps each closed rest spread to its keys' fallback sources,
 * and `properties` is `properties` without the dropped attributes. An
 * earlier value that has no source form (a JSX element prop) or may have an
 * effect (`isReadOnlyAttrValue`) is refused with BF021. `ref`, `key` and
 * event handlers are not attribute writes and are left as they are; an
 * open spread (`{...obj}`) writes keys nothing knows statically, so no
 * fallback reaches across it.
 */
function closedRestFallbacks(
  properties: readonly ts.JsxAttributeLike[],
  entries: ReadonlyMap<ts.JsxSpreadAttribute, ReadonlyArray<{ key: string; text: string }>>,
  ctx: TransformContext,
  writeTokens: KeyWriteTokens,
): { properties: ts.JsxAttributeLike[]; fallbacks: Map<ts.JsxSpreadAttribute, Map<string, RestKeyFallback>> } {
  const fallbacks = new Map<ts.JsxSpreadAttribute, Map<string, RestKeyFallback>>()
  const dropped = new Set<ts.JsxAttributeLike>()
  const lastWrite = new LastKeyWrites(writeTokens)
  for (const attr of properties) {
    if (ts.isJsxAttribute(attr)) {
      const name = attr.name.getText(ctx.sourceFile)
      if (name !== 'ref' && name !== 'key' && !isEventHandlerName(name)) lastWrite.set(name, 'attr', { attr, value: attrValueFallback(attr, ctx) })
      continue
    }
    if (!ts.isJsxSpreadAttribute(attr)) continue
    const constEntries = entries.get(attr)
    const source = constEntries ? null : closedRestSpreadSource(attr, ctx)
    if (constEntries) {
      for (const e of constEntries) lastWrite.set(e.key, 'bag', { value: { text: e.text, templateText: e.text, freeIdentifiers: new Set() } })
    } else if (source === null) {
      lastWrite.clear()
    } else {
      const keyFallbacks = closedRestKeyFallbacks(attr, source, lastWrite, dropped, ctx, writeTokens === elementWriteTokens)
      if (keyFallbacks.size > 0) fallbacks.set(attr, keyFallbacks)
    }
  }
  return { properties: properties.filter(attr => !dropped.has(attr)), fallbacks }
}

/**
 * The keys of each closed rest spread on an element that a write after it
 * always replaces on the server. JSX keeps the last write, so
 * `<label {...rest} htmlFor="x">` renders `for="x"` whatever `rest.htmlFor`
 * holds: the spread's expansion drops those keys. A later write replaces a
 * key when it is spelled the same (`htmlFor`) or names the attribute the
 * key renders as (`toSpreadAttrName`: a later `for` replaces `htmlFor`), in
 * any letter case (`foldAttrName`: a later `tabindex` replaces `tabIndex`).
 *
 * What counts as a later write: an explicit attribute the server renders
 * (not a client-only one, {@link isClientOnlyAttr}, which the server skips),
 * and a static const spread's entry. A later repeat of the same rest is
 * not one (it may omit an optional key; limitation `closed-rest-repeated`),
 * and an open spread writes keys nothing knows statically: neither replaces
 * anything here.
 */
function closedRestKeysWrittenLater(
  properties: readonly ts.JsxAttributeLike[],
  entries: ReadonlyMap<ts.JsxSpreadAttribute, ReadonlyArray<{ key: string; text: string }>>,
  ctx: TransformContext,
): Map<ts.JsxSpreadAttribute, Set<string>> {
  const result = new Map<ts.JsxSpreadAttribute, Set<string>>()
  const laterJsxNames = new Set<string>()
  const laterAttrNames = new Set<string>()
  // Each later write's attribute, `=`-prefixed as it renders, and, where
  // that name is certain ({@link foldedAttrName}), in the case a browser
  // compares it in.
  const noteWrite = (jsxName: string): void => {
    laterJsxNames.add(jsxName)
    laterAttrNames.add(`=${toHTMLAttrName(jsxName)}`)
    const folded = foldedAttrName(jsxName, 'attr')
    if (folded !== null) laterAttrNames.add(folded)
  }
  for (const attr of [...properties].reverse()) {
    if (ts.isJsxAttribute(attr)) {
      if (!isClientOnlyAttr(attr, ctx)) noteWrite(attr.name.getText(ctx.sourceFile))
      continue
    }
    if (!ts.isJsxSpreadAttribute(attr)) continue
    const constEntries = entries.get(attr)
    if (constEntries) {
      for (const e of constEntries) noteWrite(e.key)
      continue
    }
    if (closedRestSpreadSource(attr, ctx) === null) continue
    // A key that shares its attribute with another key of the rest is
    // replaced only by a write of its exact name ({@link restKeysSharingAttr}).
    const sameAttr = restKeysSharingAttr(ctx.analyzer.restPropsExpandedKeys)
    const folded = (key: string): string | null => (sameAttr.has(key) ? null : foldedAttrName(key, 'bag'))
    const written = ctx.analyzer.restPropsExpandedKeys.filter(key => laterJsxNames.has(key)
      || laterAttrNames.has(`=${toSpreadAttrName(key)}`)
      || laterAttrNames.has(folded(key) ?? '='))
    if (written.length > 0) result.set(attr, new Set(written))
  }
  return result
}

/**
 * Whether the server skips the explicit attribute `attr`: a `/* @client *\/`
 * value, or a reactive brand-package read deferred to hydrate (#1638). Its
 * binding is applied only on the client.
 */
function isClientOnlyAttr(attr: ts.JsxAttribute, ctx: TransformContext): boolean {
  const init = attr.initializer
  if (!init || !ts.isJsxExpression(init) || !init.expression) return false
  return hasLeadingClientDirective(init.expression, ctx.sourceFile) || shouldAutoDeferReactiveBrand(init.expression, ctx)
}

/** {@link closedRestFallbacks} for one closed rest spread reading its keys off `source`. */
function closedRestKeyFallbacks(
  attr: ts.JsxSpreadAttribute,
  source: string,
  lastWrite: LastKeyWrites,
  dropped: Set<ts.JsxAttributeLike>,
  ctx: TransformContext,
  attrNames: boolean,
): Map<string, RestKeyFallback> {
  const keyFallbacks = new Map<string, RestKeyFallback>()
  // Two keys of this rest that are one attribute to a browser (`tabIndex`,
  // `tabindex`) are both emitted, so neither may be the other's earlier
  // write: they keep matching by their exact name only.
  // Component props match by their exact name: no attribute is involved.
  const sameAttr = attrNames ? restKeysSharingAttr(ctx.analyzer.restPropsExpandedKeys) : new Set<string>()
  for (const key of ctx.analyzer.restPropsExpandedKeys) {
    const read = `${source}.${key}`
    const kind = sameAttr.has(key) ? 'exact' : 'bag'
    const earlier = lastWrite.get(key, kind)
    lastWrite.set(key, kind, { value: { text: read, templateText: read, freeIdentifiers: new Set([source]) } })
    if (!earlier) continue
    if (earlier.value === null || (earlier.attr && !isReadOnlyAttrValue(earlier.attr.initializer))) {
      const why = earlier.value === null ? 'its value has no expression form to keep' : 'its value may have an effect, which JS runs exactly once'
      ctx.analyzer.errors.push(createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, getSourceLocation(earlier.attr ?? attr, ctx.sourceFile, ctx.filePath), {
        message: `'${key}' is written before a {...${ctx.getJS(attr.expression)}} spread that may also carry it, and ${why} when the caller omits '${key}'.`,
        suggestion: { message: `Write '${key}' after the spread, or compute the value in a local const and pass that.` },
      }))
      continue
    }
    keyFallbacks.set(key, earlier.value)
    lastWrite.set(key, kind, {
      value: {
        text: restKeyWithFallback(read, earlier.value.text),
        templateText: restKeyWithFallback(read, earlier.value.templateText),
        freeIdentifiers: new Set([source, ...earlier.value.freeIdentifiers]),
      },
    })
    if (earlier.attr) dropped.add(earlier.attr)
  }
  return keyFallbacks
}

/** A value a closed rest spread's key falls back to ({@link closedRestFallbacks}): its source text and free names. */
interface RestKeyFallback {
  text: string
  /** `text` as a client-JS template reads it (`TransformContext.getTemplateJS`). */
  templateText: string
  freeIdentifiers: ReadonlySet<string>
}

/** The last write of a key before a spread: the explicit attribute that made it, if any, and its value (null when it has no expression form). */
interface KeyWrite {
  attr?: ts.JsxAttribute
  value: RestKeyFallback | null
}

/**
 * What wrote a key, for {@link KeyWriteTokens}: an explicit attribute
 * (`attr`), a spread bag's key (`bag`), or a bag key that matches its exact
 * name only (`exact`, {@link restKeysSharingAttr}).
 */
type KeyWriteKind = 'attr' | 'bag' | 'exact'

/**
 * The names a write of `name` counts as, for {@link closedRestFallbacks}.
 * Two writes of one name replace each other.
 */
type KeyWriteTokens = (name: string, kind: KeyWriteKind) => readonly string[]

/** A component prop: its name, as written. */
const propWriteTokens: KeyWriteTokens = name => [name]

/**
 * An element attribute: its name as written, and, where it is certain
 * ({@link foldedAttrName}), the attribute it renders as in the case a
 * browser compares it in, so an earlier `tabindex="1"` and a closed rest's
 * `tabIndex` are one attribute. The attribute name is `\0`-prefixed, so it
 * never equals a written name.
 */
const elementWriteTokens: KeyWriteTokens = (name, kind) => {
  const folded = kind === 'exact' ? null : foldedAttrName(name, kind)
  return folded === null ? [name] : [name, `\0${folded}`]
}

/**
 * The attribute a write of `name` renders as, in the case a browser
 * compares it in (`foldAttrName`), or null where matching by it is not
 * safe, so the write matches by its exact name as before:
 * - a bag key that renders with its own spelling (no spread rename) only
 *   when that spelling is the attribute in another letter case (`tabIndex`,
 *   `viewBox`); a key the reference writes as another name on some elements
 *   (`strokeWidth`, `stroke-width` on SVG) is not;
 * - never a boolean attribute (`hidden`, `HIDDEN`), whose presence, not its
 *   value, is what renders: a fallback chain could not tell which spelling
 *   renders.
 */
function foldedAttrName(name: string, kind: 'attr' | 'bag'): string | null {
  const rendered = kind === 'attr' ? toHTMLAttrName(name) : toSpreadAttrName(name)
  if (kind === 'bag' && rendered === name && foldAttrName(toHTMLAttrName(name)) !== foldAttrName(name)) return null
  const folded = foldAttrName(rendered)
  return isBooleanAttr(folded) ? null : folded
}

/**
 * The keys of a closed rest that render as the same attribute as another
 * of its keys (`tabIndex` and `tabindex`, `foldAttrName`). The rest emits
 * each of them, so matching them to an earlier or later write by the
 * attribute would merge two keys the caller writes separately.
 */
function restKeysSharingAttr(keys: readonly string[]): ReadonlySet<string> {
  const byAttr = new Map<string, string[]>()
  for (const key of keys) {
    const attr = foldedAttrName(key, 'bag')
    if (attr !== null) byAttr.set(attr, [...(byAttr.get(attr) ?? []), key])
  }
  return new Set([...byAttr.values()].filter(group => group.length > 1).flat())
}

/** The last {@link KeyWrite} of each name, as {@link KeyWriteTokens} groups them. */
class LastKeyWrites {
  private readonly byToken = new Map<string, { order: number; write: KeyWrite }>()
  private count = 0

  constructor(private readonly tokens: KeyWriteTokens) {}

  set(name: string, kind: KeyWriteKind, write: KeyWrite): void {
    const entry = { order: this.count++, write }
    for (const token of this.tokens(name, kind)) this.byToken.set(token, entry)
  }

  /** The latest write any of the name's tokens records. */
  get(name: string, kind: KeyWriteKind): KeyWrite | undefined {
    let latest: { order: number; write: KeyWrite } | undefined
    for (const token of this.tokens(name, kind)) {
      const entry = this.byToken.get(token)
      if (entry && (!latest || entry.order > latest.order)) latest = entry
    }
    return latest?.write
  }

  clear(): void {
    this.byToken.clear()
  }
}

/**
 * `read`, or `fallback` when the key `read` reads is absent. A caller's
 * explicit `null` reads as absent too, as everywhere a template tests
 * whether a spread carries a key: no template backend tells the two apart.
 */
function restKeyWithFallback(read: string, fallback: string): string {
  return `${read} ?? (${fallback})`
}

/**
 * A JSX attribute's value as a fallback of a later closed rest spread
 * ({@link closedRestFallbacks}): `true` for a bare attribute, the string
 * literal, or the expression. Null for a value with no expression form (a
 * JSX element, an empty `{}`).
 */
function attrValueFallback(attr: ts.JsxAttribute, ctx: TransformContext): RestKeyFallback | null {
  const value = attr.initializer
  if (value === undefined) return { text: 'true', templateText: 'true', freeIdentifiers: new Set() }
  if (ts.isStringLiteral(value)) {
    const text = codeSafeStringLiteral(value.text)
    return { text, templateText: text, freeIdentifiers: new Set() }
  }
  if (!ts.isJsxExpression(value) || value.expression === undefined) return null
  const expr = unwrapTransparentTsWrappers(value.expression)
  if (ts.isJsxElement(expr) || ts.isJsxSelfClosingElement(expr) || ts.isJsxFragment(expr)) return null
  return {
    text: ctx.getJS(value.expression),
    templateText: ctx.getTemplateJS(value.expression),
    freeIdentifiers: extractFreeIdentifiersFromNode(value.expression),
  }
}

/**
 * How an element's or component call's static const spreads resolve
 * against everything else it is given (#3844): `entries` maps each spread
 * of a const holding a static object literal to the `key: value-source`
 * pairs it passes, and `properties` is the attribute list without the
 * explicit attributes such a spread overrides.
 *
 * JSX applies attributes and spreads in order and the last write of a key
 * wins, so the plan walks them from the last: a key an explicit attribute
 * or an expanded spread writes is dropped from every earlier explicit
 * attribute and expanded spread. A spread that is not expanded (`{...rest}`,
 * a computed object) overrides nothing statically; what it holds is merged
 * at render time after what comes before it, as before. Each key is
 * therefore written once, with the value JS gives it. When an overridden
 * attribute's value may have an effect, nothing is expanded (see the end
 * of the function).
 */
function staticSpreadPlan(attributes: ts.JsxAttributes, ctx: TransformContext): {
  properties: ts.JsxAttributeLike[]
  entries: Map<ts.JsxSpreadAttribute, Array<{ key: string; text: string }>>
} {
  const entries = new Map<ts.JsxSpreadAttribute, Array<{ key: string; text: string }>>()
  const overridden = new Set<ts.JsxAttributeLike>()
  const written = new Set<string>()
  for (const attr of [...attributes.properties].reverse()) {
    if (ts.isJsxAttribute(attr)) {
      const name = attr.name.getText(ctx.sourceFile)
      if (written.has(name)) overridden.add(attr)
      written.add(name)
      continue
    }
    const spread = expandStaticConstSpread(attr, ctx)
    if (!spread) continue
    entries.set(attr, spread.filter(e => !written.has(e.key)))
    for (const e of spread) written.add(e.key)
  }
  // Dropping an overridden attribute drops the evaluation of its value. JS
  // still evaluates it, so a value that may have an effect (a call, an
  // assignment) keeps every spread of the element a spread, merged in order
  // at render time.
  if ([...overridden].some(attr => !ts.isJsxAttribute(attr) || !isEffectFreeAttrValue(attr.initializer))) {
    return { properties: [...attributes.properties], entries: new Map() }
  }
  return { properties: attributes.properties.filter(attr => !overridden.has(attr)), entries }
}

/**
 * Whether evaluating a JSX attribute's value can have no effect: no value
 * (`disabled`), a string, or an expression {@link isEffectFreeExpression}
 * accepts.
 */
function isEffectFreeAttrValue(value: ts.JsxAttributeValue | undefined): boolean {
  if (value === undefined || ts.isStringLiteral(value)) return true
  if (!ts.isJsxExpression(value)) return false
  return value.expression === undefined || isEffectFreeExpression(value.expression)
}

/**
 * Whether a JSX attribute's value reads without an effect for a closed
 * rest spread's fallback ({@link closedRestFallbacks}), which evaluates it
 * only when the caller omits the key: an {@link isEffectFreeAttrValue}
 * value, or a member read off a name (`props.title`, `row?.label`). A prop
 * or row read has no effect the render can observe; anything else (a call,
 * an assignment) is refused, since JS evaluates it exactly once.
 */
function isReadOnlyAttrValue(value: ts.JsxAttributeValue | undefined): boolean {
  if (isEffectFreeAttrValue(value)) return true
  if (value === undefined || !ts.isJsxExpression(value) || value.expression === undefined) return false
  let expr: ts.Expression = value.expression
  while (ts.isParenthesizedExpression(expr) || ts.isPropertyAccessExpression(expr)) expr = expr.expression
  return ts.isIdentifier(expr)
}

/**
 * A literal (string, number, boolean, `null`, a template literal without
 * substitutions, a negated number) or a plain name (`label`), possibly
 * parenthesized. Anything else is treated as possibly having an effect: a
 * call, an assignment, `new`, an operator, and also a member access
 * (`props.value.title`), which can run a getter.
 */
function isEffectFreeExpression(expr: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expr)) return isEffectFreeExpression(expr.expression)
  if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) || ts.isIdentifier(expr)) return true
  if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword || expr.kind === ts.SyntaxKind.NullKeyword) return true
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken) return ts.isNumericLiteral(expr.operand)
  return false
}

/**
 * The entries of a spread of a const holding a static object literal
 * (`const base = { label: 'x', tone: 'info' }`, `<Chip {...base} />`), as
 * the `key: value-source` pairs the spread passes, one per key with the
 * value of its last occurrence in the literal (#3844). Carried that way,
 * every backend reads each value as a literal instead of a bag no template
 * binds; {@link staticSpreadPlan} resolves them against the element's other
 * attributes.
 *
 * Only when the read reaches the const (`resolveStaticConstBinding`; a
 * module const also not shadowed by a component binding) and every entry
 * is a plain `key: value` whose value reads no name (a literal, or an array
 * or object of literals), and whose key is not `key`, `ref` or an event
 * handler name. `null` otherwise, and the spread stays a spread.
 */
function expandStaticConstSpread(attr: ts.JsxSpreadAttribute, ctx: TransformContext): Array<{ key: string; text: string }> | null {
  const init = staticConstInitializerOf(attr.expression, ctx)
  if (!init || !ts.isObjectLiteralExpression(init)) return null
  return staticObjectSpreadEntries(init)
}

/**
 * The initializer of the const a bare-name read `expr` reaches, when that
 * const holds an array or object literal (`const QS = ['a', 'b']`,
 * `const base = { label: 'x' }`): the read is the const's value, so the IR
 * can carry the literal in its place. Which declaration the name reaches is
 * `resolveStaticConstBinding`'s decision; a module const a component
 * binding of the same name hides (`function C({ QS })`) is not reached.
 * `null` for any other read or initializer.
 */
function staticConstInitializerOf(expr: ts.Expression, ctx: TransformContext): ts.ArrayLiteralExpression | ts.ObjectLiteralExpression | null {
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isIdentifier(expr)) return null
  const name = expr.text
  const constant = resolveStaticConstBinding(name, ctx.analyzer.localConstants, n => ctx.scope.isBound(n))
  const kind = constant?.parsed?.kind
  if (!constant || (kind !== 'object-literal' && kind !== 'array-literal')) return null
  if (constant.isModule && componentScopeNames(ctx.analyzer).has(name)) return null
  const init = parseConstInitializer(constant)
  if (!init || !(ts.isObjectLiteralExpression(init) || ts.isArrayLiteralExpression(init))) return null
  return init
}

/**
 * `value` with `staticConstLiteral` set when the prop's value is a bare read
 * of a const holding a fully static array or object literal (`<Kid xs={QS} />`
 * beside `const QS = ['a', 'b']`): only a literal that reads no name and
 * calls nothing (`isFullyStaticLiteral`). `value` unchanged otherwise.
 */
function withStaticConstLiteral(value: AttrValue, attr: ts.JsxAttribute, ctx: TransformContext): AttrValue {
  if (value.kind !== 'expression' || !attr.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) return value
  const init = staticConstInitializerOf(attr.initializer.expression, ctx)
  if (!init) return value
  const parsed = tsNodeToParsedExpr(init)
  if (isFullyStaticLiteral(parsed)) return { ...value, staticConstLiteral: { expr: astText(init), parsed } }
  // A module array const whose spreads Phase 1 expanded (`[...BASE, 'z']`,
  // #3979) passes its expanded elements, spelled from that tree.
  const expanded = expandedArraySpread(attr.initializer.expression, ctx)
  if (!expanded) return value
  return { ...value, staticConstLiteral: { expr: stringifyParsedExpr(expanded), parsed: expanded } }
}

/**
 * The parsed value of the const a bare-name read `expr` reaches, when it is
 * an array literal `expandModuleArraySpreads` expanded to fully static
 * elements; `null` otherwise.
 */
function expandedArraySpread(expr: ts.Expression, ctx: TransformContext): ParsedExpr | null {
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isIdentifier(expr)) return null
  const constant = resolveStaticConstBinding(expr.text, ctx.analyzer.localConstants, n => ctx.scope.isBound(n))
  const parsed = constant?.isModule ? constant.parsed : undefined
  return parsed?.kind === 'array-literal' && isFullyStaticLiteral(parsed) ? parsed : null
}

/**
 * {@link expandStaticConstSpread}'s entries of the object literal `init`,
 * or `null` when one of them has no per-key form.
 */
function staticObjectSpreadEntries(init: ts.ObjectLiteralExpression): Array<{ key: string; text: string }> | null {
  const entries = new Map<string, string>()
  for (const prop of init.properties) {
    if (!ts.isPropertyAssignment(prop)) return null
    const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null
    if (key === null || key === 'key' || key === 'ref' || isEventHandlerName(key)) return null
    if (freeIdentifiers(tsNodeToParsedExpr(prop.initializer))?.size !== 0) return null
    entries.set(key, astText(prop.initializer))
  }
  return [...entries].map(([key, text]) => ({ key, text }))
}

/**
 * Whether `{...name}` spreads a binding spelled like the component's props
 * object (`SpreadAttr.shadowsPropsObject`): a loop row or callback parameter
 * of that name hides the props object at the spread (#3727).
 */
function spreadShadowsPropsObject(attr: ts.JsxSpreadAttribute, ctx: TransformContext): boolean {
  const propsName = ctx.analyzer.propsObjectName
  if (propsName === null) return false
  let expr: ts.Expression = attr.expression
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  return ts.isIdentifier(expr) && expr.text === propsName && ctx.scope.isBound(propsName)
}

/**
 * Which caller prop bag a spread forwards whole (`SpreadAttr.callerBag`):
 * its `expr` / `templateExpr` resolved through any alias hop
 * (`resolveRestSpreadOriginCore`). A name an enclosing loop row or callback
 * binds is that binding, not the component's bag (#3713: `items.map((props)
 * => <Tag {...props} />)`).
 */
function callerBagOfSpread(value: SpreadAttr, ctx: TransformContext): 'props' | 'rest' | undefined {
  const constants = constantValuesByName(ctx)
  for (const name of new Set([value.expr, value.templateExpr])) {
    if (!name || ctx.scope.isBound(name)) continue
    const origin = resolveRestSpreadOriginCore(ctx.analyzer, constants, name)
    if (origin !== null) return origin
  }
  return undefined
}

// Extract free identifiers from an attribute's initializer expression
// (#1267). Returns undefined for boolean shorthand / string-literal attrs
// that have no expression. Downstream callers can ask
// `attr.freeIdentifiers?.has(name)` instead of running word-boundary regex
// against the value string.
function attrFreeIdentifiers(attr: ts.JsxAttribute): ReadonlySet<string> | undefined {
  if (
    !attr.initializer
    || !ts.isJsxExpression(attr.initializer)
    || !attr.initializer.expression
  ) {
    return undefined
  }
  return extractFreeIdentifiersFromNode(attr.initializer.expression)
}

// AST-derived reactivity flags for the Solid-style wrap-by-default fallback
// (#940 / #942). Computed from the source JSX expression rather than the
// expanded value string because a regex over the expanded string would
// false-match call-like substrings inside string literals — most notoriously
// CSS like `style={{ color: 'hsl(221 83% 53%)' }}`. Boolean shorthand
// (`<X disabled />`) and string literals have no expression to analyze, so
// they get the empty-flags fallback below; collect-elements.ts then treats
// them as static.
function computeReactivityFlags(
  attr: ts.JsxAttribute,
  ctx: TransformContext,
): { callsReactiveGetters?: boolean; hasFunctionCalls?: boolean } {
  if (
    !attr.initializer
    || !ts.isJsxExpression(attr.initializer)
    || !attr.initializer.expression
  ) {
    return {}
  }
  const expr = attr.initializer.expression
  return {
    callsReactiveGetters: exprCallsReactiveGetters(expr, ctx) || undefined,
    hasFunctionCalls: exprHasFunctionCalls(expr) || undefined,
  }
}

/**
 * An event handler's source as `IREvent.handler`: one expression that
 * emitters pass verbatim as the listener argument, so a comma sequence
 * (`{a, b}`) is parenthesized (#3538).
 */
function eventHandlerText(handlerExpr: ts.Expression, ctx: TransformContext): string {
  const isSequence =
    ts.isBinaryExpression(handlerExpr) && handlerExpr.operatorToken.kind === ts.SyntaxKind.CommaToken
  return isSequence ? `(${ctx.getJS(handlerExpr)})` : ctx.getJS(handlerExpr)
}

/**
 * Emit BF047 if a ref / event-handler callback body references a
 * JSX-typed branch-local — the multi-return pipeline has no way to
 * keep the JSX live as a runtime value here (substituting the JSX
 * literal into the emitted callback body would produce TS JSX
 * inside a JS string, and leaving the bare identifier produces a
 * runtime ReferenceError at hydrate). See #1414 cell 5.
 */
function reportJsxBranchLocalInCallback(expr: ts.Expression, ctx: TransformContext): void {
  const jsxNames = ctx._jsxBranchLocalNames
  if (!jsxNames || jsxNames.size === 0) return
  const refs = extractFreeIdentifiersFromNode(expr)
  for (const name of refs) {
    if (jsxNames.has(name)) {
      ctx.analyzer.errors.push(
        createError(
          ErrorCodes.JSX_BRANCH_LOCAL_IN_CALLBACK,
          getSourceLocation(expr, ctx.sourceFile, ctx.filePath),
          { message: `JSX-typed branch local '${name}' referenced inside a callback body (ref / event handler). Render it as a child instead: \`<div ref={...}>{${name}}</div>\`.` },
        ),
      )
      return
    }
  }
}

function processAttributes(
  attributes: ts.JsxAttributes,
  ctx: TransformContext
): ProcessedAttributes {
  const attrs: IRAttribute[] = []
  const events: IREvent[] = []
  let ref: string | null = null
  let refExpr: ts.Expression | null = null
  let hasSpread = false
  const spreadPlan = staticSpreadPlan(attributes, ctx)
  const restPlan = closedRestFallbacks(spreadPlan.properties, spreadPlan.entries, ctx, elementWriteTokens)
  const writtenLater = closedRestKeysWrittenLater(restPlan.properties, spreadPlan.entries, ctx)

  for (const attr of restPlan.properties) {
    if (ts.isJsxSpreadAttribute(attr)) {
      hasSpread = true
      attrs.push(...expandSpreadAttribute(attr, ctx, spreadPlan.entries.get(attr), restPlan.fallbacks.get(attr), writtenLater.get(attr)))
      continue
    }

    if (!ts.isJsxAttribute(attr)) continue

    const rawName = attr.name.getText(ctx.sourceFile)

    // ref is captured separately (not pushed into `attrs`) because it never
    // appears in the rendered HTML — it's a compile-time binding from the
    // JSX call site to the runtime DOM element, surfaced via the IRElement
    // `ref` field for the client-JS emitter.
    if (rawName === 'ref') {
      if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
        reportJsxBranchLocalInCallback(attr.initializer.expression, ctx)
        ref = ctx.getJS(attr.initializer.expression)
        refExpr = attr.initializer.expression
      }
      continue
    }

    // Event handlers are pulled out of `attrs` for the same reason as ref:
    // they're wired up at hydration time (delegated event registration) and
    // must not leak into rendered HTML. The DOM event name is lowercase
    // (`click`, not `Click`), so strip the `on` prefix and downcase.
    if (isEventHandlerName(rawName)) {
      if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
        const handlerExpr = attr.initializer.expression
        reportJsxBranchLocalInCallback(handlerExpr, ctx)
        events.push({
          name: rawName.slice(2).toLowerCase(),
          originalAttr: rawName,
          handler: eventHandlerText(handlerExpr, ctx),
          loc: getSourceLocation(attr, ctx.sourceFile, ctx.filePath),
        })
      }
      continue
    }

    // Normalize the JSX prop spelling to the HTML/SVG attribute name ONCE,
    // here in Phase 1, so IRAttribute.name is already the name every
    // adapter emits verbatim (#2172): React-style HTML camelCase aliases
    // lower (`htmlFor` → `for`, `tabIndex` → `tabindex`, `readOnly` →
    // the BOOLEAN_ATTRS member `readonly`), SVG presentation attrs
    // kebab-case (`strokeWidth` → `stroke-width`), case-sensitive SVG XML
    // names (`viewBox`) and everything unknown (`data-*`, custom-element
    // attrs) pass through. Previously each adapter re-derived (at most)
    // `className` → `class` itself and every other alias leaked into the
    // emitted HTML as an unknown attribute the browser ignores. Intrinsic
    // elements only — component props (IRProp) keep the user's API names.
    const name = toHTMLAttrName(rawName)

    let value = getAttributeValue(attr, ctx)
    let clientOnly: boolean | undefined
    if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
      if (value.kind === 'expression' && value.templateExpr === undefined) {
        const rewritten = rewriteBarePropRefs(value.expr, attr.initializer.expression, ctx)
        if (rewritten !== value.expr) {
          value = { ...value, templateExpr: rewritten }
        }
      }
      // `/* @client */` in attribute initializer position: defer the
      // attribute to hydrate. Detection routed through the shared
      // helper so it agrees with JSX-child / component-prop sites.
      // Downstream routing: collect-elements wires this into
      // `reactiveAttrs` for elements; html-template strips it from
      // the SSR template (and from `renderChild` for components).
      //
      // Reactive brand-package reads (`value={form.field('x').value()}`)
      // are auto-deferred the same way: the SSR lambda can't evaluate the
      // init-scope form state, so defer instead of raising BF061 (#1638).
      if (isClientOnlyAttr(attr, ctx)) {
        clientOnly = true
      }
    }

    const freeIdentifiers = attrFreeIdentifiers(attr)
    attrs.push({
      name,
      value,
      clientOnly,
      loc: getSourceLocation(attr, ctx.sourceFile, ctx.filePath),
      ...computeReactivityFlags(attr, ctx),
      ...(freeIdentifiers !== undefined && { freeIdentifiers }),
    })
  }
  markAttrsOverridableBySpread(attrs, ctx)
  markAttrsShadowingSpreadAliases(attrs, ctx)

  // The ref callback is resolved once, for both the SSR-portal recognition
  // and BF063. BF063 runs after the loop so it sees every attribute this
  // element's JSX renders, whether `ref` came before or after it.
  let ssrPortalOwnerScope = false
  if (refExpr) {
    const refCallback = resolveRefCallback(refExpr)
    ssrPortalOwnerScope = isSsrPortalRefCallback(refCallback)
    if (!hasSpread) recordRefAttrsAbsentAtSsr(refExpr, refCallback, attributes, attrs, ctx)
  }

  return { attrs, events, ref, ssrPortalOwnerScope }
}

// =============================================================================
// A literal attribute a later open spread may override
// =============================================================================

/**
 * Sets `IRAttribute.spreadOverridable` on each literal or bare boolean
 * attribute that a later open spread may also carry the key of
 * (`<p title="a" {...rest}>`). JS applies attributes and spreads in order
 * and the last write wins, so the element renders the key once, with the
 * spread's value; a template adapter that prints the literal and then the
 * bag prints it twice, and a browser keeps the first.
 *
 * Whether the bag holds the key is known only at render time, so the
 * decision here is the condition: the attribute's own value when every such
 * spread lacks the key. It is built once, as an expression over the spread's
 * own source, and every adapter lowers it with its existing attribute
 * machinery (`renderElementAttributes`).
 *
 * A spread this does not guard (`unreadableBag`) keeps today's output. An
 * expression-valued attribute (`title={x}`) is not guarded either: its value
 * may be nullish or have an effect, which the condition would have to carry.
 */
function markAttrsOverridableBySpread(
  attrs: readonly IRAttribute[],
  ctx: TransformContext,
): void {
  if (!attrs.some(attr => attr.value.kind === 'spread')) return
  attrs.forEach((attr, index) => {
    const value = attr.value
    // A closed rest key carrying an earlier write as its fallback
    // (`rest.title ?? ("a")`, {@link closedRestFallbacks}) is guarded the
    // same way, so neither the rest's value nor the earlier write hides a
    // later bag's value.
    const restRead = value.kind === 'expression' && attr.restExpandedKey ? attr.restRead : undefined
    if (value.kind !== 'literal' && value.kind !== 'boolean-attr' && restRead === undefined) return
    const tests = laterBagKeyTests(attr, attrs.slice(index + 1), ctx)
    if (tests.missing.length === 0) return
    let expr: string
    let templateExpr: string
    if (value.kind === 'expression') {
      // A later bag that writes the attribute replaces the rest's value as
      // well as its fallback: JSX keeps the last write.
      const guardedRest = (missing: string[], own: string): string => `${missing.join(' && ')} ? (${own}) : undefined`
      expr = guardedRest(tests.missing, value.expr)
      templateExpr = guardedRest(tests.templateMissing, value.templateExpr ?? value.expr)
    } else {
      const own = value.kind === 'literal' ? codeSafeStringLiteral(value.value) : 'true'
      const guarded = (missing: string[]): string => `${missing.join(' && ')} ? ${own} : undefined`
      expr = guarded(tests.missing)
      templateExpr = guarded(tests.templateMissing)
    }
    attr.spreadOverridable = {
      ...AttrValueOf.expression(expr, templateExpr === expr ? undefined : { templateExpr }),
      parsed: parseExpression(expr),
      ...(value.kind === 'literal' && { literalText: true as const }),
    }
    if (tests.aliasOverriders.length > 0) attr.spreadAliasOverriders = tests.aliasOverriders
  })
}

/**
 * Sets `IRAttribute.spreadAliasShadows` on each attribute written after an
 * open spread whose bag may carry the same attribute under a key a JSX
 * runtime keeps apart from the attribute's own (`htmlFor` beside `for`,
 * `tabIndex` beside `tabindex`, `spreadKeysAliasingAttr`). Only the JSX
 * runtimes (the reference, the client JS) read it, so the keys are theirs,
 * whatever the target adapter's spread helper renames. JS keeps the
 * last write, so `<label {...rest} htmlFor="y">` renders one `for`, the
 * literal's; a JSX runtime that writes the literal as `for` and the bag key
 * as `htmlFor` holds two props and renders both.
 *
 * A closed rest key (`restExpandedKey`) is left as it is: when the rest
 * lacks the key at render time, the earlier bag's value is the last write.
 */
function markAttrsShadowingSpreadAliases(attrs: IRAttribute[], ctx: TransformContext): void {
  const firstSpread = attrs.findIndex(attr => attr.value.kind === 'spread')
  if (firstSpread < 0) return
  attrs.forEach((attr, index) => {
    if (index <= firstSpread || attr.value.kind === 'spread' || attr.restExpandedKey) return
    const aliasKeys = spreadKeysAliasingAttr(toSpreadAttrName(attr.name))
    if (aliasKeys.length === 0) return
    const shadowed = new Set<string>()
    for (const spread of attrs.slice(0, index)) {
      if (spread.value.kind !== 'spread') continue
      for (const key of keysBagMayClear(spread.value.expr, aliasKeys, ctx)) shadowed.add(key)
    }
    if (shadowed.size > 0) attr.spreadAliasShadows = [...shadowed]
  })
}

/**
 * {@link keysBagMayCarry} for a key a JSX runtime only clears, never reads:
 * a props object whose type admits undeclared keys (`props: Record<string,
 * unknown>`) may carry any of them. The literal guard keeps the narrower
 * answer, as reading an undeclared prop off it fails on a template adapter.
 */
function keysBagMayClear(spreadExpr: string, keys: readonly string[], ctx: TransformContext): readonly string[] {
  const name = spreadExpr.trim()
  if (name === ctx.analyzer.propsObjectName && !ctx.scope.isBound(name) && ctx.analyzer.propsObjectTypeOpen) return keys
  const literal = literalBagKeys(constBagInitializer(parseExpression(name), ctx))
  if (literal !== null) return keys.filter(key => literal.has(key))
  return keysBagMayCarry(spreadExpr, keys, ctx)
}

/**
 * A spread of a component `const` (`const sizeAttrs = size ? {…} : {}`)
 * read as its initializer, one hop; any other expression as it is.
 */
function constBagInitializer(parsed: ParsedExpr | null, ctx: TransformContext): ParsedExpr | null {
  if (parsed?.kind !== 'identifier' || ctx.scope.isBound(parsed.name)) return parsed
  const constant = constantsByName(ctx).get(parsed.name)
  return (constant?.declarationKind === 'const' && constant.parsed) || parsed
}

/**
 * The keys an inline object spread can carry when it spells them all
 * (`{...(size ? { width: size } : {})}`, `{...(on && { title: 't' })}`), or
 * null when it may carry others (a nested spread, any other expression).
 */
function literalBagKeys(parsed: ParsedExpr | null): Set<string> | null {
  if (parsed === null) return null
  switch (parsed.kind) {
    case 'object-literal':
      return parsed.properties.every(p => p.kind === 'prop')
        ? new Set(parsed.properties.map(p => (p.kind === 'prop' ? p.key : '')))
        : null
    case 'conditional': {
      const consequent = literalBagKeys(parsed.consequent)
      const alternate = consequent && literalBagKeys(parsed.alternate)
      return consequent && alternate ? new Set([...consequent, ...alternate]) : null
    }
    // A falsy left side spreads nothing.
    case 'logical': return parsed.op === '&&' ? literalBagKeys(parsed.right) : null
    default: return null
  }
}

/**
 * The tests {@link markAttrsOverridableBySpread} guards `attr` by: for each
 * later open spread whose bag may carry the attribute, a `bag.key == null`
 * per key that writes it (`missing`, and `templateMissing` as a client-JS
 * template reads the bag), and the spreads among them that may write it
 * under another key than a JSX runtime's own (`aliasOverriders`).
 */
function laterBagKeyTests(
  attr: IRAttribute,
  later: readonly IRAttribute[],
  ctx: TransformContext,
): { missing: string[]; templateMissing: string[]; aliasOverriders: SpreadAliasOverrider[] } {
  // The keys a spread bag writes the attribute under: the name as the IR
  // has it, every bag key the target adapter's spread helper renames to that
  // attribute (`spreadKeysRenamedTo` over its `spreadKeyRenames`: `htmlFor`
  // for `for` everywhere, `crossOrigin` for `crossorigin` on Pebble and the
  // reference only), and, where the helper keeps a key's spelling, every key
  // that spells the attribute in another letter case (`tabIndex` for
  // `tabindex`). Where the helper writes the key as another attribute
  // (`cross-origin`, `tab-index`) the literal stays. `class` is read only as
  // `className`, the key the reference writes it under.
  const attrName = toSpreadAttrName(attr.name)
  const keys = bagKeysWritingAttr(attrName, ctx)
  const runtimeKey = jsxAttrKey(attrName)
  const result = { missing: [] as string[], templateMissing: [] as string[], aliasOverriders: [] as SpreadAliasOverrider[] }
  for (const spread of later) {
    if (spread.value.kind !== 'spread') continue
    const bag = spreadBagReader(spread.value, ctx)
    const carried = bag === null ? [] : keysBagMayCarry(spread.value.expr, keys, ctx)
    if (bag === null || carried.length === 0) continue
    const templateBag = spread.value.templateExpr === undefined ? bag : spreadBagReader({ ...spread.value, expr: spread.value.templateExpr }, ctx)
    for (const key of carried) {
      result.missing.push(`${bag(key)} == null`)
      result.templateMissing.push(`${(templateBag ?? bag)(key)} == null`)
    }
    const aliasKeys = carried.filter(key => key !== runtimeKey)
    if (aliasKeys.length > 0) result.aliasOverriders.push({ bag: spread.value.expr, keys: aliasKeys })
  }
  return result
}

/**
 * How to read a key off a spread's bag, as source text, or null when the
 * spread is not one every adapter can read twice. It must name a bag the
 * template holds as a value (the component's props or rest, a destructured
 * prop, a signal or memo getter, a loop row), as an identifier, a member
 * chain over one, or a call of a getter with no arguments. A local `const`
 * (`const sizeAttrs = size ? {…} : {}`), a conditional spread and a call with
 * arguments are inlined or lowered by the adapters in ways a key read off
 * them does not survive, so those keep their output.
 */
function spreadBagReader(value: SpreadAttr, ctx: TransformContext): ((key: string) => string) | null {
  const text = value.expr.trim()
  const parsed = parseExpression(text)
  if (!isReadableBag(parsed, value, ctx)) return null
  // JSX spreads a nullish bag as nothing, so a read of a bag that may be
  // `undefined` (an optional prop, a signal) must not throw: `bag?.k`. A
  // rest binding and the props object always hold an object.
  return bagKeyReader(text, !isNeverNullishBag(parsed, ctx))
}

/** A read of key `key` off the bag spelled `text`; `?.` when the bag may be nullish. */
function bagKeyReader(text: string, nullable: boolean): (key: string) => string {
  return (key) => /^[A-Za-z_$][\w$]*$/.test(key)
    ? `${text}${nullable ? '?.' : '.'}${key}`
    : `${text}${nullable ? '?.' : ''}[${codeSafeStringLiteral(key)}]`
}

/** A spread bag that is always an object: the rest binding (or an alias of it) or the props object. */
function isNeverNullishBag(parsed: ParsedExpr | null, ctx: TransformContext): boolean {
  if (parsed?.kind !== 'identifier' || ctx.scope.isBound(parsed.name)) return false
  const restName = ctx.analyzer.restPropsName
  return (restName !== null && isRestBinding(parsed.name, restName, ctx)) || parsed.name === ctx.analyzer.propsObjectName
}

/**
 * The spread bag keys the target adapter's spread helper renders as the
 * attribute `attrName`: the name itself (`for`; not `class`, see below) and each key it
 * renames to it (`spreadKeysRenamedTo` over `TemplateAdapter.spreadKeyRenames`:
 * `htmlFor` for `for` everywhere, `crossOrigin` for `crossorigin` only where
 * the helper renames it), and, where the helper writes a key with the bag's
 * spelling (`TemplateAdapter.spreadKeysVerbatim`), each key that spells the
 * attribute in another letter case (`spreadKeysInOtherCase`: `tabIndex` for
 * `tabindex`), which a browser takes for the same attribute. The one answer to "does this bag write that
 * attribute?" for the literal guard ({@link markAttrsOverridableBySpread}).
 */
function bagKeysWritingAttr(attrName: string, ctx: TransformContext): string[] {
  const renamed = spreadKeysRenamedTo(attrName, ctx.analyzer.spreadKeyRenames)
  const otherCase = ctx.analyzer.spreadKeysVerbatim ? spreadKeysInOtherCase(attrName) : []
  // `class` is read only as `className`: the reference writes the
  // attribute as the JSX key `className`, so a bag's `class` is another key
  // there and renders beside it, not over it.
  return attrName === 'class' ? renamed : [attrName, ...renamed, ...otherCase]
}

function isReadableBag(parsed: ParsedExpr | null, value: SpreadAttr, ctx: TransformContext): boolean {
  if (parsed === null) return false
  switch (parsed.kind) {
    case 'identifier': return isBagName(parsed.name, value, ctx)
    case 'member': return !parsed.computed && !parsed.optional && isReadableBag(parsed.object, value, ctx)
    case 'call': {
      const getter = parsed.callee.kind === 'identifier' ? parsed.callee.name : null
      return parsed.args.length === 0 && getter !== null && !ctx.scope.isBound(getter)
        && (ctx.analyzer.signals.some(sig => sig.getter === getter) || ctx.analyzer.memos.some(memo => memo.name === getter))
    }
    default: return false
  }
}

/** A name that holds a bag as a value in the template: see {@link spreadBagReader}. */
function isBagName(name: string, value: SpreadAttr, ctx: TransformContext): boolean {
  if (ctx.scope.isBound(name)) return true
  // A rest bag spelled like the props object (`{ size, ...props }`): a template
  // adapter reads `props.k` as the prop `k`, not as a key of the bag.
  if (ctx.analyzer.propsObjectName === null && name === propsObjectIdentifier(null)) return false
  return callerBagOfSpread({ ...value, expr: name, templateExpr: undefined }, ctx) !== undefined
    || name === ctx.analyzer.propsObjectName
    || ctx.analyzer.propsParams.some(param => param.name === name)
}

/**
 * The keys of `keys` the spread may carry. A rest bag lacks the keys its
 * destructure took. The props object spreads only the props the type
 * declares, so it lacks a key none of them spells; guarding it would read a
 * prop the component never declared.
 */
function keysBagMayCarry(spreadExpr: string, keys: readonly string[], ctx: TransformContext): readonly string[] {
  const name = spreadExpr.trim()
  const restName = ctx.analyzer.restPropsName
  if (restName && isRestBinding(name, restName, ctx)) {
    const taken = new Set(restBagOmittedKeys(ctx.analyzer))
    return keys.filter(key => !taken.has(key))
  }
  if (name === ctx.analyzer.propsObjectName && !ctx.scope.isBound(name)) {
    const declared = new Set(ctx.analyzer.propsParams.map(param => param.sourceName ?? param.name))
    return keys.filter(key => declared.has(key))
  }
  return keys
}

// =============================================================================
// Ref-written attribute absent at SSR (BF063)
// =============================================================================

/**
 * BF063: a `ref` callback that unconditionally writes an attribute at mount
 * which the element's own JSX never renders. A `ref` callback never runs at
 * SSR, so the server HTML always lacks that attribute and the first client
 * pass adds it — the pre- and post-hydration DOM differ, a visible snap at
 * the hydrate boundary.
 *
 * Deliberately narrow, so it only fires where the divergence is certain:
 *
 *   - The callback resolves statically (`resolveRefCallback`): an inline
 *     arrow / function expression, or a named local function. Anything else
 *     — an imported helper, a prop, a call result — is opaque.
 *   - Only mount-time writes to the callback's own element parameter count
 *     (see `collectMountAttrWrites`), and only those no later removal
 *     cancels.
 *   - An attribute the JSX renders in any form is skipped: SSR emits it, and
 *     whether an effect's first run agrees with the rendered value is not
 *     decidable here — `data-state="closed"` overwritten by an effect that
 *     computes `closed` on mount is the correct, common case.
 *   - An element with a spread (`{...props}`, which may render the
 *     attribute) is skipped by the caller, and a leading `/* @client *\/` on
 *     the ref expression opts out (the author accepts the attribute
 *     appearing only after hydration).
 *
 * Whether SSR renders the element at all is only known once the IR is built
 * (a client-only conditional or loop around it), so this records a
 * candidate and `reportRefAttrsAbsentAtSsr` decides.
 */
function recordRefAttrsAbsentAtSsr(
  refExpr: ts.Expression,
  callback: RefCallback | undefined,
  attributes: ts.JsxAttributes,
  attrs: readonly IRAttribute[],
  ctx: TransformContext,
): void {
  if (!callback?.param || hasLeadingClientDirective(refExpr, ctx.sourceFile)) return
  const rendered = new Set(attrs.map(a => a.name.toLowerCase()))
  const writes = collectMountAttrWrites(callback.body, callback.param, ctx).filter(w => !rendered.has(w.name))
  if (writes.length === 0) return
  const element = attributes.parent
  const key = sourcePositionKey(getSourceLocation(element, ctx.sourceFile, ctx.filePath))
  ctx._refAttrAbsences ??= new Map()
  ctx._refAttrAbsences.set(key, { element: `<${element.tagName.getText(ctx.sourceFile)}> at ${key}`, writes })
}

/** `line:column` of a location's start — the `-->` notation `formatError` prints. */
function sourcePositionKey(loc: SourceLocation): string {
  return `${loc.start.line}:${loc.start.column}`
}

/**
 * Report the candidates `recordRefAttrsAbsentAtSsr` recorded on elements SSR
 * actually renders. An element inside a client-only conditional or loop (a
 * `/* @client *\/` child, a module-level client signal, an auto-deferred
 * reactive-brand condition — whatever set the IR's `clientOnly`) never
 * reaches the server HTML, so there is nothing for hydration to diverge
 * from. One error per write site: a handler shared by several elements is
 * reported once, naming every element that lacks the attribute.
 */
function reportRefAttrsAbsentAtSsr(root: IRNode, ctx: TransformContext): void {
  const pending = ctx._refAttrAbsences
  if (!pending) return
  const bySite = new Map<string, { write: RefAttrWrite; elements: string[] }>()
  walkIR<boolean>(root, false, {
    element: ({ node, scope: clientOnly, descend }) => {
      const key = sourcePositionKey(node.loc)
      const absence = clientOnly ? undefined : pending.get(key)
      if (absence) {
        // A source element transformed more than once (an inlined JSX
        // helper) is still one element.
        pending.delete(key)
        for (const write of absence.writes) {
          const site = `${write.node.getStart(ctx.sourceFile)}:${write.name}`
          const group = bySite.get(site) ?? { write, elements: [] }
          group.elements.push(absence.element)
          bySite.set(site, group)
        }
      }
      descend()
    },
    conditional: ({ node, scope, descend }) => descend(scope || !!node.clientOnly),
    loop: ({ node, scope, descend }) => descend(scope || !!node.clientOnly),
    async: ({ node, walk, descend }) => {
      walk(node.fallback)
      descend()
    },
    component: ({ descend, descendJsxChildren }) => {
      descend()
      descendJsxChildren()
    },
  })
  for (const { write, elements } of bySite.values()) {
    ctx.analyzer.errors.push(
      createError(ErrorCodes.REF_ATTR_ABSENT_AT_SSR, getSourceLocation(write.node, ctx.sourceFile, ctx.filePath), {
        message:
          `The ref callback writes '${write.name}' on mount, but the JSX of ${elements.join(' and ')} never renders it. ` +
          'A ref callback never runs at SSR, so the server HTML lacks the attribute and hydration adds it — ' +
          'the DOM visibly changes at the hydrate boundary.',
        suggestion: {
          message:
            `Render '${write.name}' in the element's JSX from props or signals (e.g. \`${write.name}={…}\`) so SSR ` +
            'and hydration agree — the ref may keep writing it afterwards. Or add /* @client */ before the ref ' +
            'expression to accept the attribute appearing only after hydration.',
          escape: [{ kind: 'rewrite' }, { kind: 'client-directive' }],
        },
      }),
    )
  }
}

/** A BF063 candidate awaiting `reportRefAttrsAbsentAtSsr`. */
interface RefAttrAbsence {
  /** `<tag> at line:column`, naming the element in the diagnostic. */
  element: string
  /** Mount-time writes of attributes this element's JSX never renders. */
  writes: RefAttrWrite[]
}

interface RefAttrWrite {
  /** Lower-cased HTML attribute name (`data-*` for a `dataset` write). */
  name: string
  node: ts.Node
}

/** Mount-time primitives: both run their callback synchronously on creation. */
const MOUNT_TIME_PRIMITIVES: ReadonlySet<string> = new Set(['createEffect', 'onMount'])

/**
 * The writes to `param` in a ref body that are certain to have happened, and
 * not been undone, when the ref's mount-time run ends — first write per
 * attribute, in order.
 *
 * The run is the ref body's top-level statements plus, inline at their call
 * position, the top-level statements of a `createEffect` / `onMount` callback
 * that is itself a top-level statement of the ref body (both run
 * synchronously on creation). Within it:
 *
 *   - A write is a top-level `param.setAttribute('<lit>', …)`,
 *     `param.dataset.<key> = …` or `param.dataset['<key>'] = …`; writes
 *     anywhere else (under an `if`, in a listener, a timer, any closure) may
 *     never run on mount and are ignored.
 *   - A top-level `param.removeAttribute('<lit>')` / `delete
 *     param.dataset.<key>` cancels the earlier write; a removal under an
 *     `if`, a loop, … makes it uncertain, so cancels it too.
 *   - A statement holding a `return` / `throw` of its function (an early-exit
 *     guard, a `try` / loop / `switch` that can return) may skip everything
 *     after it, so collection stops there — for the whole run, since a
 *     `throw` in a nested callback propagates out of the ref.
 *   - A body that redeclares `param` (a `const` / `var` / `function` /
 *     destructuring, or a nested callback parameter) writes some other
 *     node, so contributes nothing.
 */
function collectMountAttrWrites(body: ts.ConciseBody, param: string, ctx: TransformContext): RefAttrWrite[] {
  const live = new Map<string, RefAttrWrite>()
  const apply = (effect: RefAttrEffect): void => {
    if (effect.kind === 'remove') live.delete(effect.name)
    else if (!live.has(effect.name)) live.set(effect.name, effect)
  }
  // Removals anywhere in `node` outside nested closures; true when it can
  // end the run early.
  const scan = (node: ts.Node): boolean => {
    let exits = false
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionLike(n) || ts.isClassLike(n)) return
      if (ts.isReturnStatement(n) || ts.isThrowStatement(n)) exits = true
      const effect = matchRefAttrEffect(n, param)
      if (effect?.kind === 'remove') live.delete(effect.name)
      ts.forEachChild(n, visit)
    }
    visit(node)
    return exits
  }
  // False when the run may have ended before this body's end.
  const run = (fnBody: ts.ConciseBody, allowNested: boolean): boolean => {
    if (findScopeDeclaration(param, fnBody)) return true
    const units: readonly ts.Node[] = ts.isBlock(fnBody) ? fnBody.statements : [fnBody]
    for (const unit of units) {
      const expr = ts.isExpressionStatement(unit) ? unit.expression : ts.isExpression(unit) ? unit : undefined
      const effect = expr && matchRefAttrEffect(expr, param)
      if (effect) {
        apply(effect)
        continue
      }
      const nested = expr && allowNested ? mountCallbackBody(expr, param, ctx) : undefined
      if (nested ? !run(nested, false) : scan(unit)) return false
    }
    return true
  }
  run(body, true)
  return [...live.values()]
}

/**
 * `createEffect(() => {…})` / `onMount(function () {…})` → the callback body,
 * unless its parameters rebind `param`. The callee must be a value import of
 * the primitive from `@barefootjs/client` (an alias included), so a local
 * function that happens to be named `onMount` is not one.
 */
function mountCallbackBody(expr: ts.Expression, param: string, ctx: TransformContext): ts.ConciseBody | undefined {
  const call = unwrapTransparentTsWrappers(expr)
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return undefined
  const primitive = clientValueImports(ctx).get(call.expression.text)
  if (!primitive || !MOUNT_TIME_PRIMITIVES.has(primitive)) return undefined
  const fn = call.arguments[0] && unwrapTransparentTsWrappers(call.arguments[0])
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return undefined
  if (fn.parameters.some(p => bindingDeclares(p.name, param))) return undefined
  return fn.body
}

interface RefAttrEffect extends RefAttrWrite {
  kind: 'set' | 'remove'
}

/**
 * `param.setAttribute('<lit>', …)` / `param.dataset.<key> = …` (a set) or
 * `param.removeAttribute('<lit>')` / `delete param.dataset.<key>` (a remove).
 */
function matchRefAttrEffect(node: ts.Node, param: string): RefAttrEffect | undefined {
  if (!ts.isExpression(node)) return undefined
  const expr = unwrapTransparentTsWrappers(node)
  if (ts.isCallExpression(expr)) {
    const callee = expr.expression
    if (!ts.isPropertyAccessExpression(callee)) return undefined
    const kind = callee.name.text === 'setAttribute' ? 'set' : callee.name.text === 'removeAttribute' ? 'remove' : undefined
    const [nameArg] = expr.arguments
    if (kind && nameArg && ts.isStringLiteralLike(nameArg) && isParamReference(callee.expression, param)) {
      return { kind, name: nameArg.text.toLowerCase(), node: expr }
    }
    return undefined
  }
  const target =
    ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.EqualsToken ? { kind: 'set' as const, lhs: expr.left }
    : ts.isDeleteExpression(expr) ? { kind: 'remove' as const, lhs: expr.expression }
    : undefined
  const name = target && datasetAttrName(target.lhs, param)
  return name ? { kind: target.kind, name, node: expr } : undefined
}

/** `param.dataset.<key>` / `param.dataset['<key>']` → the `data-*` attribute it maps to. */
function datasetAttrName(target: ts.Expression, param: string): string | undefined {
  const access = unwrapTransparentTsWrappers(target)
  const key = ts.isPropertyAccessExpression(access)
    ? access.name.text
    : ts.isElementAccessExpression(access) && ts.isStringLiteralLike(access.argumentExpression)
      ? access.argumentExpression.text
      : undefined
  if (key === undefined) return undefined
  const dataset = unwrapTransparentTsWrappers((access as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression)
  if (!ts.isPropertyAccessExpression(dataset) || dataset.name.text !== 'dataset') return undefined
  return isParamReference(dataset.expression, param) ? datasetKeyToAttrName(key) : undefined
}

function isParamReference(expr: ts.Expression, param: string): boolean {
  const inner = unwrapTransparentTsWrappers(expr)
  return ts.isIdentifier(inner) && inner.text === param
}

/** `nmOpenDelay` → `data-nm-open-delay` (the DOMStringMap camelCase → attribute mapping). */
function datasetKeyToAttrName(key: string): string {
  let out = 'data-'
  for (const ch of key) {
    out += ch >= 'A' && ch <= 'Z' ? `-${ch.toLowerCase()}` : ch
  }
  return out
}

// =============================================================================
// Ref callback resolution
// =============================================================================

interface LocalCallback {
  param: string | undefined
  body: ts.ConciseBody
}

interface RefCallback extends LocalCallback {
  /** Bound by name (`ref={handleMount}`) rather than written inline. */
  named: boolean
}

/**
 * Resolve a `ref={…}` expression to its callback's first param + body, when
 * statically visible: an inline arrow / function expression, or an
 * identifier naming a local function (`findNamedCallback`). Resolved once per
 * element and shared by the SSR-portal recognition and BF063.
 */
function resolveRefCallback(refExpr: ts.Expression): RefCallback | undefined {
  const expr = unwrapTransparentTsWrappers(refExpr)
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
    return { param: firstSimpleParamName(expr), body: expr.body, named: false }
  }
  if (!ts.isIdentifier(expr)) return undefined
  const callback = findNamedCallback(expr)
  return callback && { ...callback, named: true }
}

type FunctionLike = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration

function isFunctionLike(node: ts.Node): node is FunctionLike {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)
}

/**
 * Walk `.parent` links up from `node` to the nearest enclosing function
 * (arrow, function expression, or `function` declaration).
 */
function findEnclosingFunctionLike(node: ts.Node): FunctionLike | undefined {
  let current: ts.Node | undefined = node.parent
  while (current) {
    if (isFunctionLike(current)) return current
    current = current.parent
  }
  return undefined
}

/**
 * Resolve `ident` to a NAMED local function (`const name = (…) => {…}`,
 * `const name = function (…) {…}`, or `function name(…) {…}`), searching the
 * enclosing function scopes innermost-first up to the outermost — the
 * component — so a `ref` inside a `.map()` row arrow still finds a handler
 * declared in the component body. The first scope binding the name decides:
 * a parameter, or a declaration that is not a function, makes it opaque.
 * Never searches a nested function's own body: two sibling components in the
 * same file can each declare their own, unrelated `handleMount`, and reaching
 * into the wrong one's closure would misattribute its behavior to this `ref`.
 */
function findNamedCallback(ident: ts.Identifier): LocalCallback | undefined {
  for (let fn = findEnclosingFunctionLike(ident); fn; fn = findEnclosingFunctionLike(fn)) {
    if (fn.parameters.some(p => bindingDeclares(p.name, ident.text))) return undefined
    const decl = fn.body && findScopeDeclaration(ident.text, fn.body)
    if (!decl) continue
    return localCallbackOf(decl)
  }
  return undefined
}

/** The callback a scope declaration binds, when it binds a function at all. */
function localCallbackOf(
  decl: ts.VariableDeclaration | ts.FunctionDeclaration | ts.ClassDeclaration,
): LocalCallback | undefined {
  if (ts.isFunctionDeclaration(decl)) return decl.body && { param: firstSimpleParamName(decl), body: decl.body }
  const init = ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.initializer
    ? unwrapTransparentTsWrappers(decl.initializer)
    : undefined
  return init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
    ? { param: firstSimpleParamName(init), body: init.body }
    : undefined
}

/**
 * The first declaration of `name` in `scopeBody` — a `const` / `let` / `var`
 * (destructuring included), a `function` with a body (not an overload
 * signature) or a `class` — at any block depth, but never inside a nested
 * function or class, which scope their own names. Block depth is not
 * distinguished (a `const` inside an `if` block counts too): both callers
 * want a conservative "is this name rebound here" answer.
 */
function findScopeDeclaration(
  name: string,
  scopeBody: ts.Node,
): ts.VariableDeclaration | ts.FunctionDeclaration | ts.ClassDeclaration | undefined {
  let found: ts.VariableDeclaration | ts.FunctionDeclaration | ts.ClassDeclaration | undefined
  const visit = (node: ts.Node): void => {
    if (found) return
    if (ts.isVariableDeclaration(node) && bindingDeclares(node.name, name)) {
      found = node
      return
    }
    if (((ts.isFunctionDeclaration(node) && node.body) || ts.isClassDeclaration(node)) && node.name?.text === name) {
      found = node
      return
    }
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    ts.forEachChild(node, visit)
  }
  visit(scopeBody)
  return found
}

function bindingDeclares(binding: ts.BindingName, name: string): boolean {
  const names = new Set<string>()
  collectBindingNames(binding, names)
  return names.has(name)
}

// =============================================================================
// SSR portal ref-callback recognition (#3059)
// =============================================================================

/**
 * Structural (AST-only, no text/regex matching) recognition of the
 * `ref`-callback portal pattern the Dialog/DropdownMenu/Popover/Portal
 * primitives use: a `ref` bound to a LOCAL, NAMED function (arrow-const,
 * function-expression-const, or `function` declaration) whose body — at
 * any statement depth, e.g. inside an `if` guard — directly calls
 * `createPortal(<the callback's own first param>, document.body, { ownerScope: … })`.
 *
 * Recognizing only the DIRECT call (never through a second helper
 * function) is a deliberate, checked choice, not a shortcut: every
 * shipped `ref`-callback portal user (dialog, dropdown-menu, popover,
 * portal, combobox, select) calls `createPortal` directly inside the
 * `ref` callback itself (`SelectContent`/`ComboboxContent`'s deferral
 * through `queueMicrotask` is still the SAME callback's own call, not a
 * second helper — see `containsSsrPortalPlacementCall`'s docstring) —
 * there is no indirection through a shared `moveToBody`-style helper
 * anywhere in `ui/components/ui/*` today. Recognizing through a helper
 * (the "worth the scope-walk?" open question from #3059) is therefore
 * left for when a real caller needs it.
 *
 * The callback may be declared in any enclosing function scope
 * (`findNamedCallback`, shared with BF063): a `ref` in a `.map()` row
 * naming a handler declared in the component body is recognized too. The
 * resolution never crosses into a sibling function's body and stops at a
 * shadowing parameter or non-function binding, so the callback found is
 * the one that runs.
 *
 * A match makes `element.ssrPortalOwnerScope` true, which every adapter
 * (#3119) uses to place the element's SSR markup at its own portal
 * outlet instead of inline. Inside a keyed top-level `.map()` row the
 * element also carries the row key (`applyRowPortalKeyAttrs`, #3318), so
 * hydration pairs it with its row; a nested or unkeyed row refuses (BF064).
 */
function isSsrPortalRefCallback(callback: RefCallback | undefined): boolean {
  return (
    !!callback?.named &&
    !!callback.param &&
    containsSsrPortalPlacementCall(callback.body, callback.param)
  )
}

function firstSimpleParamName(
  fn: ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration,
): string | undefined {
  const first = fn.parameters[0]
  return first && ts.isIdentifier(first.name) ? first.name.text : undefined
}

/**
 * Walk every descendant of `body` for a `createPortal(<paramName>,
 * document.body, { ownerScope: … })` call — the exact triple the
 * shipped components pass. Requires the `ownerScope` option: without it
 * the client-side `createPortal` never stamps `bf-po`, so SSR placing
 * the element at the outlet and adding `bf-po` would itself create a new
 * SSR/hydration mismatch instead of closing the existing one.
 *
 * Deliberately does NOT stop at a nested function/arrow boundary the way
 * `findScopeDeclaration` does: `SelectContent`
 * (`ui/components/ui/select/index.tsx`) defers its call through
 * `queueMicrotask(() => createPortal(el, document.body, { ownerScope
 * }))` — still the SAME `ref` callback's own call, just scheduled async,
 * not routed through a separately-declared helper — and must match here
 * the same as a direct call. The `if (…) createPortal(…)` guard that
 * decides WHETHER to call still runs synchronously inside `handleMount`
 * itself; only the call is deferred. So once SSR places the element at
 * the outlet with `bf-po`, hydration's `isSSRPortal(el)` check is true
 * before the microtask would even be scheduled, keeping the guard a
 * no-op exactly like the direct-call components. The "DIRECT call only"
 * guarantee `isSsrPortalRefCallback`'s docstring describes is about NOT
 * crossing into a separately-declared helper function's own body — which
 * this walk never does, because it does not resolve call targets: a
 * `moveToBody(el)` call inside the callback is just a call node, and the
 * helper's declaration is never visited — not about this same-callback
 * scheduling deferral.
 */
function containsSsrPortalPlacementCall(body: ts.Node, paramName: string): boolean {
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    if (ts.isCallExpression(node) && isSsrPortalPlacementCall(node, paramName)) {
      found = true
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(body)
  return found
}

function isSsrPortalPlacementCall(call: ts.CallExpression, paramName: string): boolean {
  if (!ts.isIdentifier(call.expression) || call.expression.text !== 'createPortal') return false
  const [target, container, options] = call.arguments
  if (!target || !ts.isIdentifier(target) || target.text !== paramName) return false
  if (!container || !isDocumentBodyAccess(container)) return false
  if (!options || !ts.isObjectLiteralExpression(options)) return false
  return options.properties.some(p => {
    if (ts.isShorthandPropertyAssignment(p)) return p.name.text === 'ownerScope'
    if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) return p.name.text === 'ownerScope'
    return false
  })
}

function isDocumentBodyAccess(expr: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'document' &&
    expr.name.text === 'body'
  )
}

function getAttributeValue(attr: ts.JsxAttribute, ctx: TransformContext): AttrValue {
  // Boolean attribute: <button disabled />
  if (!attr.initializer) {
    return AttrValueOf.booleanAttr()
  }

  // String literal: <div id="main" />. JSX decodes character references
  // in quoted attribute values just like in text children, so the IR
  // carries the decoded string (`title="Fish &amp; Chips"` IS the value
  // `Fish & Chips`); adapters re-escape on emit.
  if (ts.isStringLiteral(attr.initializer)) {
    return AttrValueOf.literal(decodeEntities(attr.initializer.text))
  }

  // Expression: <div class={className} />
  // JSX expressions are always dynamic - they should be rendered as {expr} not "expr"
  // The distinction between "dynamic" (JSX expression) and "reactive" (needs client updates)
  // is handled separately in client JS generation
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    let expr = attr.initializer.expression

    // #1414: a bare-identifier attribute value that resolves to a
    // local declared inside the surrounding early-return `if`-block
    // would leak into the emitted template lambda at outer scope
    // (`style={local}` → `${styleToCss(local)}` → ReferenceError at
    // hydrate). Substitute the identifier with the initializer's AST
    // so downstream attribute processing (template-literal /
    // ternary / generic-expression paths below) sees the resolved
    // form. JSX-bearing initializers are skipped — attribute values
    // can't host JSX, so the substitution would produce invalid
    // output; the JSX-child-position fix (#1410) covers those.
    if (ts.isIdentifier(expr)) {
      const branchInit = ctx._branchScopeVars?.get(expr.text)
      if (branchInit && !initializerShapeContainsJsx(branchInit)) {
        expr = branchInit
      }
    }

    // #2092: `className={cn\`base ${tone()}\`}` — a tagged template whose
    // tag resolves to a recognized interleave function desugars to the
    // equivalent untagged template literal, so every check below (static
    // style object, template-literal parts, ternary, generic expression)
    // sees it exactly as if the user had written the untagged form.
    expr = tryDesugarInterleaveTaggedTemplate(expr, ctx)

    // BF062: AwaitExpression in attribute position
    if (ts.isAwaitExpression(expr)) {
      ctx.analyzer.errors.push(
        createError(
          ErrorCodes.STAGE_AWAIT_IN_TEMPLATE,
          getSourceLocation(expr, ctx.sourceFile, ctx.filePath),
        ),
      )
      return AttrValueOf.expression('undefined')
    }

    // Check for bare signal/memo identifier (BF044). `getAttributeValue`
    // serves BOTH a DOM element's attributes and a component's props
    // (two call sites above, in `processElementAttributes` and
    // `processComponentProps`), and only the element-attribute case is
    // a RENDERED position — a component prop is an opaque value handed
    // to the component, and this codebase's Context-Provider idiom
    // depends on that value being an uncalled accessor, whether passed
    // directly (`x={open}`, #2760) or nested in an object literal
    // (`value={{ open }}`, ui/components/ui/select/index.tsx) — calling
    // it eagerly there would freeze the value at provider-render time
    // and break every consumer's reactivity. So the entire check (top
    // level included) is gated on element-vs-component, derived from
    // the tag this attribute lives on.
    checkBareSignalOrMemoIdentifier(expr, ctx, { renderedPosition: isRenderedElementAttribute(attr, ctx) })

    // Static style object: style={{ key: 'value', ... }} → CSS string at compile time
    if (attr.name.getText(ctx.sourceFile) === 'style' && ts.isObjectLiteralExpression(expr)) {
      const cssString = tryStaticStyleObjectToCss(expr)
      if (cssString !== null) {
        return AttrValueOf.literal(cssString)
      }
    }

    // Template literal: `...${expr}...`. Returned as structured IR
    // when at least one part is structurally meaningful (ternary, or
    // a const reference that resolves to a string literal / Record
    // lookup). Plain `${ident}` interpolations against unknown
    // identifiers still fall through to the bare-expression path.
    if (ts.isTemplateExpression(expr)) {
      const parts = markupAttributeTemplate(expr, ctx)
      if (parts) {
        return AttrValueOf.template(parts)
      }
    }

    // Bare `attr={record[key]}` (#2300): an element access whose base is a
    // local const object-literal `Record` indexed by a prop, written directly
    // as ANY string-attribute value rather than inside a template literal
    // (`class={record[key]}` is the motivating class-composition case, but this
    // is attribute-agnostic — it fires for any qualifying attribute). Lift it
    // into the SAME `lookup` part the `${record[key]}` template-literal form
    // produces (`tryResolveTemplateSpanFromConst` handles both), so every
    // adapter renders it through the shared, already-working lookup path
    // instead of a raw index-access that the typed / strict backends (Go,
    // minijinja, ERB, Jinja) mishandle for a function-local const — it is not
    // a prop field, so those emit an unpopulated `.Record`/nil lookup and the
    // value renders empty (or errors). `tryResolveTemplateSpanFromConst`
    // returns null for anything but the `IDENT[KEY]` → all-string-`Record`
    // shape, so any other element access falls through to the bare-expression
    // path unchanged.
    // Only a DYNAMIC key qualifies (a prop reference, the #2300 shape). A
    // static string / numeric literal key (`paths['icon']`) stays on the
    // bare-expression path — the adapters already resolve a constant-key index,
    // and it must remain a plain `expression` attr (jsx-to-ir regression pin),
    // not a single-case `lookup`.
    if (
      ts.isElementAccessExpression(expr) &&
      !ts.isStringLiteralLike(expr.argumentExpression) &&
      !ts.isNumericLiteral(expr.argumentExpression)
    ) {
      const parts = tryResolveTemplateSpanFromConst(expr, ctx)
      if (parts) {
        return AttrValueOf.template(parts)
      }
    }

    // `className={classes}` where `classes` is a local const bound to
    // a template literal — resolve the template literal here and let
    // adapters render the structured form. This is the cva-style
    // pattern (`const classes = `${baseClasses} ${variantClasses[v]}…``).
    if (ts.isIdentifier(expr)) {
      const resolved = tryResolveIdentifierAsTemplateLiteral(expr, ctx)
      if (resolved) {
        return AttrValueOf.template(resolved)
      }
    }

    // Simple ternary: cond ? 'a' : 'b'
    if (ts.isConditionalExpression(expr)) {
      const ternary = parseTernary(expr, ctx)
      if (ternary) {
        return AttrValueOf.template([ternary])
      }
    }

    const presence = presenceOrUndefinedAttribute(expr, attr, ctx)
    if (presence) return presence

    return markupScalarAttribute(expr, attr, ctx)
  }

  return AttrValueOf.booleanAttr()
}

/**
 * `expr || undefined` on an intrinsic element's attribute is the boolean
 * presence idiom: the operand is stored with `presenceOrUndefined` set. A
 * component prop is a value handed to the child, so it keeps the whole
 * expression: no prop consumer reads the flag, and peeling there passes the
 * child `false` where the author wrote `undefined`.
 */
function presenceOrUndefinedAttribute(
  expr: ts.Expression,
  attr: ts.JsxAttribute,
  ctx: TransformContext,
): AttrValue | undefined {
  if (!isRenderedElementAttribute(attr, ctx)) return undefined
  if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return undefined
  if (!ts.isIdentifier(expr.right) || expr.right.text !== 'undefined') return undefined
  const baseExpr = ctx.getJS(expr.left)
  return AttrValueOf.expression(baseExpr, {
    presenceOrUndefined: true,
    typed: typedSourceBeside(expr.left, baseExpr, ctx),
  })
}

function markupScalarAttribute(expr: ts.Expression, attr: ts.JsxAttribute, ctx: TransformContext): AttrValue {
  const lowered = isRenderedElementAttribute(attr, ctx) && !ts.isTemplateExpression(expr)
    ? lowerMarkupExpression(expr, ctx, 'string')
    : undefined
  if (lowered) return AttrValueOf.expression(lowered.expr, { templateExpr: lowered.templateExpr })
  const exprText = ctx.getJS(expr)
  return AttrValueOf.expression(exprText, { typed: typedSourceBeside(expr, exprText, ctx) })
}

/**
 * The author's text for `node` with its TypeScript syntax intact, paired with
 * the `js` that `ctx.getJS(node)` produced — so a TSX-emitting adapter can
 * write it in place of `js`, and an assertion the source needed to type-check
 * (`value={store as never}`) is still there when the emitted template is
 * type-checked (#2573).
 *
 * `undefined` (the adapter keeps `js`) unless `js` is exactly `node`'s type
 * strip: a synthetic re-parse (not a live position in this source file), or a
 * `ctx.getJS` that substitutes on top of the strip (branch-scope locals,
 * inlined helper parameters), has no author text that matches it. Also
 * `undefined` when the strip removed nothing.
 */
function typedSourceBeside(
  node: ts.Node,
  js: string,
  ctx: TransformContext,
): TypedExprSource | undefined {
  let own: ts.SourceFile | undefined
  try {
    own = node.getSourceFile()
  } catch {
    own = undefined
  }
  if (own !== ctx.sourceFile) return undefined
  if (reconstructWithoutTypes(node, ctx.sourceFile, ctx.analyzer.typeExcludeRanges) !== js) return undefined
  const tsx = node.getText(ctx.sourceFile)
  return tsx === js ? undefined : { tsx: tsxSourceText(tsx), forExpr: js }
}

/**
 * Convert a static style object literal to a CSS string at compile time.
 * Returns null if any property value is non-static (dynamic expression, template literal, etc.).
 *
 * @example
 * // { background: 'red', fontSize: '16px' } → "background:red;font-size:16px"
 */
function tryStaticStyleObjectToCss(expr: ts.ObjectLiteralExpression): string | null {
  const parts: string[] = []
  for (const prop of expr.properties) {
    if (!ts.isPropertyAssignment(prop)) return null
    if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name)) return null
    if (!ts.isStringLiteral(prop.initializer)) return null
    const key = cssKebabCase(prop.name.text)
    parts.push(`${key}:${prop.initializer.text}`)
  }
  return parts.join(';')
}

function markupAttributeTemplate(expr: ts.TemplateExpression, ctx: TransformContext): IRTemplatePart[] | undefined {
  const lowered = lowerMarkupTemplateParts(expr, ctx)
  if (lowered) return lowered
  const parts = parseTemplateLiteral(expr, ctx)
  return parts.some(part => part.type === 'ternary' || part.type === 'lookup') ? parts : undefined
}

/** Parse string attributes such as `prefix${cond ? 'a' : 'b'}suffix` into structured parts. */
function parseTemplateLiteral(
  expr: ts.TemplateExpression,
  ctx: TransformContext
): IRTemplatePart[] {
  const parts: IRTemplatePart[] = []

  // Add the head (text before first ${})
  if (expr.head.text) {
    parts.push({ type: 'string', value: expr.head.text })
  }

  for (const span of expr.templateSpans) {
    if (ts.isConditionalExpression(span.expression)) {
      // Ternary expression inside ${}
      const ternary = parseTernary(span.expression, ctx)
      if (ternary) {
        parts.push(ternary)
      } else {
        // Preserve the expression as a distinct part.
        const val = ctx.getJS(span.expression)
        const tVal = rewriteBarePropRefs(val, span.expression, ctx)
        parts.push({ type: 'expression', expr: val, templateExpr: tVal, parsed: parseValueExpr(val) })
      }
    } else {
      // Try to resolve `${IDENT}` against local consts (string literal
      // substitution) or `${IDENT[KEY]}` (Record<T, string> lookup) so
      // adapters that don't run JS at SSR have enough structure to
      // emit the right output.
      const resolved = tryResolveTemplateSpanFromConst(span.expression, ctx)
      if (resolved) {
        parts.push(...resolved)
      } else {
        // Preserve unresolved expressions for the target renderer.
        const val = ctx.getJS(span.expression)
        const tVal = rewriteBarePropRefs(val, span.expression, ctx)
        parts.push({ type: 'expression', expr: val, templateExpr: tVal, parsed: parseValueExpr(val) })
      }
    }

    // Add the literal part after this span (text after ${} until next ${} or end)
    if (span.literal.text) {
      parts.push({ type: 'string', value: span.literal.text })
    }
  }

  return parts
}

/**
 * Attempt to convert a single template-literal span expression into
 * one or more structured IR parts by resolving local-const references.
 *
 * - `${IDENT}` where IDENT resolves to a string-literal const returns
 *   a `string` part with the substituted value.
 * - `${IDENT[KEY]}` where IDENT resolves to a `Record<T, string>` literal
 *   returns a `lookup` part carrying the resolved cases plus the
 *   key expression.
 *
 * Returns null when the expression doesn't match either pattern (the
 * caller falls back to the bare `${expr}` string part).
 */
function tryResolveTemplateSpanFromConst(
  expr: ts.Expression,
  ctx: TransformContext,
): IRTemplatePart[] | null {
  // ${IDENT}
  if (ts.isIdentifier(expr)) {
    // #2222-family: inside a loop callback the name may be the loop's
    // item/index/preamble binding shadowing a same-named const —
    // resolving the const would bake the outer value into every row.
    // Fall back to the bare-expression path, which sees the loop
    // binding. SHADOW-GUARD query — `isBound` (all sources), not
    // `valueBoundNames()` — see `BindingScope.valueBoundNames`'s doc
    // comment for the two-consumer-classes split (#2482 Stage 1a
    // Commit 2).
    if (ctx.scope.isBound(expr.text)) return null
    const constInfo = findLocalConst(expr.text, ctx.analyzer)
    if (!constInfo) return null
    // #2910: see `tryResolveIdentifierAsTemplateLiteral`'s matching guard —
    // a binding mutated after its declaration has no compile-time value.
    if (constInfo.mutatedAfterDeclaration) return null
    const ast = parseConstInitializer(constInfo)
    if (!ast) return null
    if (ts.isStringLiteral(ast) || ts.isNoSubstitutionTemplateLiteral(ast)) {
      return [{ type: 'string', value: ast.text }]
    }
    return null
  }

  // ${IDENT[KEY]}
  if (ts.isElementAccessExpression(expr)) {
    if (!ts.isIdentifier(expr.expression)) return null
    // Same loop-shadowing guard as the ${IDENT} arm: `tone[k]` inside
    // `items.map((tone) => …)` must read the row's `tone`, not a
    // same-named module/component record const.
    if (ctx.scope.isBound(expr.expression.text)) return null
    const constInfo = findLocalConst(expr.expression.text, ctx.analyzer)
    if (!constInfo) return null
    // #2910: see `tryResolveIdentifierAsTemplateLiteral`'s matching guard.
    if (constInfo.mutatedAfterDeclaration) return null
    const ast = parseConstInitializer(constInfo)
    if (!ast || !ts.isObjectLiteralExpression(ast)) return null
    const cases: Record<string, string> = {}
    for (const prop of ast.properties) {
      // Spreads, methods, getters, computed keys, etc. — these aren't
      // statically lowerable, and partial cases would silently drop
      // branches at SSR. Bail entirely so the caller falls back to the
      // bare-expression path (where the JS runtime can still evaluate).
      if (!ts.isPropertyAssignment(prop)) return null
      const keyName = prop.name && (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name))
        ? prop.name.text
        : null
      if (!keyName) return null
      const value = prop.initializer
      // We only support pure string literal cases. Function calls,
      // expressions, nested objects, etc. would need richer codegen
      // than `{{if eq .Key "..."}}<value>{{end}}` — bail on the whole
      // record rather than producing a half-resolved IR.
      if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
        cases[keyName] = value.text
      } else {
        return null
      }
    }
    const key = typeFreeText(expr.argumentExpression, ctx)
    // For client-side template rewriting, rewrite bare prop refs
    // (e.g. `size` → `_p.size ?? 'sm'`) using the original AST node
    // identity. `rewriteBarePropRefs` operates on the text plus the
    // node — when the node is from a synthetic source the rewrite
    // skips identifier lookups it can't tie back to props, which is
    // safe (worst case, no rewrite happens and the original text is
    // used).
    const templateKey = rewriteBarePropRefs(key, expr.argumentExpression, ctx)
    return [lookupPart(cases, key, templateKey, expr.argumentExpression)]
  }

  return null
}

/**
 * Resolve a const name with shadowing-aware lookup. Function-scope
 * declarations take precedence over module-level declarations of the
 * same name (matching JS scoping); among multiple function-scope
 * consts with the same name we pick the last analyzer entry, which
 * corresponds to the latest binding in source order. A module const a
 * prop, a signal or a memo of the same name hides is not returned.
 *
 * Returns undefined when no const matches.
 */
function findLocalConst(name: string, analyzer: AnalyzerContext) {
  const matches = analyzer.localConstants.filter(c => c.name === name)
  if (matches.length === 0) return undefined
  // Prefer the innermost (non-module) binding; fall back to whatever's
  // there if every match is at module scope.
  const fnScoped = matches.filter(c => !c.isModule)
  if (fnScoped.length > 0) return fnScoped[fnScoped.length - 1]
  // Every match is a module const. A prop, a signal or a memo of the name
  // hides it too, so the read is that binding and no const at all (#3739).
  // A FUNCTION of the name is left to the callers that pair this lookup with
  // `findLocalFunction`: they refuse a const and a function of one name as
  // ambiguous (#2090, #2206), and that refusal is theirs to keep.
  const hiddenByComponent = componentScopeNames(analyzer).has(name) && !analyzer.localFunctions.some(f => f.name === name)
  return hiddenByComponent ? undefined : matches[matches.length - 1]
}

/**
 * Resolve a `function` declaration name with the same shadowing-aware
 * lookup as {@link findLocalConst} — a component-scope declaration wins
 * over a module-scope one of the same name, and among several
 * component-scope declarations the last in source order wins.
 *
 * Returns undefined when no local function matches.
 */
function findLocalFunction(name: string, analyzer: AnalyzerContext) {
  const matches = analyzer.localFunctions.filter(f => f.name === name)
  if (matches.length === 0) return undefined
  const fnScoped = matches.filter(f => !f.isModule)
  const pool = fnScoped.length > 0 ? fnScoped : matches
  return pool[pool.length - 1]
}

/**
 * Detect a PascalCase JSX tag that is really a *dynamic tag* local
 * (`const Tag = children.tag`) rather than a component reference.
 *
 * Such a "component" has no registrable template — the tag is chosen at
 * runtime. The Go template adapter consumes the resulting `dynamicTag`
 * flag to lower the node to a children passthrough so its dead branch
 * registers cleanly (Hono/CSR/Mojo ignore the flag).
 *
 * A name qualifies only when (a) a `const <name> = <expr>.tag` binding
 * exists somewhere in the source — at any nesting depth, since the
 * canonical pattern lives inside an `if (isValidElement(children)) {…}`
 * block and never reaches the analyzer's `localConstants` (which only
 * collects component-body-level bindings) — AND (b) the name is NOT a
 * JSX-producing local (those are tracked in the analyzer's jsx* /
 * inlineable sets). The `.tag` initializer check already excludes real
 * imported components (their binding is an import, not a `.tag` const)
 * and local component factories like `const Foo = () => <div/>` (an
 * arrow initializer, not a `.tag` access); the jsx* guards are a
 * belt-and-suspenders second line. Each set is guarded defensively in
 * case it is absent on a given analyzer context.
 */
function isDynamicTagLocal(name: string, ctx: TransformContext): boolean {
  if (!hasDynamicTagBinding(name, ctx.sourceFile)) return false
  const a = ctx.analyzer
  if (a.jsxConstants?.has(name)) return false
  if (a.jsxFunctions?.has(name)) return false
  if (a.jsxMultiReturnFunctions?.has(name)) return false
  if (a.inlineableJsxConsts?.has(name)) return false
  return true
}

/**
 * True when the source contains a `const <name> = <expr>.tag` (the
 * dynamic-tag pattern), at any nesting depth. The initializer may be
 * wrapped in an `as`/`satisfies`/parenthesized cast (`children.tag as any`).
 */
function hasDynamicTagBinding(name: string, sourceFile: ts.SourceFile): boolean {
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer
    ) {
      let init: ts.Expression = node.initializer
      while (
        ts.isAsExpression(init) ||
        ts.isSatisfiesExpression(init) ||
        ts.isParenthesizedExpression(init) ||
        ts.isNonNullExpression(init)
      ) {
        init = init.expression
      }
      if (ts.isPropertyAccessExpression(init) && init.name.text === 'tag') {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

/**
 * Resolve a `className={ident}` reference where `ident` is a local
 * const bound to a template literal — typically the cva-style pattern
 * `const classes = `${baseClasses} ${variantClasses[v]} ...``.
 *
 * Each `${...}` span resolves through `tryResolveTemplateSpanFromConst`,
 * so the returned IRTemplateLiteral has structured `string` and
 * `lookup` parts that adapters can render without re-parsing JS.
 *
 * Returns null when the const isn't a template literal or any span
 * fails to resolve cleanly.
 */
function tryResolveIdentifierAsTemplateLiteral(
  ident: ts.Identifier,
  ctx: TransformContext,
): IRTemplatePart[] | null {
  // #2222/#2235: at this transform position the identifier may be an
  // enclosing loop callback's own (shadowing) parameter — folding the
  // outer const's literal into the IR here bakes the same hard-coded
  // value into EVERY adapter's output (e.g. `key={label}` inside
  // `.map((label) => ...)` becoming a constant duplicate key).
  // `ctx.scope` is the live loop-binding stack (destructured binding
  // names and index included — plus, during the return-expression
  // transform window, the preamble's declared names once
  // `transformMapCall` re-enters the row scope with them, #2482 Stage 1a
  // Commit 2), so the guard is scope-accurate. This is a SHADOW-GUARD
  // query — reads `isBound` (all sources), not `valueBoundNames()`.
  if (ctx.scope.isBound(ident.text)) return null
  const constInfo = findLocalConst(ident.text, ctx.analyzer)
  if (!constInfo) return null
  // #2910: a binding mutated after its declaration has no compile-time
  // value — baking its DECLARATION-TIME literal into the IR here would
  // freeze the attribute at a pre-mutation snapshot, permanently invisible
  // to `ir-to-client-js`'s own `mutatedAfterDeclaration` guard (which only
  // sees this attribute AFTER it has already been resolved to a literal
  // `template` AttrValue, too late to intervene). Falling through to
  // `null` here keeps the attribute a plain `expression`, so the runtime
  // reference stays live.
  if (constInfo.mutatedAfterDeclaration) return null
  const ast = parseConstInitializer(constInfo)
  if (!ast) return null

  if (ts.isNoSubstitutionTemplateLiteral(ast) || ts.isStringLiteral(ast)) {
    return [{ type: 'string', value: ast.text }]
  }

  // `const cls = variantClasses[variant]` (#2477): the initializer IS the
  // #2300 element-access shape, just not wrapped in a template literal.
  // Route it through the same span resolver so the one-hop const
  // (`className={cls}`) lowers to the identical `lookup` part as the
  // inline form (`className={variantClasses[variant]}`, the #2300 arm in
  // `getAttributeValue`) and the template-literal hop
  // (`const cls = \`${variantClasses[variant]}\``, the arm below) — both
  // of which every adapter already renders. Without this arm the attr
  // fell through to a bare-expression `cls`, which JSX-runtime SSR
  // (Hono) evaluates fine but every template backend emits as a
  // reference to a variable the template never defines, rendering
  // `class=""` with zero diagnostics. Same dynamic-key guard as the
  // inline arm: a static-key index (`paths['icon']`) stays on the
  // bare-expression path (jsx-to-ir regression pin — adapters resolve a
  // constant-key index already, and it must remain a plain `expression`
  // attr, not a single-case `lookup`).
  if (
    ts.isElementAccessExpression(ast) &&
    !ts.isStringLiteralLike(ast.argumentExpression) &&
    !ts.isNumericLiteral(ast.argumentExpression)
  ) {
    return tryResolveTemplateSpanFromConst(ast, ctx)
  }

  if (!ts.isTemplateExpression(ast)) return null

  // We require at least one structurally-meaningful span (a string
  // substitution or a Record lookup) to bother emitting structured
  // IR — otherwise the existing identifier-text path is more
  // efficient. Spans that don't resolve fall through to a bare
  // expression part (matching `parseTemplateLiteral`'s default).
  let resolvedAny = false
  const parts: IRTemplatePart[] = []
  if (ast.head.text) parts.push({ type: 'string', value: ast.head.text })

  for (const span of ast.templateSpans) {
    const resolved = tryResolveTemplateSpanFromConst(span.expression, ctx)
    if (resolved) {
      resolvedAny = true
      parts.push(...resolved)
    } else {
      // Unresolved spans retain their parsed expression for adapter emission.
      const text = astText(span.expression)
      const templateText = rewriteBarePropRefs(text, span.expression, ctx)
      parts.push({
        type: 'expression',
        expr: text,
        templateExpr: templateText,
        parsed: parseValueExpr(text),
      })
    }
    if (span.literal.text) parts.push({ type: 'string', value: span.literal.text })
  }

  return resolvedAny ? parts : null
}

/**
 * Re-parse a constant's source-text initializer into a TS AST so we
 * can structurally inspect string literals, object literals, and
 * template literals. Returns null when the initializer is missing or
 * doesn't parse cleanly.
 *
 * The returned AST nodes belong to a synthetic SourceFile, NOT
 * `ctx.sourceFile` — callers must use `astText()` (not `ctx.getJS`)
 * for any text extraction from these nodes, since `getJS` resolves
 * positions against the analyzer's source.
 *
 * Results are memoized per `ConstantInfo` (object identity). For a
 * cva-style template like
 * `\`${baseClasses} ${variantClasses[v]} ${sizeClasses[s]}\``, every
 * span hits the same three consts, so caching dodges three redundant
 * `ts.createSourceFile` calls per outer-template resolution. The
 * cache uses the const object's identity (it never mutates after the
 * analyzer hands it to us), and TypeScript reuses these objects
 * across a single compile, so a `WeakMap` keeps the lifetime tied to
 * the analysis without leaking.
 */
const constInitializerCache = new WeakMap<object, ts.Expression | null>()

function parseConstInitializer(c: { value?: string }): ts.Expression | null {
  const cached = constInitializerCache.get(c as object)
  if (cached !== undefined) return cached
  const result = parseConstInitializerImpl(c)
  constInitializerCache.set(c as object, result)
  return result
}

function parseConstInitializerImpl(c: { value?: string }): ts.Expression | null {
  if (!c.value) return null
  const wrapped = `const __bf_resolve__ = (${c.value})`
  const sf = ts.createSourceFile(
    '__bf_resolve.ts',
    wrapped,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isVariableStatement(stmt)) return null
  const decl = stmt.declarationList.declarations[0]
  if (!decl?.initializer) return null
  // Strip the wrapping parens we added.
  return ts.isParenthesizedExpression(decl.initializer)
    ? decl.initializer.expression
    : decl.initializer
}

/** A `lookup` part, remembering the as-written key when `key` had types stripped. */
function lookupPart(
  cases: Record<string, string>,
  key: string,
  templateKey: string | null | undefined,
  keyNode: ts.Node,
): IRTemplatePart {
  const part: IRTemplatePart = { type: 'lookup', cases, key, templateKey: templateKey ?? undefined }
  const asWritten = astText(keyNode)
  if (asWritten !== key) typedLookupKeys.set(part, asWritten)
  return part
}

/**
 * JS text of a node that is either live JSX (`class={cls[v as V]}`) or comes
 * from a synthetic source built from a const's already type-free text.
 * `ctx.getJS` indexes into `ctx.sourceFile`, so it can read neither safely:
 * slice the node's own file, and strip type syntax when that file is the
 * live one.
 */
function typeFreeText(node: ts.Node, ctx: TransformContext): string {
  return node.getSourceFile() === ctx.sourceFile
    ? reconstructWithoutTypes(node, ctx.sourceFile, ctx.analyzer.typeExcludeRanges)
    : astText(node)
}

/** Get text for a node living in any source file (synthetic or otherwise). */
function astText(node: ts.Node): string {
  return node.getText(node.getSourceFile())
}

/**
 * Re-parse a `FunctionInfo` (a `function foo(...) {...}` declaration
 * collected by the analyzer) into an anonymous `ts.FunctionExpression`, for
 * the same reason `parseConstInitializer` re-parses a const's initializer
 * text — the analyzer stores source text, not a live AST node tied to
 * `ctx.sourceFile`.
 *
 * Wraps as `const __bf_resolve_fn__ = function(params) body` (an
 * EXPRESSION position) rather than reparsing a standalone `function foo() {}`
 * statement, because `convertNode` in expression-parser.ts only recognizes
 * `ts.isArrowFunction` / `ts.isFunctionExpression` — not
 * `ts.isFunctionDeclaration`. The returned node's parameters/body are then
 * structurally identical to a function-expression sort comparator, so it
 * flows through the existing `tsNodeToParsedExpr` → `sortComparatorFromArrow`
 * path unchanged. Uses `typedParams`/`typedBody` when present (verbatim
 * source, may carry type annotations that don't affect `ts.isIdentifier(p.name)`
 * checks downstream) and falls back to reconstructing from `params`/`body`.
 *
 * Returns null when the source doesn't parse cleanly (e.g. no body).
 * Memoized per `FunctionInfo` object identity — mirrors
 * `constInitializerCache`.
 */
const functionInfoExprCache = new WeakMap<object, ts.Expression | null>()

function parseFunctionInfoAsExpr(fn: FunctionInfo): ts.Expression | null {
  const cached = functionInfoExprCache.get(fn as object)
  if (cached !== undefined) return cached
  const result = parseFunctionInfoAsExprImpl(fn)
  functionInfoExprCache.set(fn as object, result)
  return result
}

function parseFunctionInfoAsExprImpl(fn: FunctionInfo): ts.Expression | null {
  if (!fn.body) return null
  const params = fn.typedParams !== undefined
    ? fn.typedParams
    : fn.params.map(formatParamWithType).join(', ')
  const body = fn.typedBody ?? fn.body
  const wrapped = `const __bf_resolve_fn__ = function(${params}) ${body}`
  const sf = ts.createSourceFile(
    '__bf_resolve_fn.ts',
    wrapped,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isVariableStatement(stmt)) return null
  const decl = stmt.declarationList.declarations[0]
  if (!decl?.initializer) return null
  return decl.initializer
}

// =============================================================================
// Tagged-Template Interleave-Tag Desugaring (#2092, Refs #2069)
// =============================================================================

/**
 * Recognize + desugar the classname-tag idiom:
 *
 *   function cn(parts: TemplateStringsArray, ...args: unknown[]): string {
 *     return parts.reduce<string>((acc, p, i) => acc + p + (args[i] ?? ''), '')
 *   }
 *   className={cn`base ${tone()}`}
 *
 * When `expr` is a top-level `ts.TaggedTemplateExpression` whose tag is an
 * identifier resolving ONE HOP through same-file scope (`findLocalConst` /
 * `findLocalFunction`, same shadowing preference as #2090's sort-comparator
 * resolution) to a function structurally proven to be an "interleave tag"
 * (see {@link isInterleaveTagFunction}), this rewrites the tagged template
 * to the equivalent UNTAGGED template literal — each span wrapped in
 * `(span) ?? ''` — and returns the new node. The entire existing pipeline
 * (dep analysis, template-literal parts, adapter emit, client-JS binding)
 * then processes the rewritten node exactly as if the user had written an
 * untagged template literal directly; no adapter changes, no new IR node.
 *
 * Returns `expr` UNCHANGED when the tag doesn't resolve, resolves to
 * something other than an arrow/function expression, or resolves but its
 * body isn't the exact interleave-reduce shape (imported tags, computed
 * tags like `obj.cn`, non-rest signatures, a tag that joins with `-`,
 * etc.) — today's opaque-leaf behavior (adapter BF101) is preserved
 * byte-for-byte for every other case.
 *
 * Top-level only (#2092 scope): a tagged template nested inside a ternary
 * or map callback is not rewritten by this call — only the two call sites
 * that receive an attribute value / JSX-child expression directly.
 */
function tryDesugarInterleaveTaggedTemplate(
  expr: ts.Expression,
  ctx: TransformContext,
): ts.Expression {
  if (!ts.isTaggedTemplateExpression(expr)) return expr
  if (!ts.isIdentifier(expr.tag)) return expr

  const resolvedTag = resolveInterleaveTagIdentifier(expr.tag.text, ctx)
  if (!resolvedTag) return expr
  if (!isInterleaveTagFunction(resolvedTag)) return expr

  const rewritten = buildUntaggedTemplateLiteral(expr, ctx)
  return rewritten ?? expr
}

/**
 * Resolve a bare-identifier tag reference one hop through same-file scope
 * — a `const cn = (parts, ...args) => …` or `function cn(parts, ...args)
 * {…}` — reusing the exact `findLocalConst` / `findLocalFunction` lookup
 * (and its shadowing preference) that #2090 established for sort
 * comparators. Alias chains and imported/prop identifiers are NOT
 * followed, matching that precedent. Returns null when nothing resolves.
 */
function resolveInterleaveTagIdentifier(name: string, ctx: TransformContext): ts.Expression | null {
  const constInfo = findLocalConst(name, ctx.analyzer)
  const fnInfo = findLocalFunction(name, ctx.analyzer)
  // A name bound BOTH as a const and as a `function` declaration is the
  // same cross-kind ambiguity `resolveSortComparatorIdentifier` refuses:
  // it can only occur across scopes, and `FunctionInfo.isModule` reflects
  // emission placement rather than lexical position, so picking either
  // binding could desugar a tag the call site can't actually see. Refuse —
  // the node stays opaque and keeps today's adapter BF101 (Copilot review
  // on #2093).
  if (constInfo && fnInfo) return null
  if (constInfo) {
    const ast = parseConstInitializer(constInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  if (fnInfo) {
    const ast = parseFunctionInfoAsExpr(fnInfo)
    return ast && (ts.isArrowFunction(ast) || ts.isFunctionExpression(ast)) ? ast : null
  }
  return null
}

/**
 * Structural catalogue gate for an "interleave tag" — the classname-cn
 * idiom's tag function. Kept tight per #2092: a resolved tag that doesn't
 * match EXACTLY this shape is left unrecognized (caller leaves the node
 * untouched).
 *
 * Signature: exactly 2 params, first a plain (non-rest) identifier
 * (`parts`), second a REST identifier param (`...args`). Type annotations
 * are irrelevant — only the parsed structure is matched.
 *
 * Body (after the existing block-body → single-`return` folding that
 * `tsNodeToParsedExpr` already performs):
 *
 *   parts.reduce((acc, p, i) => acc + p + (args[i] ?? ''), '')
 *
 * — receiver is the first param; the reduce callback has 3 plain
 * identifier params; the callback body is a left-assoc `+` chain
 * `(acc + p) + X` (any parenthesization — `tsNodeToParsedExpr` already
 * discards parens) with `acc`/`p` the callback's first two params in
 * that order; `X` is `args[i] ?? ''`, optionally wrapped in `String(...)`,
 * with `args` the rest param and `i` the callback's third param; the
 * reduce init arg is the empty string literal.
 */
function isInterleaveTagFunction(fn: ts.Expression): boolean {
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return false
  if (fn.parameters.length !== 2) return false
  const [partsParam, argsParam] = fn.parameters
  if (!ts.isIdentifier(partsParam.name) || partsParam.dotDotDotToken) return false
  if (!ts.isIdentifier(argsParam.name) || !argsParam.dotDotDotToken) return false

  const parsed = tsNodeToParsedExpr(fn)
  if (parsed.kind !== 'arrow') return false
  return isInterleaveReduceCall(parsed.body, partsParam.name.text, argsParam.name.text)
}

/** Match `<partsName>.reduce((acc, p, i) => …, '')`. */
function isInterleaveReduceCall(body: ParsedExpr, partsName: string, argsName: string): boolean {
  if (body.kind !== 'call' || body.args.length !== 2) return false
  const { callee, args } = body
  if (callee.kind !== 'member' || callee.computed || callee.property !== 'reduce') return false
  if (callee.object.kind !== 'identifier' || callee.object.name !== partsName) return false

  const [callback, init] = args
  if (init.kind !== 'literal' || init.literalType !== 'string' || init.value !== '') return false
  if (callback.kind !== 'arrow' || callback.params.length !== 3) return false

  const [acc, p, i] = callback.params
  return isInterleaveReduceCallbackBody(callback.body, acc, p, i, argsName)
}

/** Match `(acc + p) + X` where X is the per-span interleave expression. */
function isInterleaveReduceCallbackBody(
  body: ParsedExpr,
  acc: string,
  p: string,
  i: string,
  argsName: string,
): boolean {
  if (body.kind !== 'binary' || body.op !== '+') return false
  const { left, right } = body
  if (left.kind !== 'binary' || left.op !== '+') return false
  if (left.left.kind !== 'identifier' || left.left.name !== acc) return false
  if (left.right.kind !== 'identifier' || left.right.name !== p) return false
  return isInterleaveSpanExpr(right, i, argsName)
}

/** Match `args[i] ?? ''`, optionally wrapped in `String(...)`. */
function isInterleaveSpanExpr(expr: ParsedExpr, i: string, argsName: string): boolean {
  let inner = expr
  if (
    inner.kind === 'call' &&
    inner.args.length === 1 &&
    inner.callee.kind === 'identifier' &&
    inner.callee.name === 'String'
  ) {
    inner = inner.args[0]
  }
  if (inner.kind !== 'logical' || inner.op !== '??') return false
  if (inner.right.kind !== 'literal' || inner.right.literalType !== 'string' || inner.right.value !== '') {
    return false
  }
  const idx = inner.left
  if (idx.kind !== 'index-access') return false
  if (idx.object.kind !== 'identifier' || idx.object.name !== argsName) return false
  if (idx.index.kind !== 'identifier' || idx.index.name !== i) return false
  return true
}

/**
 * Build the untagged template literal equivalent to a recognized
 * interleave-tag call: `cn\`base ${tone()}\`` → `` `base ${(tone()) ?? ''}` ``.
 *
 * Each literal chunk uses its RAW source text (`rawText`, falling back to
 * the cooked `text` only if `rawText` is unexpectedly absent) so escapes
 * (a literal backtick, `${`, or backslash inside a chunk) survive
 * verbatim — pasting the COOKED text back into new template source would
 * mis-parse or silently change meaning. Each span expression uses
 * `ctx.getJS` (type-stripped, matching every other raw-text extraction in
 * this file) wrapped as `${(<expr>) ?? ''}`.
 *
 * The assembled text is re-parsed the same way `parseConstInitializer`
 * re-parses a const initializer (wrapped in `const __bf_… = (…)` so the
 * result lands in expression position). Returns null if the reparse
 * doesn't produce a clean template-literal expression (defensive; should
 * not happen for well-formed input).
 */
function buildUntaggedTemplateLiteral(
  node: ts.TaggedTemplateExpression,
  ctx: TransformContext,
): ts.Expression | null {
  const template = node.template

  let text: string
  if (ts.isNoSubstitutionTemplateLiteral(template)) {
    text = '`' + (template.rawText ?? template.text) + '`'
  } else {
    let body = template.head.rawText ?? template.head.text
    for (const span of template.templateSpans) {
      const spanText = ctx.getJS(span.expression)
      body += '${(' + spanText + ') ?? \'\'}'
      body += span.literal.rawText ?? span.literal.text
    }
    text = '`' + body + '`'
  }

  const wrapped = `const __bf_resolve_tagged__ = (${text})`
  // ScriptKind.TSX (unlike the const/function-resolution re-parses above,
  // which parse comparator/tag FUNCTION BODIES): the span expressions are
  // verbatim attribute-position text from a .tsx component, so they were
  // originally parsed under TSX rules — re-parsing them as plain TS can
  // mis-parse or reject valid TSX span syntax and silently skip the
  // rewrite (Copilot review on #2093).
  const sf = ts.createSourceFile(
    '__bf_resolve_tagged.tsx',
    wrapped,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TSX,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isVariableStatement(stmt)) return null
  const decl = stmt.declarationList.declarations[0]
  if (!decl?.initializer) return null
  const result = ts.isParenthesizedExpression(decl.initializer)
    ? decl.initializer.expression
    : decl.initializer
  if (!ts.isTemplateExpression(result) && !ts.isNoSubstitutionTemplateLiteral(result)) return null
  return result
}

/**
 * Parse a conditional (ternary) expression into structured form.
 * Only parses simple ternaries with string literal branches.
 */
function parseTernary(
  expr: ts.ConditionalExpression,
  ctx: TransformContext
): IRTemplatePart | null {
  const whenTrueValue = getStringValue(expr.whenTrue)
  const whenFalseValue = getStringValue(expr.whenFalse)

  // Only parse if both branches are string literals
  if (whenTrueValue !== null && whenFalseValue !== null) {
    const { expr: condition, templateExpr: templateCondition } = markupCondition(expr.condition, ctx)
    return {
      type: 'ternary',
      condition,
      templateCondition,
      whenTrue: whenTrueValue,
      whenFalse: whenFalseValue,
    }
  }

  return null
}

/**
 * Extract string value from an expression node.
 * Handles string literals and NoSubstitutionTemplateLiteral.
 */
function getStringValue(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node)) {
    return node.text
  }
  if (ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }
  return null
}

// =============================================================================
// Component Props Processing
// =============================================================================

/**
 * Strip every legal-in-.tsx TRANSPARENT TS wrapper around an expression —
 * parens, `as`, `satisfies`, and postfix non-null `!` — repeatedly, so a
 * stack of them (`(x as any)!`) unwraps in one call. None of these change
 * the RUNTIME value; they are compile-time-only annotations TypeScript
 * erases, so a caller checking "is this JSX" (or "does this ternary/array
 * wrap JSX") must see through all of them to avoid false negatives (#2703
 * Copilot review on #2667: `header={cond ? (<a/> as any) : (<b/> as any)}`
 * unwrapped only parens, so the `as`-wrapped shape slipped past the naked-
 * wrapper refusal and still spliced raw JSX into the client bundle).
 * Angle-bracket type assertions (`<any>x`) are illegal in `.tsx` — the
 * `<` is always JSX — so there is no fourth wrapper kind to handle here.
 */
function unwrapTransparentTsWrappers(node: ts.Expression): ts.Expression {
  let n = node
  while (
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isSatisfiesExpression(n) ||
    ts.isNonNullExpression(n)
  ) {
    n = n.expression
  }
  return n
}

/**
 * Whether `node` (a `ConditionalExpression` or `ArrayLiteralExpression`
 * already confirmed by the caller) has JSX syntax somewhere inside it —
 * a ternary arm that is (or recursively resolves to) a JSX element/
 * fragment, or an array element that is one. Used by #2667's naked-
 * wrapper refusal: a ternary/array prop initializer with NO JSX inside
 * (`disabled={cond ? a : b}`, `items={[a, b]}`) is ordinary and must keep
 * compiling exactly as before — only the JSX-carrying shape is refused.
 *
 * Deliberately narrow, mirroring `expressionContainsJsx`'s sibling scope
 * in `analyzer.ts`-adjacent code: only descends through transparent TS
 * wrappers (`unwrapTransparentTsWrappers`), `ConditionalExpression` arms,
 * and `ArrayLiteralExpression` elements (spread elements unwrapped too)
 * — the two wrapper shapes the issue names, each itself possibly
 * TS-wrapped (`(cond ? <a/> : <b/>) as any`, `cond ? (<a/> as any) : <b/>`,
 * #2703). It does not chase JSX through arbitrary call arguments, object
 * literals, or logical expressions; those are out of this refusal's
 * scope and stay on the pre-existing (working, non-JSX) expression path.
 */
function expressionWrapsJsx(node: ts.Expression): boolean {
  const n = unwrapTransparentTsWrappers(node)
  if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) return true
  if (ts.isConditionalExpression(n)) {
    return expressionWrapsJsx(n.whenTrue) || expressionWrapsJsx(n.whenFalse)
  }
  if (ts.isArrayLiteralExpression(n)) {
    return n.elements.some((el) => expressionWrapsJsx(ts.isSpreadElement(el) ? el.expression : el))
  }
  return false
}

/**
 * Refuse a component prop whose initializer is a ternary/array literally
 * wrapping JSX (#2667) — see `expressionWrapsJsx`'s docstring and the call
 * site above for why this can't fall through to the plain `expression`
 * AttrValue path (raw JSX syntax would splice into the emitted client JS).
 */
function reportNakedJsxWrapperProp(
  ctx: TransformContext,
  attr: ts.JsxAttribute,
  propName: string,
  jsxExpr: ts.Expression,
): void {
  const shape = ts.isConditionalExpression(jsxExpr) ? 'a ternary' : 'an array literal'
  ctx.analyzer.errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, getSourceLocation(attr, ctx.sourceFile, ctx.filePath), {
      message:
        `Prop '${propName}' is ${shape} wrapping JSX (${jsxExpr.getText(ctx.sourceFile)}). ` +
        `This shape is not compiled — only a JSX element/fragment given DIRECTLY as the prop value is.`,
      suggestion: {
        message: ts.isConditionalExpression(jsxExpr)
          ? `Move the conditional out of the prop position: compute it in a local const and pass it as ` +
            `the component's children instead of a named prop ` +
            `(e.g. const ${propName} = ${jsxExpr.getText(ctx.sourceFile)}; <Comp>{${propName}}</Comp>). ` +
            `Wrapping the ternary in a fragment at the prop position ` +
            `(${propName}={<>{${jsxExpr.getText(ctx.sourceFile)}}</>}) is also a safe escape (#2702): the ` +
            `compiler brands each JSX branch individually, so the child's reactive prop getter unwraps it ` +
            `correctly instead of re-escaping it as text.`
          : `Move the array out of the prop position: compute it in a local const and pass it as the ` +
            `component's children instead of a named prop ` +
            `(e.g. const ${propName} = ${jsxExpr.getText(ctx.sourceFile)}; <Comp>{${propName}}</Comp>). ` +
            `Wrapping the array in a fragment at the prop position is NOT a safe escape here: it compiles, ` +
            `but flattens to more than one part, which the child's reactive prop getter has no branding ` +
            `contract for (a multi-part jsx-children shape, tracked separately from #2702's single-` +
            `conditional fix).`,
        escape: [{ kind: 'rewrite' }],
      },
    }),
  )
}

function processComponentProps(
  attributes: ts.JsxAttributes,
  ctx: TransformContext
): IRProp[] {
  const props: IRProp[] = []
  const spreadPlan = staticSpreadPlan(attributes, ctx)
  const restPlan = closedRestFallbacks(spreadPlan.properties, spreadPlan.entries, ctx, propWriteTokens)

  for (const attr of restPlan.properties) {
    if (ts.isJsxSpreadAttribute(attr)) {
      // `restExpandedKey` (#3057) is consumed only by the element-attribute
      // path (`collect-elements.ts`'s `attr.restExpandedKey` branch) — a
      // component-prop forwarded via `{...rest}` already gets a live
      // `_p.<key>` read through `buildComponentPropsExpr`'s own rest
      // rewrite, so `IRProp` declares no such field. Strip it here rather
      // than letting the shared helper's per-key marking leak into IRProp
      // as an inert flag nothing reads.
      props.push(...expandSpreadAttribute(attr, ctx, spreadPlan.entries.get(attr), restPlan.fallbacks.get(attr)).map(({ restExpandedKey: _restExpandedKey, restFallback: _restFallback, restRead: _restRead, ...prop }) => markPropsObjectSpread(prop)))
      continue
    }

    if (!ts.isJsxAttribute(attr)) continue

    const name = attr.name.getText(ctx.sourceFile)

    // JSX element/fragment as prop value: controls={<select />},
    // controls={(<div/>)}, or controls={<div/> as any} (#2703 — the
    // entity is still directly JSX; `as`/`satisfies`/`!` are type-only
    // and erased, so this must classify identically to the bare form).
    // Carried as a `jsx-children` AttrValue variant so adapters render
    // the JSX inline rather than passing a string.
    if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
      const jsxExpr = unwrapTransparentTsWrappers(attr.initializer.expression)
      if (ts.isJsxElement(jsxExpr) || ts.isJsxSelfClosingElement(jsxExpr) || ts.isJsxFragment(jsxExpr)) {
        const prevInsideComponentChildren = ctx.insideComponentChildren
        ctx.insideComponentChildren = true
        const irNode = transformNode(jsxExpr, ctx)
        ctx.insideComponentChildren = prevInsideComponentChildren
        if (irNode) {
          props.push({
            name,
            value: AttrValueOf.jsxChildren([unwrapHoistedFragment(irNode)]),
            loc: getSourceLocation(attr, ctx.sourceFile, ctx.filePath),
          })
          continue
        }
      }

      // #2667: a ternary or array LITERALLY WRAPPING JSX at this prop
      // position (`header={cond ? <a/> : <b/>}`, `header={[<a/>, <b/>]}`)
      // is neither the direct-element shape above nor a plain value
      // expression — it only classifies as `jsx-children` when the JSX is
      // hoisted behind a fragment (`header={<>{cond ? <a/> : <b/>}</>}`,
      // `unwrapHoistedFragment` above). Left undetected, this falls to the
      // plain `expression` path below, which stringifies the initializer's
      // SOURCE TEXT — literal JSX syntax spliced into the emitted client
      // JS (invalid at runtime; the #2651 door inventory's discovery).
      // Refuse loudly instead of guessing a lowering. The fragment-wrap
      // escape IS safe for the ternary shape (#2702: `irChildrenToJsExpr`,
      // `ir-to-client-js/html-template.ts`, marks each JSX branch as markup
      // after the fragment hoists the conditional) — `reportNakedJsxWrapperProp`
      // offers it for that case. The array-literal shape is offered only
      // the children-passthrough escape.
      if (
        (ts.isConditionalExpression(jsxExpr) || ts.isArrayLiteralExpression(jsxExpr)) &&
        expressionWrapsJsx(jsxExpr)
      ) {
        reportNakedJsxWrapperProp(ctx, attr, name, jsxExpr)
        continue
      }
    }

    props.push(valueComponentProp(attr, name, ctx))
  }

  return props
}

/**
 * The `IRProp` for one JSX attribute of a component whose value is not a
 * spread, a JSX element or a refused JSX-wrapping shape (those are
 * `processComponentProps`'s own cases).
 */
function valueComponentProp(attr: ts.JsxAttribute, name: string, ctx: TransformContext): IRProp {
  let value = getAttributeValue(attr, ctx)
  // Components receive props as runtime values, so collapse a structured
  // template literal back into a JS expression — but keep the parsed
  // parts in `parts` so template-based SSR adapters (Mojo, Go) can still
  // emit structured lookups / ternaries instead of round-tripping a raw
  // JS source through their expression pipelines. JS-runtime adapters
  // (Hono) keep using `expr`. Boolean-attr is also promoted to
  // shorthand (`<X disabled />` → `disabled={true}`).
  if (value.kind === 'template') {
    // Collapse using the raw part values, but also carry the
    // template-variant projection (parts' `templateExpr` /
    // `templateCondition` / `templateKey`, i.e. destructured-prop refs
    // rewritten to `_p.X`) as `templateExpr`. Without it, the
    // `templateExpr` derivation below walks the ORIGINAL initializer AST
    // — for a const-resolved template (`className={classes}`) that AST is
    // the bare `classes` identifier with no prop refs, so the rewrite
    // no-ops and the module-scope registration template leaks bare
    // destructured props into `renderChild(...)` (#2468).
    const collapsed = templatePartsToJsExpr(value.parts)
    const collapsedTemplate = templatePartsToJsExpr(value.parts, { useTemplate: true })
    value = AttrValueOf.expression(collapsed, {
      parts: value.parts,
      ...(collapsedTemplate !== collapsed && { templateExpr: collapsedTemplate }),
    })
  } else if (value.kind === 'boolean-attr') {
    value = AttrValueOf.booleanShorthand()
  }

  let clientOnly: boolean | undefined
  if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    if (value.kind === 'expression' && value.templateExpr === undefined) {
      const rewritten = rewriteBarePropRefs(value.expr, attr.initializer.expression, ctx)
      if (rewritten !== value.expr) {
        value = { ...value, templateExpr: rewritten }
      }
    }
    // `/* @client */` in component-prop initializer position: defer
    // to hydrate. Detection routed through the shared helper so it
    // agrees with JSX-child / element-attr sites. Downstream:
    // html-template strips the prop from `renderChild`; `initChild`'s
    // `propsExpr` already runs in init scope so the value reaches
    // the child component once init runs.
    if (hasLeadingClientDirective(attr.initializer.expression, ctx.sourceFile)) {
      clientOnly = true
    }
  }

  const freeIdentifiers = attrFreeIdentifiers(attr)
  return {
    name,
    value: clientOnly ? value : withStaticConstLiteral(value, attr, ctx),
    clientOnly,
    loc: getSourceLocation(attr, ctx.sourceFile, ctx.filePath),
    ...computeReactivityFlags(attr, ctx),
    ...(freeIdentifiers !== undefined && { freeIdentifiers }),
  }
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Is `attr` an attribute on a DOM/SVG element's opening tag, as opposed
 * to a prop on a component? `JsxAttributes.parent` is always the
 * `JsxOpeningElement`/`JsxSelfClosingElement` the attribute list belongs
 * to (`JsxOpeningLikeElement`); its `tagName` follows the same
 * uppercase-means-component convention `transformSelfClosingElement`
 * already uses (`isComponent = /^[A-Z]/.test(tagName)`) — lowercase or
 * hyphenated (a custom element) is a real DOM node, capitalised or
 * dotted (`Select.Provider`) is a component.
 *
 * Feeds `checkBareSignalOrMemoIdentifier`'s `renderedPosition` gate: a
 * DOM attribute value is a RENDERED position (this is genuinely what
 * ends up in the DOM), so a bare getter buried inside it — `style={{
 * color: val }}` — is exactly as much a forgotten `()` as a top-level
 * one. A component prop is not rendered — it's an opaque value handed
 * to the component — and this codebase's Context-Provider idiom
 * depends on that value being an UNCALLED accessor, whether passed
 * directly (`x={open}`) or nested in an object literal
 * (`ui/components/ui/select/index.tsx`'s `value={{ open, ... }}`), so
 * the check must not fire there at all (#2760).
 */
function isRenderedElementAttribute(attr: ts.JsxAttribute, ctx: TransformContext): boolean {
  const tagName = attr.parent.parent.tagName.getText(ctx.sourceFile)
  return !/^[A-Z]/.test(tagName)
}

/**
 * Check for a bare signal/memo getter reference in `expr`.
 * Emits BF044 when a signal/memo getter is passed without calling it.
 * e.g., value={count} instead of value={count()}
 *
 * `renderedPosition` gates the ENTIRE check, top-level included: only a
 * RENDERED position (a JSX text child; a DOM element's attribute value
 * via `isRenderedElementAttribute`) risks a forgotten `()` silently
 * producing wrong output, so only those positions fire at all. A
 * component prop is not rendered — it's an opaque value handed to the
 * component — and a bare getter there is this codebase's deliberate
 * Context-Provider idiom (measured: 66 such uses across
 * `ui/components/**`/`site/**`, all legitimate, none a forgotten `()`),
 * whether written directly (`<Foo x={val} />`) or nested inside an
 * object literal (`<Foo value={{ val }} />`, already silent before this
 * gate existed) — #2760 settled the two forms as one idiom, not an
 * inconsistency to fix by tightening the direct form. When
 * `renderedPosition` is true, nested descent additionally walks INSIDE
 * a composite expression — call arguments, template-literal spans,
 * ternary branches (condition + both arms), array/object literal
 * members, binary/logical operands, parenthesized wrappers — to catch
 * a bare reference buried anywhere in that reachable set (#2755, #2751:
 * this is the single upstream gate whose shallow top-level-only check
 * let both downstream bugs through).
 *
 * Two structural exclusions apply whenever descending, both required
 * so the walk doesn't false-positive on shapes that read the name
 * without evaluating its signal value:
 *   - the callee of a zero-arg call (`val()`) is the CORRECT form and
 *     is never visited as a bare reference — only the call's arguments
 *     (there are none) would be descended into.
 *   - a property-access chain's object is visited but its property
 *     NAME never is, so `ctx.val` never fires when a signal `val`
 *     exists — the exact bug class documented in this file's
 *     `csr-substitute.ts` sibling walker, #1100.
 * JSX embedded inside the checked expression (a `.map()`/`.filter()`
 * callback returning JSX is the common shape) is NOT this walk's
 * territory either: `transformNode` independently descends into that
 * element's own attributes and children, each re-entering this same
 * check on its own real value expression. Descending into it here
 * would be actively wrong, not just redundant — a JSX element's `name`
 * nodes (an attribute's NAME, a tag name) are plain `ts.Identifier`s
 * with no marker distinguishing them from a value read, so without
 * this guard an attribute like `checked={x}` gets its own NAME flagged
 * whenever a same-named signal is in scope (measured directly against
 * `checkbox-demo.tsx` while building this walk).
 * A nested function/arrow body that rebinds the name shadows it for
 * everything under that body — modeled with a local bound-name stack,
 * same shape as `csrSubstituteOnce`'s `boundStack`
 * (`ir-to-client-js/csr-substitute.ts`), which solves this exact
 * member-access/shadowing pair of problems for the CSR-substitution
 * walk. Deliberately NOT threaded through the shared `BindingScope`
 * service (`scope/binding-scope.ts`) — that scope answers "what does
 * the surrounding loop/callback bind"; this walk only needs shadowing
 * introduced by nested function literals inside the single expression
 * being checked, the same reasoning `csrSubstituteOnce` already
 * documents for its own local `boundStack`.
 */
function checkBareSignalOrMemoIdentifier(
  expr: ts.Expression,
  ctx: TransformContext,
  options?: { renderedPosition?: boolean }
): void {
  if (!options?.renderedPosition) return

  const reactiveNames = new Map<string, 'signal' | 'memo'>()
  for (const signal of ctx.analyzer.signals) reactiveNames.set(signal.getter, 'signal')
  for (const memo of ctx.analyzer.memos) reactiveNames.set(memo.name, 'memo')
  if (reactiveNames.size === 0) return

  const report = (id: ts.Identifier, name: string, kind: 'signal' | 'memo'): void => {
    const label = kind === 'signal' ? 'Signal' : 'Memo'
    ctx.analyzer.errors.push(
      createError(ErrorCodes.SIGNAL_GETTER_NOT_CALLED,
        getSourceLocation(id, ctx.sourceFile, ctx.filePath),
        {
          message: `${label} getter '${name}' passed without calling it`,
          suggestion: {
            message: `${label} getters must be called to read the value. Use \`${name}()\` instead of \`${name}\`.`,
            replacement: `${name}()`,
          },
        }
      )
    )
  }

  // Top-level check — `renderedPosition` (checked above) has already
  // ruled out a component-prop position, so any call reaching here is a
  // genuinely rendered one. Also respects the ambient loop/callback
  // `BindingScope` a shadowed name needs — a pre-existing gap (the
  // original single-line `if (!ts.isIdentifier(expr)) return` never
  // consulted scope either) that stayed invisible only because a bare
  // top-level identifier shadowed by a `.map(name => ...)` row param
  // never happened to be exercised by any prior test. `ctx.scope` is
  // the LIVE scope at this JSX node — already entered for the current
  // loop row/callback frame by the time an attribute/child expression
  // under it is checked (`enterLoopRow`/`enterCallback`,
  // `scope/binding-scope.ts`) — so `isBound` here is a shadow-guard
  // read in exactly the sense `spec/compiler.md`'s `BindingScope`
  // section describes: is a signal getter of this name shadowed HERE,
  // not "does this expression need its own reactive slot".
  if (ts.isIdentifier(expr)) {
    const kind = reactiveNames.get(expr.text)
    if (kind && !ctx.scope.isBound(expr.text)) report(expr, expr.text, kind)
    return
  }

  const boundStack: Array<Set<string>> = []
  const isBound = (name: string): boolean => {
    for (let i = boundStack.length - 1; i >= 0; i--) {
      if (boundStack[i].has(name)) return true
    }
    return ctx.scope.isBound(name)
  }

  /**
   * Visit the default VALUES in a binding pattern (`const { x = count } = obj`,
   * `(f = count) => …`), binding each name into `bound` as it is introduced.
   *
   * `collectBindingNames` deliberately walks only NAMES — a binding name is
   * not a reference — but a default value is an ordinary expression, so a bare
   * getter can hide there. Not hypothetical: measured, such a shape emits a
   * module-scope `template` thunk that references a component-scope binding
   * and throws `ReferenceError` on CSR mount, which is #2751's mechanism —
   * the class this check exists to close.
   *
   * Binds as it goes because JS binds left to right WITHIN a pattern too:
   * `({ a, b = a })` reads the already-initialized `a`, so `b`'s default must
   * be checked against a scope that already contains `a`. Visiting every
   * default first and binding afterwards would flag `a` as a bare signal read
   * whenever a pattern name happens to collide with a real signal — a false
   * positive, which is the direction that breaks working code.
   */
  const visitBindingDefaults = (name: ts.BindingName, bound: Set<string>): void => {
    if (ts.isIdentifier(name)) {
      bound.add(name.text)
      return
    }
    for (const el of name.elements) {
      if (ts.isOmittedExpression(el)) continue
      if (el.initializer) visit(el.initializer)
      visitBindingDefaults(el.name, bound)
    }
  }

  const collectBindingNames = (name: ts.BindingName, out: Set<string>): void => {
    if (ts.isIdentifier(name)) out.add(name.text)
    else if (ts.isObjectBindingPattern(name)) {
      for (const el of name.elements) collectBindingNames(el.name, out)
    } else if (ts.isArrayBindingPattern(name)) {
      for (const el of name.elements) {
        if (!ts.isOmittedExpression(el)) collectBindingNames(el.name, out)
      }
    }
  }

  const collectBlockDeclarations = (block: ts.Block, out: Set<string>): void => {
    for (const stmt of block.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) collectBindingNames(decl.name, out)
      } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        out.add(stmt.name.text)
      }
    }
  }

  function visit(node: ts.Node): void {
    // JSX embedded inside the checked expression — see docstring.
    if (
      ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)
    ) {
      return
    }

    // Type positions are not value positions. `({} as { count?: unknown })`
    // in a rendered position would otherwise read the type literal's property
    // name `count` as a bare reference to a signal of the same name and refuse
    // valid code — a false positive, the direction that breaks working code.
    // Covers every type node reachable from an expression: `as`/`satisfies`
    // types, type assertions, and generic type arguments.
    if (ts.isTypeNode(node)) return

    // Zero-arg call with bare-identifier callee (`val()`): the correct
    // form. The callee is never visited as a bare reference; there are
    // no arguments to descend into either.
    if (ts.isCallExpression(node) && node.arguments.length === 0 && ts.isIdentifier(node.expression)) {
      return
    }

    // Property access: `obj.prop` — visit `obj` (a real reference),
    // never `prop` (a member-access tail, not a value read). #1100.
    if (ts.isPropertyAccessExpression(node)) {
      visit(node.expression)
      return
    }

    // Object literal key: `{ X: value }` — `X` is a key, not a read.
    if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression)
      visit(node.initializer)
      return
    }

    // Shorthand property: `{ X }` — `X` is both key and value, so the
    // value side IS a bare reference.
    if (ts.isShorthandPropertyAssignment(node)) {
      if (ts.isIdentifier(node.name) && !isBound(node.name.text)) {
        const kind = reactiveNames.get(node.name.text)
        if (kind) report(node.name, node.name.text, kind)
      }
      return
    }

    // Nested function/arrow: bind params + block-scoped locals declared
    // in its body, recurse, unbind. A name shadowed here is a different
    // binding, not the signal/memo of the same name.
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const bound = new Set<string>()
      // Parameters bind LEFT TO RIGHT, and each default is evaluated against
      // the scope as it stands at that point: `(a, b = a) => …` reads the
      // already-bound parameter `a`, never an outer binding of the same name
      // (verified against V8). So `bound` is pushed FIRST and grows as the
      // loop walks — each default sees only the parameters before it.
      boundStack.push(bound)
      for (const p of node.parameters) {
        if (p.initializer) visit(p.initializer)
        visitBindingDefaults(p.name, bound)
      }
      if (node.body && ts.isBlock(node.body)) collectBlockDeclarations(node.body, bound)
      if (node.body) visit(node.body)
      boundStack.pop()
      return
    }

    // Variable declaration: the binding name itself isn't a reference;
    // only its initializer can be.
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) visit(node.initializer)
      // The names this declaration introduces shadow outer ones for any LATER
      // default in the same pattern (`const { a, b = a } = obj`), so they bind
      // into a scope of their own rather than leaking into the enclosing one.
      const declared = new Set<string>()
      boundStack.push(declared)
      visitBindingDefaults(node.name, declared)
      boundStack.pop()
      return
    }

    // Bare identifier reference — the case this check exists for.
    if (ts.isIdentifier(node)) {
      if (isBound(node.text)) return
      const kind = reactiveNames.get(node.text)
      if (kind) report(node, node.text, kind)
      return
    }

    ts.forEachChild(node, visit)
  }

  visit(expr)
}

/**
 * Structural AST check: is the array expression a direct prop reference?
 *
 * Returns true only when arrayExpr is:
 * (a) An Identifier that is a destructured prop binding (e.g. `toggleItems`),
 *     OR reaches one through a bare `x = y` local-alias-hop chain (e.g.
 *     `const toggleItems__alias = toggleItems`, any number of hops, `const`
 *     or `let`, #2724 — see `propAliasHopCandidates`'s docstring for why
 *     `let` stays eligible)
 * (b) A PropertyAccessExpression whose ROOT identifier (walking through any
 *     number of chained `.foo` accesses via `rootIdentifierOf`, e.g.
 *     `props.data.items` or `data.items`) is itself recognized by (a)'s
 *     same terminal (`isDirectPropBindingName`) — the whole props object
 *     (e.g. `props.items`) OR a destructured OBJECT-shaped prop (e.g.
 *     `data.items` where `data` is the prop, #3044) — OR reaches either of
 *     those through the same kind of alias-hop chain as (a) (e.g.
 *     `const p = props; p.items`, #2724 review)
 *
 * (b) covers a REACTIVE PROP whose value is itself an object: the prop
 * identifier (`data`) is bound to a fresh object on every parent re-render,
 * so a `.map()` over one of its own properties (`data.items`) needs the same
 * `mapArray` reconciliation as a top-level array prop — before #3044 this
 * shape (destructured OBJECT prop + nested member access, as opposed to
 * `props.items`'s single member access off the WHOLE props object) fell
 * through both (a) and (b) and silently stayed on the static SSR-row-bind
 * path, so a parent's array-from-empty update never reached the child.
 *
 * Unlike the regex-based `isPropsReference`, this avoids false positives from
 * unrelated identifiers that happen to share a prop name (e.g. `state.items`
 * when `items` is also a prop) — the alias-hop walk only ever follows a
 * constant's own bare-identifier value text or its structured `.parsed`
 * shape, never a substring/regex match against arbitrary expression text.
 * `propAliasHopCandidates` additionally restricts which constants are
 * eligible hop sources (see its docstring). A name that merely COLLIDES
 * with a prop's name without being bound to it (a module constant sharing a
 * whole-`props`-object type's member name) is excluded by the terminal
 * (`isDirectPropBindingName` reads `ctx.boundPropNames`, not the wider
 * `ctx.patterns.props` — #2835).
 *
 * This is more than a "prop reference somewhere in the expression" check
 * (`isPropsReference`'s regex semantics): the return value also feeds
 * `IRLoop.isPropDerivedArray`, which the Go adapter uses to decide whether a
 * nested component's field is literally the loop's prop-sourced data — a
 * false positive there would misclassify DSL-adapter codegen, not just add
 * one extra `mapArray`. So the alias walk stays structural (AST-derived
 * `ConstantInfo.parsed`), not a second regex-based implementation of
 * `isPropsReference`/`isSignalOrMemoReference`'s chain walk.
 */
function isArrayExprDirectPropRef(arrayExpr: ts.Expression, ctx: TransformContext): boolean {
  if (ts.isIdentifier(arrayExpr)) {
    return resolveAliasOrigin(propAliasHopCandidates(ctx), arrayExpr.text, name => (isDirectPropBindingName(name, ctx) ? true : null)) === true
  }

  if (ts.isPropertyAccessExpression(arrayExpr)) {
    const root = rootIdentifierOf(arrayExpr.expression)
    if (root !== null) {
      return resolveAliasOrigin(propAliasHopCandidates(ctx), root, name => (isDirectPropBindingName(name, ctx) ? true : null)) === true
    }
  }

  return false
}

/**
 * Does the local name `name` itself directly denote a prop — either a
 * destructured prop binding, or a local constant whose value is a bare
 * `<propsObjName>.<key>` member access (`const arr = props.items`)? The
 * alias-hop walk in `isArrayExprDirectPropRef` calls this at every hop; it
 * never inspects arbitrary expression text itself, only a single constant's
 * name (against the destructured-prop set) or its own structured `.parsed`
 * (against the props-object shape) — same "structural, not regex" guarantee
 * `isArrayExprDirectPropRef`'s docstring makes.
 *
 * Shadow-guarded FIRST (pullfrog review finding): `propAliasHopCandidates`
 * only keeps a shadowed name out of the map `resolveAliasOrigin` hops
 * INTO — it does nothing for `name` itself on the very first call, which
 * reads the separate, shadow-unaware `constantsByName(ctx)` index directly.
 * Without this guard, `rows.map((list, ri) => list.map(...))`'s inner
 * `list` — an arbitrary row value with no relation to props — would
 * resolve via an unrelated, shadowed outer `const list = props.entries`
 * the moment that outer constant's OWN value happens to be a
 * member-access-on-props shape, defeating the shadow guard entirely
 * (`propAliasHopCandidates`'s own `rows.map((list) => list.map(...))`
 * docstring example, just with a member-access-valued outer const instead
 * of an identifier-valued one — confirmed to reach real Go `isPropDerived`
 * codegen the same way, since Go's BF101 gate explicitly skips a
 * scope-bound array name).
 *
 * Reads `ctx.boundPropNames`, not `ctx.patterns.props` (#2835): for a whole
 * `(props: Props)` parameter, `patterns.props` holds every TYPE-MEMBER name
 * (needed so its regex still matches `props.<key>`) rather than local
 * bindings, so a same-named module const was matching here as if it were
 * the prop itself.
 *
 * Recognizes the WHOLE props object identifier itself (`name === propsObjName`)
 * as directly denoting a prop — needed so a hop landing on the bare `props`
 * identifier (e.g. `const p = props; p.items`, #2724 review) terminates
 * here rather than each caller re-checking `propsObjName` separately
 * (folded in during #3044 pullfrog review to remove exactly that
 * duplication, which had also skipped this function's shadow guard).
 *
 * The member-parsed branch walks `parsed.object` to the chain's ROOT (e.g.
 * `const items = props.data.items` or `const items = data.items`, #3044
 * pullfrog review), accepting it whether the root is the whole props object
 * OR itself a destructured prop binding — the same two-way root check
 * `isArrayExprDirectPropRef`'s own property-access branch makes (via
 * `rootIdentifierOf` + this same terminal) for the `.map()` array
 * expression directly. Without this, aliasing a nested prop-object array to
 * a local const first (an extremely common pattern) reproduced #3044's
 * exact silent-freeze bug one hop away from the direct expression this fix
 * otherwise covers.
 */
function isDirectPropBindingName(name: string, ctx: TransformContext): boolean {
  if (ctx.scope.isBound(name)) return false
  if (ctx.boundPropNames.has(name)) return true
  const propsObjName = ctx.analyzer.propsObjectName
  if (propsObjName && name === propsObjName) return true
  const parsed = constantsByName(ctx).get(name)?.parsed
  if (!parsed || parsed.kind !== 'member' || parsed.computed) return false
  let root: ParsedExpr = parsed.object
  while (root.kind === 'member' && !root.computed) root = root.object
  if (root.kind !== 'identifier' || ctx.scope.isBound(root.name)) return false
  return root.name === propsObjName || ctx.boundPropNames.has(root.name)
}

/**
 * `constantValuesByName(ctx)`, narrowed to the constants an alias-hop walk
 * may legitimately continue into when resolving whether a loop's array (or
 * a property access's object) ultimately denotes a prop (#2724 review
 * finding — a second pass after the initial fix landed found two false
 * positives the unrestricted map let through):
 *
 * - Never a MODULE-scope constant (`isModule`) — a module constant cannot,
 *   by definition, be an alias of any one component instance's props, so
 *   hopping into one can only ever be a coincidental name match. Same
 *   exclusion `resolveGetterAliases` (csr-substitute.ts, #2778) already
 *   makes for its own alias-hop walk.
 * - Never a name currently SHADOWED by an active loop/callback binding
 *   (`ctx.scope.isBound`) — `rows.map((list) => list.map(...))`'s inner
 *   `list` must resolve to the OUTER LOOP'S ROW VALUE, never an unrelated
 *   outer-scope `const list = someProp` the row happens to shadow. Same
 *   shadow-guard shape as `tryResolveTemplateSpanFromConst`'s guard
 *   (#2222-family) — `isBound()` (all binding sources), not
 *   `valueBoundNames()`: this is that guard's consumer class, not the
 *   reactivity/slot-ID classifier one (`BindingScope.valueBoundNames`'s
 *   docstring, #2482 Stage 1a Commit 2). This map only half-delivers that
 *   guarantee — it stops `resolveAliasOrigin` from hopping INTO a shadowed
 *   name's value, but the FIRST call (`name` itself, before any hop) goes
 *   straight to the terminal (`isDirectPropBindingName`), which has its own
 *   matching `ctx.scope.isBound` check for exactly this reason (pullfrog
 *   review finding on this PR — a shadowed outer const whose OWN value is a
 *   member-access-on-props shape resolved as prop-derived on the very first
 *   hop, before this map's filter ever applied).
 *
 * `let` is deliberately NOT excluded, despite being reassignable — this was
 * tried during review and reverted (second review pass): `isStaticArray`
 * (jsx-to-ir.ts's derivation) treats "not recognized as prop-derived" as
 * STATIC, not dynamic, so excluding `let` doesn't move a `let`-aliased prop
 * array to the safe/over-reconciling side — it reproduces #2724's exact
 * silent-divergence shape (the array silently stays on the static
 * `qsaChildScopes` path, so a CSR-only mount never wires up the row's
 * child). A `let` reassigned before use could in principle make this hop
 * resolve against a stale declaration-time value — but that only risks the
 * SAFE direction (an extra `mapArray` on a loop that turns out not to be
 * prop-derived after all), matching this file's existing `hasCalls`
 * over-reconciliation-is-cheap philosophy, and Go's `renderLoop` BF101 gate
 * independently refuses any bare-identifier loop array that resolves to a
 * non-module local variable (`let` or `const` alike) before
 * `isPropDerivedArray` would ever drive real Go codegen off it.
 *
 * A NARROWED VIEW, not a change to `constantValuesByName` itself — that
 * function is also `forwardsCallerRestProps`'s rest/props-spread alias
 * walk, whose existing (wider) hop set this deliberately leaves alone.
 */
function propAliasHopCandidates(ctx: TransformContext): ReadonlyMap<string, string | undefined> {
  const bound = ctx.scope.boundNames()
  const candidates = new Map<string, string | undefined>()
  for (const constant of ctx.analyzer.localConstants) {
    if (constant.isModule || bound.has(constant.name)) continue
    if (!candidates.has(constant.name)) candidates.set(constant.name, constant.value)
  }
  return candidates
}

/**
 * Check if array expression is a signal or memo getter call.
 * Used to determine if a loop needs mapArray for dynamic DOM updates.
 * Props and local constants are considered static (don't change at runtime).
 */
function isSignalOrMemoArray(array: string, ctx: TransformContext): boolean {
  for (const { pattern } of ctx.patterns.signals) {
    if (pattern.test(array)) return true
  }
  for (const { pattern } of ctx.patterns.memos) {
    if (pattern.test(array)) return true
  }
  return false
}

/**
 * Phase 1 reactivity detection: determines the `reactive: boolean` flag on IR nodes
 * during JSX → IR transformation.
 *
 * This operates on TypeScript AST nodes and source text, using the TypeChecker when
 * available for precise Reactive<T> branded-type detection, with regex fallbacks.
 *
 * Unlike Phase 2's `needsEffectWrapper` (in ir-to-client-js/reactivity.ts), this function:
 * - Has access to the TypeChecker and full AST for type-level analysis
 * - Follows local constant references transitively (e.g., `const x = count()`)
 * - Does NOT need a `children` skip because children are processed as child JSX nodes
 *   in the AST, not as named props — they never appear as `props.children` expressions here
 *
 * Detection strategy:
 * 1. TypeChecker: walk AST to find Reactive<T> branded types (signals, memos, FieldReturn, etc.)
 * 2. Signal/memo regex: fallback for when TypeChecker cannot resolve types (e.g., virtual file paths)
 * 3. Props regex: props are always potentially reactive (parent passes getters) but aren't
 *    branded with Reactive<T> since users define props interfaces directly.
 *    Regex is the right tool here — props detection is name-based by design.
 */
/**
 * Check if an expression references a loop parameter.
 * Used by conditional transforms to assign slotId for per-item signal reactivity.
 * NOT added to isReactiveExpression to avoid promoting text expressions
 * like {item.name} to reactive (they use a separate slotId path).
 *
 * REACTIVITY/slotId classifier — reads `valueBoundNames()` (item/index/
 * destructure only), NOT preamble locals; see `BindingScope.valueBoundNames`'s
 * doc comment (#2482 Stage 1a Commit 2).
 */
function referencesLoopParam(expr: string, ctx: TransformContext): boolean {
  const boundNames = ctx.scope.valueBoundNames()
  if (boundNames.size === 0) return false
  for (const p of boundNames) {
    if (identifierPattern(p).test(expr)) return true
  }
  return false
}

function isReactiveExpression(expr: string, ctx: TransformContext, astNode?: ts.Node): boolean {
  // Type-checker path: walk AST to find Reactive<T> branded types
  if (ctx.analyzer.checker && astNode) {
    if (containsReactiveExpression(astNode, ctx.analyzer.checker)) {
      return true
    }
  }

  // Signal/memo regex fallback — needed when TypeChecker cannot resolve imported types
  // (e.g., virtual file paths in tests, missing type declarations)
  if (isSignalOrMemoReference(expr, ctx)) {
    return true
  }

  // Props are always potentially reactive (parent may pass signal getters),
  // but they don't carry Reactive<T> brand since users define props types directly.
  if (isPropsReference(expr, ctx)) {
    return true
  }

  return false
}

/**
 * Decide whether a JSX expression should be auto-deferred to the client
 * (treated as if it carried `/* @client *​/`) because it reads reactive
 * brand-package state the SSR template lambda cannot evaluate (#1638).
 *
 * The motivating case is `@barefootjs/form`: `const form = createForm(...)`
 * is per-instance init-scope state, so `form.field('x').value()` /
 * `form.isSubmitting()` resolve to an init-local with no compiler-derivable
 * SSR value. Referencing them from a template position (element attribute,
 * conditional condition) otherwise raises BF061 and forces a manual
 * `/* @client *​/` on every binding.
 *
 * Gated tightly so it never demotes server-renderable reads:
 *  - Requires the TypeChecker AND a `Reactive<T>` brand on the expression
 *    (`containsReactiveExpression`), so plain values are untouched.
 *  - Excludes native `createSignal` / `createMemo` getters (and their
 *    chained-const aliases): they carry the same brand but DO have a
 *    derivable initial value, so they must keep rendering server-side.
 */
function shouldAutoDeferReactiveBrand(expr: ts.Expression, ctx: TransformContext): boolean {
  const checker = ctx.analyzer.checker
  if (!checker) return false
  // Read only the brand-carrying leaf(s), never `expr` itself: `expr` can be
  // a `.map()` callback or a ternary/`&&` with JSX arms, and getJS() refuses
  // to stringify a JSX-bearing node (the write-side trust boundary — JSX
  // must travel as structured segments, never raw text). Each leaf is an
  // identifier / property access / call callee, none of which can contain
  // JSX, so getJS() is safe on them regardless of what the rest of `expr`
  // contains (#2867/#2830 — this used to call getJS(expr) directly and
  // throw whenever the checker was active and expr had JSX in it).
  const leaves = collectReactiveBrandLeaves(expr, checker)
  if (leaves.length === 0) return false
  // Native signals/memos (incl. chained-const aliases) are SSR-derivable —
  // leave them to the normal template path so their initial value renders.
  // Preserves the original "any native ref anywhere defers to non-deferred"
  // semantics by checking every reactive-brand leaf, not just the first.
  if (leaves.some((leaf) => isSignalOrMemoReference(ctx.getJS(leaf), ctx))) return false
  // A query action's accessors (`fetchPosts.isPending()`, #3165) are not a
  // client-only brand package: they stay in the template, where BF117
  // (`async-action-refusal.ts`) refuses them until they are seeded.
  if (leaves.some((leaf) => isAsyncActionLeaf(leaf, ctx))) return false
  return true
}

/**
 * Whether a reactive-brand leaf (`fetchPosts.isPending`,
 * `fetchPosts.isPending()`) is rooted at the action binding of an async
 * factory (`const [, fetchPosts] = createQuery(…)`, #3165).
 */
function isAsyncActionLeaf(leaf: ts.Node, ctx: TransformContext): boolean {
  let node: ts.Node = leaf
  while (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) node = node.expression
  if (!ts.isIdentifier(node)) return false
  const name = node.text
  return ctx.analyzer.signals.some((s) => s.factory?.action === name)
}

/**
 * Regex-based signal/memo detection.
 * Complements TypeChecker for cases where imported types can't be resolved.
 */
function isSignalOrMemoReference(expr: string, ctx: TransformContext, visited?: Set<string>): boolean {
  for (const { pattern } of ctx.patterns.signals) {
    if (pattern.test(expr)) return true
  }
  for (const { pattern } of ctx.patterns.memos) {
    if (pattern.test(expr)) return true
  }

  // Check if expression uses a constant that references signals/memos
  for (const c of ctx.patterns.constants) {
    if (visited?.has(c.name)) continue
    if (c.pattern.test(expr) && c.value) {
      const next = visited ?? new Set<string>()
      next.add(c.name)
      if (isSignalOrMemoReference(c.value, ctx, next)) return true
    }
  }

  return false
}

/**
 * Check if an expression references props (excluding children).
 * Props are always treated as reactive because the parent component
 * may pass signal getters as prop values.
 */
function isPropsReference(expr: string, ctx: TransformContext, visited?: Set<string>): boolean {
  for (const { pattern } of ctx.patterns.props) {
    if (pattern.test(expr)) return true
  }

  // Check if expression uses a local constant derived from props
  for (const c of ctx.patterns.constants) {
    if (visited?.has(c.name)) continue
    if (c.pattern.test(expr) && c.value) {
      const next = visited ?? new Set<string>()
      next.add(c.name)
      if (isPropsReference(c.value, ctx, next)) return true
    }
  }

  return false
}

/**
 * Does this element carry a `{...spread}` that forwards the caller's
 * leftover props (the destructured `...rest` binding or a whole `(props)`
 * parameter, through any alias hop)?
 *
 * Such a spread is the one attribute source whose keys are unknowable at
 * compile time, so neither template can carry it: the SSR adapters render
 * it through their own spread helper against real request data, and the
 * client's registration template drops it entirely, leaving the runtime's
 * `applyRestAttrs` as the only thing that can apply it after a pure CSR
 * mount. `applyRestAttrs` addresses its element by slot id, so an element
 * whose only dynamic attribute source is this spread still needs one —
 * otherwise `init` has no patch point, and every caller-supplied attribute
 * is silently absent under `createComponent` while SSR and hydration look
 * correct (#2754).
 *
 * Deliberately narrower than "has any spread": a spread of an ordinary
 * object (`{...extra}`) IS statically emitted into both templates, needs
 * no runtime application, and must not start allocating slot ids.
 */
function forwardsCallerRestProps(attrs: IRAttribute[], ctx: TransformContext): boolean {
  for (const attr of attrs) {
    if (attr.value.kind !== 'spread') continue
    const constants = constantValuesByName(ctx)
    for (const name of new Set([attr.value.expr, attr.value.templateExpr])) {
      if (!name) continue
      if (resolveRestSpreadOriginCore(ctx.analyzer, constants, name) !== null) return true
    }
  }
  return false
}

/**
 * Mark a child-component spread of the component's own props object
 * (`SpreadAttr.propsObject`, #3688): the `'props'` case of
 * `SpreadAttr.callerBag` (`callerBagOfSpread`). A `{...rest}` bag leaves out
 * the keys the component destructured, so it does not merge as the caller's
 * props.
 */
function markPropsObjectSpread<T extends { value: AttrValue }>(prop: T): T {
  const value = prop.value
  if (value.kind !== 'spread' || value.callerBag !== 'props') return prop
  return { ...prop, value: { ...value, propsObject: true } }
}

/** `ctx.analyzer.localConstants` indexed by name → value text, memoized per component walk. */
function constantValuesByName(ctx: TransformContext): ReadonlyMap<string, string | undefined> {
  if (ctx._constantValuesByName) return ctx._constantValuesByName
  const byName = new Map<string, string | undefined>()
  for (const constant of ctx.analyzer.localConstants) {
    if (!byName.has(constant.name)) byName.set(constant.name, constant.value)
  }
  ctx._constantValuesByName = byName
  return byName
}

/** `ctx.analyzer.localConstants` indexed by name → full `ConstantInfo`, memoized per component walk. */
function constantsByName(ctx: TransformContext): ReadonlyMap<string, ConstantInfo> {
  if (ctx._constantsByName) return ctx._constantsByName
  const byName = new Map<string, ConstantInfo>()
  for (const constant of ctx.analyzer.localConstants) {
    if (!byName.has(constant.name)) byName.set(constant.name, constant)
  }
  ctx._constantsByName = byName
  return byName
}

/**
 * Check if any attributes in the list are reactive (depend on signals/memos).
 * Reactive attributes need a slotId so the client JS can update them.
 */
function hasReactiveAttributes(attrs: IRAttribute[], ctx: TransformContext): boolean {
  for (const attr of attrs) {
    // Skip key — it's used for loop reconciliation, not rendered to DOM
    if (attr.name === 'key') continue
    // `/* @client */` always defers via the reactiveAttrs path, so the
    // element MUST have a slotId for runtime lookup — even if the
    // expression itself doesn't trip the signal/memo/prop heuristics.
    if (attr.clientOnly) return true
    const valueToCheck = attrValueReactivityProbe(attr.value)
    if (!valueToCheck) continue

    if (isSignalOrMemoReference(valueToCheck, ctx) || isPropsReference(valueToCheck, ctx)) {
      return true
    }
    // The Solid-style wrap-by-default fallback (#940): an attribute with a
    // call the analyzer can't prove non-reactive (`hidden={v().hide}`,
    // `v` reading an untyped or class-held store) gets a createEffect from
    // `decideWrapForAttr`. That effect addresses the element by slot id,
    // so the element needs one even with no other dynamic content —
    // otherwise the attribute is never applied on the client (#3266).
    if (attr.callsReactiveGetters || attr.hasFunctionCalls) return true
    // Check if attribute references any active loop-bound VALUE names —
    // loop root elements need a slotId so className can be updated
    // reactively. REACTIVITY/slotId classifier — value bindings only
    // (item/index/destructure), not preamble locals; see
    // `BindingScope.valueBoundNames`'s doc comment (#2482 Stage 1a
    // Commit 2) — this is the exact check whose over-widening flipped
    // the `tag-cloud`/`preamble-cells` conformance fixtures before the
    // source-filtered query existed.
    const scopeValueNames = ctx.scope.valueBoundNames()
    if (scopeValueNames.size > 0) {
      for (const p of scopeValueNames) {
        if (identifierPattern(p).test(valueToCheck)) return true
      }
    }
  }
  return false
}

/**
 * Extract a string representation of an `AttrValue` suitable for the
 * reactivity heuristics (regex tests against signal / memo / prop names).
 * Returns null for variants whose body never references runtime values.
 */
function attrValueReactivityProbe(value: AttrValue): string | null {
  switch (value.kind) {
    case 'expression':
      return value.expr
    case 'spread':
      return value.expr
    case 'template':
      return value.parts.map((p: IRTemplatePart) => {
        if (p.type === 'string') return ''
        if (p.type === 'expression') return p.expr
        if (p.type === 'ternary') return p.condition
        return p.key
      }).join(' ')
    case 'literal':
    case 'boolean-attr':
    case 'boolean-shorthand':
    case 'jsx-children':
      return null
  }
}

/**
 * Propagate slotId to loop children that need it.
 * Loops need to use their parent element's slotId for mapArray.
 * This handles loops directly in children or nested in fragments.
 */
function propagateSlotIdToLoops(children: IRNode[], slotId: string): void {
  for (const child of children) {
    if (child.type === 'loop' && child.slotId === null) {
      child.slotId = slotId
    } else if (child.type === 'fragment') {
      // Recurse into fragments (they're transparent containers)
      propagateSlotIdToLoops(child.children, slotId)
    } else if (child.type === 'conditional') {
      // Recurse into conditional branches so loops inside fragment branches
      // (which lack an enclosing element) inherit the ancestor element's slotId.
      // Stops at element boundaries — inner elements set their own slotId first.
      propagateSlotIdToLoops([child.whenTrue], slotId)
      propagateSlotIdToLoops([child.whenFalse], slotId)
    }
    // Don't recurse into elements - they handle their own children
  }
}

function hasDynamicContent(children: IRNode[]): boolean {
  for (const child of children) {
    if (child.type === 'expression' && child.reactive) {
      return true
    }
    if (child.type === 'conditional' && child.reactive) {
      return true
    }
    if (child.type === 'loop') {
      return true
    }
    // Don't recurse into child elements — they handle their own dynamic content
    // with their own slotIds. Propagating up would cause unnecessary bf markers
    // on ancestor elements, risking ID collisions when those ancestors are passed
    // as props.children into a child component scope.
    if (child.type === 'fragment' && hasDynamicContent(child.children)) {
      return true
    }
  }
  return false
}

function inferExpressionType(
  _node: ts.Expression,
  _ctx: TransformContext
): TypeInfo | null {
  // TODO: Implement type inference from expression
  return null
}

// =============================================================================
// If Statement Chain Building
// =============================================================================

/**
 * Substitute branch-local identifier references in `text` with the value
 * returned by `resolve(name)`, via `rewriteScopedValueRefs`
 * (`prop-rewrite.ts`): only value references are replaced, never the same
 * word in a string, template text, regex or comment, a key, a property name
 * or an inner binding of the name, and an object-literal shorthand property
 * (`{ local }`) expands to `{ local: <resolved> }` (#2856).
 * `allowStatements` covers raw-captured text that isn't a bare expression
 * (e.g. a `.map()`-callback preamble statement), `jsx` a callback whose text
 * still holds markup. Text that parses as neither is left as written.
 *
 * Used twice in `buildIfStatementChain`:
 *   1. Pre-resolving nested branch-local refs in `branchSubs` (so a
 *      later entry that pulls this one in carries fully-closed text).
 *   2. The `substitutedGetJS` override that swaps branch-local refs
 *      at every raw-text capture inside the branch.
 */
function replaceBranchLocalRefs(
  text: string,
  branchNames: readonly string[],
  resolve: (name: string) => string,
): string {
  if (branchNames.length === 0) return text
  return rewriteScopedValueRefs(text, new Set(branchNames), resolve, { allowStatements: true, jsx: true }) ?? text
}

/**
 * `if (c) return null; return <el/>` as `<>{c ? null : <el/>}</>`: the
 * component is comment-scoped whether or not it renders the element, and
 * follows `c` after the first render.
 */
function buildNullGuardRoot(
  element: ts.Expression,
  guards: readonly ts.Expression[],
  ctx: TransformContext,
): IRFragment {
  ctx.isRoot = false
  const tests = guards.map(guard => ({ guard, ...markupCondition(guard, ctx) }))
  const either = (exprs: readonly string[]) => exprs.length === 1 ? exprs[0] : exprs.map(e => `(${e})`).join(' || ')
  const condition = either(tests.map(t => t.expr))
  const templateCondition = either(tests.map(t => t.templateExpr ?? t.expr))
  const origin: OriginInfo = {
    phase: 'tick',
    scope: 'template',
    effect: 'pure',
    freeRefs: guards.flatMap(guard => resolveFreeRefs(guard, makeBindingEnv(ctx))),
  }
  const loc = getSourceLocation(element, ctx.sourceFile, ctx.filePath)
  const nothing: IRExpression = {
    type: 'expression',
    expr: 'null',
    typeInfo: { kind: 'primitive', raw: 'null', primitive: 'null' },
    reactive: false,
    slotId: null,
    loc,
    origin: { phase: 'tick', scope: 'template', effect: 'pure', freeRefs: [] },
  }
  const whenFalse = transformConditionalBranch(element, ctx)
  // Always a slot: the client switches on it, whatever the condition reads.
  // Taken after the element's own, so those keep their ids.
  const slotId = generateSlotId(ctx)
  const conditional: IRConditional = {
    type: 'conditional',
    condition,
    templateCondition: templateCondition === condition ? undefined : templateCondition,
    conditionType: null,
    reactive: true,
    slotId,
    callsReactiveGetters: guards.some(g => exprCallsReactiveGetters(g, ctx)) || undefined,
    hasFunctionCalls: guards.some(exprHasFunctionCalls) || undefined,
    origin: markupOrigin(origin, tests.find(t => t.lowered)?.lowered),
    whenTrue: nothing,
    whenFalse,
    loc,
  }
  return { type: 'fragment', children: markDataKeyCarrier([conditional]), needsScopeComment: true, loc }
}

/**
 * Build a chain of IRIfStatement nodes from conditional returns.
 * The chain is built in reverse order, starting with the final return
 * and working backwards through the if statements.
 */
function buildIfStatementChain(
  analyzer: AnalyzerContext,
  ctx: TransformContext,
  opts?: { asConditional?: boolean }
): IRIfStatement | IRConditional | null {
  const conditionalReturns = analyzer.conditionalReturns
  // #2463: conditional mode builds the same IRConditional links the root
  // ternary produces (reactive insert() plan). The caller wraps the chain
  // in the synthetic display:contents scope element, so branches must NOT
  // claim the root scope themselves — mirror the ternary path's
  // `ctx.isRoot = false`.
  const asConditional = opts?.asConditional === true

  // Start with the final return (else case) if it exists
  let alternate: IRNode | null = null
  if (analyzer.jsxReturn) {
    ctx.isRoot = !asConditional
    alternate = transformNode(analyzer.jsxReturn, ctx)
    // #3063: only the `if-statement` chain shape is at risk — in
    // `asConditional` mode (#2463) branches sit inside the caller's
    // synthetic `display:contents` wrapper element and never claim their
    // own root scope, so the per-component `comment`/`fragmentRoot` flag
    // this refusal exists for doesn't apply.
    if (!asConditional) {
      checkFragmentWrappedConditionalReturnBranch(alternate, analyzer.jsxReturn, ctx)
    }
  }

  // Build the if-else chain from the last conditional to the first
  for (let i = conditionalReturns.length - 1; i >= 0; i--) {
    const condReturn = conditionalReturns[i]

    // Get the condition text
    const { lowered, expr: condition, templateExpr: templateCondition } = markupCondition(condReturn.condition, ctx)

    // #1409: overlay each branch's `const X = …` declarations onto
    // `ctx._branchScopeVars` so a JSX expression that references one
    // of them inlines the initializer at the use site instead of
    // leaving the bare identifier in the emitted client JS at outer
    // init scope. Saved/restored around `transformNode` so sibling
    // branches and outer scope don't see each other's locals.
    const prevBranchScopeVars = ctx._branchScopeVars
    const prevJsxBranchLocalNames = ctx._jsxBranchLocalNames
    const branchScopeVars = new Map<string, ts.Expression>()
    const jsxBranchLocalNames = new Set<string>()
    if (prevBranchScopeVars) {
      for (const [k, v] of prevBranchScopeVars) branchScopeVars.set(k, v)
    }
    if (prevJsxBranchLocalNames) {
      for (const n of prevJsxBranchLocalNames) jsxBranchLocalNames.add(n)
    }
    for (const decl of condReturn.scopeVariables) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        branchScopeVars.set(decl.name.text, decl.initializer)
        if (initializerShapeContainsJsx(decl.initializer)) {
          jsxBranchLocalNames.add(decl.name.text)
        } else {
          // A shadowing non-JSX declaration in a nested branch lifts
          // the parent's JSX flag for this name.
          jsxBranchLocalNames.delete(decl.name.text)
        }
      }
    }
    ctx._branchScopeVars = branchScopeVars
    ctx._jsxBranchLocalNames = jsxBranchLocalNames

    // #1414 cells 5 & 7: branch-local references that don't reach the
    // bare-identifier substitution sites (`transformExpressionInner`
    // for child position, `getAttributeValue` for attribute position)
    // still leak as undeclared names at outer init scope. The shapes
    // that miss the existing routes are:
    //   - `{local()}` — the JSX expression's root is a CallExpression
    //     (not an Identifier), so `transformExpressionInner`'s
    //     identifier check doesn't fire.
    //   - `ref={(el) => use(local)}` — the ref callback's body is
    //     captured verbatim via `ctx.getJS`, so the local appears
    //     unchanged in the emitted init function.
    // Override `ctx.getJS` for the duration of this branch's
    // `transformNode` so every raw-text capture (call args, ref
    // callbacks, event handlers, etc.) substitutes branch locals at
    // the source level. Same trade-off as the JSX-function-inlining
    // path (#569) and `inlineableJsxConsts` (#1412): substituting
    // is text-level, so a local read with side effects gets evaluated
    // at every use site rather than once at declaration. Users who
    // need single-evaluation semantics should still hoist the local
    // to outer init scope themselves.
    const branchNames: string[] = []
    const branchSubs = new Map<string, string>()
    // #1425: per branch-local, the set of destructured prop names it
    // transitively references via its initializer (directly or via
    // inner-substituted branch locals). Used by
    // `rewriteBarePropRefs` so prop refs introduced via the text-
    // level substitution still bridge to `_p.X` in CSR template
    // scope. Kept separate from `branchSubs` so the substitution
    // output stays in raw (source-level) form — SSR JSX emission
    // (via the adapter) evaluates the same text in a scope where
    // `_p` doesn't exist and `className` / `children` are the
    // destructured locals, so the rewrite must NOT happen there.
    const branchPropDeps = new Map<string, Set<string>>()
    const destructuredPropNames = getDestructuredPropNames(ctx)
    const baseGetJS = ctx.analyzer.getJS.bind(ctx.analyzer)
    for (const [name, initExpr] of branchScopeVars) {
      // JSX-bearing initializers are handled by the existing
      // identifier-substitution route in `transformExpressionInner`
      // (#1410). Text substitution into raw-captured JS would emit
      // the JSX as TypeScript syntax inside a JS string — invalid.
      if (initializerShapeContainsJsx(initExpr)) continue
      // #1425: pre-resolve nested branch-local refs in this
      // initializer so a downstream substitution that pulls this
      // entry in doesn't leave an earlier-declared local as a free
      // identifier in the emitted output. `branchScopeVars` records
      // entries in source declaration order, so by the time we
      // reach `name`, every earlier-declared local (the only kind
      // its initializer can reference — TS rejects forward refs)
      // is already resolved in `branchSubs`.
      let text = baseGetJS(initExpr)
      // Collect destructured prop names the initializer references
      // directly (AST walk on initExpr) AND transitively through
      // any earlier branch-local referenced in its text. The first
      // pass is the same walk `rewriteBarePropRefsCore` uses; the
      // second unions in each substituted entry's already-built dep
      // set so the result is closed under substitution.
      const propDeps = new Set<string>()
      if (destructuredPropNames) {
        collectAstPropRefs(initExpr, destructuredPropNames, propDeps)
      }
      if (branchNames.length > 0) {
        text = replaceBranchLocalRefs(text, branchNames, (ref) => {
          const innerDeps = branchPropDeps.get(ref)
          if (innerDeps) for (const d of innerDeps) propDeps.add(d)
          return `(${branchSubs.get(ref)!})`
        })
      }
      branchNames.push(name)
      branchSubs.set(name, text)
      branchPropDeps.set(name, propDeps)
    }
    const prevBranchScopePropDeps = ctx._branchScopePropDeps
    ctx._branchScopePropDeps = branchPropDeps
    const prevCtxGetJS = ctx.getJS
    const prevAnalyzerGetJS = ctx.analyzer.getJS
    if (branchNames.length > 0) {
      const substitutedGetJS = (n: ts.Node): string => {
        const text = baseGetJS(n)
        return replaceBranchLocalRefs(text, branchNames, (name) => `(${branchSubs.get(name)!})`)
      }
      ctx.getJS = substitutedGetJS
      ctx.analyzer.getJS = substitutedGetJS
    }

    // Transform the JSX return in the then branch
    // Reset isRoot so each branch gets needsScope=true (statement mode);
    // in conditional mode (#2463) the synthetic wrapper carries the scope.
    ctx.isRoot = !asConditional
    let consequent: IRNode | null
    try {
      consequent = transformNode(condReturn.jsxReturn, ctx)
      if (!asConditional) {
        checkFragmentWrappedConditionalReturnBranch(consequent, condReturn.jsxReturn, ctx)
      }
    } finally {
      if (branchNames.length > 0) {
        ctx.getJS = prevCtxGetJS
        ctx.analyzer.getJS = prevAnalyzerGetJS
      }
    }

    ctx._branchScopeVars = prevBranchScopeVars
    ctx._jsxBranchLocalNames = prevJsxBranchLocalNames
    ctx._branchScopePropDeps = prevBranchScopePropDeps

    if (!consequent) {
      continue
    }

    // Collect scope variables with their initializers
    const scopeVariables: Array<{
      name: string
      initializer: string
      templateInitializer?: string
      typedInitializer?: string
    }> = []
    for (const decl of condReturn.scopeVariables) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        const init = ctx.getJS(decl.initializer)
        // Source-verbatim form keeps `as <T>` casts intact for `.tsx`
        // emit (#1453). `ctx.getJS` strips them, so without this the
        // emitted const loses type information that downstream tsc
        // uses for JSX narrowing (`<Tag/>` requires `Tag` not be
        // `unknown`).
        const typedInit = decl.initializer.getText(ctx.sourceFile)
        scopeVariables.push({
          name: decl.name.text,
          initializer: init,
          templateInitializer: rewriteBarePropRefs(init, decl.initializer, ctx),
          typedInitializer: typedInit !== init ? typedInit : undefined,
        })
      }
    }

    // Get source location
    const loc = getSourceLocation(
      condReturn.ifStatement,
      analyzer.sourceFile,
      analyzer.filePath
    )

    if (asConditional && alternate) {
      // #2463: emit the same node shape `transformConditional` builds for
      // the root ternary, so the downstream insert() plan, slot wrapping,
      // and template substitution all apply unchanged. Eligibility
      // (checked by the caller) guarantees a reactive condition and no
      // branch scopeVariables.
      const conditional: IRConditional = {
        type: 'conditional',
        condition,
        templateCondition,
        conditionType: null,
        reactive: true,
        whenTrue: consequent,
        whenFalse: alternate,
        slotId: generateSlotId(ctx),
        loc,
        origin: markupOrigin({
          phase: 'tick',
          scope: 'template',
          effect: 'pure',
          freeRefs: resolveFreeRefs(condReturn.condition, makeBindingEnv(ctx)),
        }, lowered),
      }
      alternate = conditional
      continue
    }

    // Create the if statement node
    const ifStmt: IRIfStatement = {
      type: 'if-statement',
      condition,
      templateCondition,
      consequent,
      alternate,
      scopeVariables,
      loc,
    }

    // This becomes the alternate for the next iteration (earlier if statement)
    alternate = ifStmt
  }

  // The final result: the first link of the chain (an IRIfStatement in
  // statement mode, an IRConditional in #2463's conditional mode).
  return alternate as IRIfStatement | IRConditional | null
}
