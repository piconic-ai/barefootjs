// SSR template-variable defaults extractor.
//
// The Mojo (and other template-stash) adapter renders SSR HTML from a
// generated template file (`<%= $variant %>`, `<%= $count %>`, ...) so
// every variable the template references has to live in the stash at
// render time. Without those values, Perl strict mode aborts the
// request with `Global symbol "$variant" requires explicit package
// name`.
//
// This module statically evaluates each component's prop destructure
// defaults, signal initial values, and memo computations into a
// JSON-encodable seed map. The seed lands in the build manifest so the
// Mojolicious plugin can populate the stash automatically — no
// per-component `signal_init` callback required in the user's
// `app.pl`.
//
// Static evaluator scope (intentionally narrow):
//   - JS literals: number, string, boolean, null, undefined
//   - Plain object / array literals built from literals
//   - Coalescing `??`, `||`, `&&`, and ternary `?:`
//   - Numeric / string `+` `-` `*` `/` `%`
//   - Bare property access (`props.X`) and element access resolve to
//     `undefined`, which `??` / `||` flow through to the literal RHS.
//   - Zero-arg function calls of in-scope identifiers resolve to the
//     binding value — covers `count() * 2` in memo computations where
//     `count` is a previously-evaluated signal getter.
//
// Anything outside the above leaves the entry as `null` (a sentinel
// the Perl side falls through to its own template default — typically
// `undef`, which Mojo renders as empty string).

import ts from 'typescript'
import { hasStableRenderValue } from './stable-render-binding.ts'
import { extractFreeIdentifiersFromNode, unwrapJsxTransparent } from './analyzer.ts'
import { resolveGetterAliases, collectAliasableGetterNames } from './ir-to-client-js/csr-substitute.ts'
import { resolveBodyDestructuredPropAliases, templatePropReadParams } from './props-binding.ts'
import { localBindings, localCall, type LocalBindingResolver, type LocalScope } from './local-call-body.ts'
import { freeIdentifiers, stringifyParsedExpr, type ParsedExpr } from './expression-parser.ts'
import { computeSsrSeedPlan } from './ssr-seed-plan.ts'
import type { ConstantInfo, IRMetadata, JsSourceText } from './types.ts'
import { evaluateRenderLiteral, evaluateStaticLiteral, toRenderLiteral } from './static-literal.ts'
import { isElidedFactoryGetter } from './types.ts'
import { unsafeRenderReferences } from './module-reference-kind.ts'

/**
 * A single template-variable default. Keyed in the manifest by the
 * template variable name (`variant`, `count`, ...). The Perl-side
 * `register_components_from_manifest` reads these entries to populate
 * each child template's stash.
 */
export interface SsrDefault {
  /**
   * Static fallback value when neither the caller's props nor the
   * adapter's own derivation supplies one. JSON-encodable: number,
   * string, boolean, null, or a tree of plain objects / arrays, in which
   * an `undefined` array element or object member is the sentinel
   * `{"$undef": true}` (`UNDEFINED_SENTINEL`) that every runtime's seed
   * decodes to its undefined value, and an object key that begins with `$`
   * carries one more `$` (`encodeUndefinedMembers`). `null` when the source expression
   * isn't statically evaluable.
   *
   * Absent on a prop entry whose prop has no destructure default
   * (`spec/js-undefined-value.md`, "Shared: the seed and the default"):
   * there is no default to fall back to, and every reader seeds such an
   * entry with its nil, as {@link deriveStashFromDefaults} does.
   */
  value?: unknown
  /**
   * When set, the manifest consumer prefers `props[propName]` over
   * `value`. Mirrors destructured-prop defaults
   * (`{ variant = 'default' }`) where the template variable maps 1:1
   * to a caller-supplied prop. Omitted for signal / memo entries that
   * are internal to the component.
   *
   * Invariant (#2669): a signal / memo entry carries `propName` IF AND
   * ONLY IF it's a self-derivation collision — the signal/memo's own
   * template variable shares a name with the prop its initializer
   * derives from (`const [label] = createSignal(props.label ?? 'x')`).
   * Every OTHER signal/memo entry is `propName`-less. Consumers (e.g.
   * every template-stash adapter's conformance harness, `test-render.ts`)
   * rely on this to know a signal/memo's stash seed must defer to the
   * already-derived prop value rather than re-seeding from its own
   * evaluated initial — see `extractSsrDefaults`'s signal/memo loops.
   */
  propName?: string
  /**
   * When true, this entry is the rest-props bag (`...props`). The
   * consumer wires it up as an aggregate hash rather than picking a
   * single prop.
   */
  isRestProps?: boolean
}

/**
 * TS twin of the runtime `derive*FromDefaults` family that ships in every
 * OTHER SSR runtime port (Ruby's `BarefootJS::Context.derive_vars_from_defaults`
 * — `packages/adapter-erb/lib/barefoot_js.rb:337-360` — plus Python's
 * `barefootjs.runtime._derive_stash_from_defaults`, PHP's
 * `Barefoot\BarefootJS::deriveStashFromDefaults`, Perl's
 * `BarefootJS::_derive_stash_from_defaults`, and Rust's
 * `barefootjs::manifest::derive_stash_from_defaults`). TypeScript had no such
 * function — every adapter-tests conformance harness (and 3 production
 * integration sites) either discarded `SsrDefault.propName` outright or keyed
 * its seeding loop off the LOCAL template-var name instead of the
 * caller-facing prop key, which is exactly the #2157 defect class (and its
 * #2524 SSR-seeding recurrence) restated at
 * `packages/adapter-erb/src/test-render.ts:276-287`. Any harness or
 * integration deriving template-stash vars from an `extractSsrDefaults(...)`
 * map MUST route through this function (or its runtime-language twin, when
 * one is reachable) instead of hand-flattening `SsrDefault.value` and
 * merging raw caller props over it — that flattening is precisely what
 * silently drops the rename.
 *
 * Semantics (mirrors `derive_vars_from_defaults`'s observable behavior,
 * including its edge cases — though not always the identical mechanism;
 * e.g. Python's `_derive_stash_from_defaults` checks `props.get(prop_name)
 * is not None` with no separate `in` membership test, relying on `dict.get`
 * defaulting a missing key to `None` — behaviorally identical to this
 * function's explicit `propName in props && props[propName] != null` for a
 * plain dict/object, just expressed differently):
 *   - A non-object entry (a bare JSON value some callers may still pass,
 *     e.g. a manifest round-tripped through a generic JSON domain) is used
 *     AS-IS.
 *   - `isRestProps` entries: prefer `props[<this entry's own key>]` when the
 *     caller supplied one (checked via `in`, so an explicit `undefined` /
 *     `null` value still counts as "supplied" — the rest bag is a
 *     caller-assembled aggregate, not a single scalar with a meaningful
 *     "absent" state), else the static `value` fallback (normally `{}`).
 *   - Otherwise: prefer `props[propName]` when `propName` is set AND the
 *     caller supplied a NON-NULLISH (`!= null`, so `undefined` and `null`
 *     both fall through — mirrors every other port's "present and defined"
 *     check) value for it, else the static `value` fallback. `propName`-less
 *     entries (signal / memo locals) always use the static value — the
 *     caller cannot override them by construction.
 */
export function deriveStashFromDefaults(
  defaults: Record<string, SsrDefault>,
  props: Record<string, unknown>,
): Record<string, unknown> {
  const extra: Record<string, unknown> = {}
  for (const [name, d] of Object.entries(defaults)) {
    if (d === null || typeof d !== 'object') {
      // Defensive: every ENTRY `extractSsrDefaults` itself emits is always
      // the `{ value, propName?, isRestProps? }` shape, but a caller may
      // feed this a manifest round-tripped through a generic JSON domain
      // (mirrors every runtime port's own `ref($d) eq 'HASH'` /
      // `d.is_a?(Hash)` / `isinstance(d, dict)` guard).
      extra[name] = d
      continue
    }
    if (d.isRestProps) {
      extra[name] = name in props ? props[name] : fallbackOf(d)
      continue
    }
    if (d.propName !== undefined && d.propName in props && props[d.propName] != null) {
      extra[name] = props[d.propName]
    } else {
      extra[name] = fallbackOf(d)
    }
  }
  return extra
}

/**
 * An entry's static fallback: its `value`, or `null` when it has none (a
 * prop with no default), as every runtime port reads a missing `value`
 * (Python `d.get("value")`, Perl `$d->{value}`, PHP `?? null`, Rust
 * `unwrap_or(Null)`, Ruby `d[:value]`, Java `d.get("value")`).
 */
function fallbackOf(d: SsrDefault): unknown {
  return 'value' in d ? decodeUndefinedMembers(d.value) : null
}

export const UNRESOLVED = Symbol('unresolved')
type EvalResult = unknown | typeof UNRESOLVED

// Sentinel: a statement list ran to its end without hitting a `return`
// (so the enclosing branch falls through to the next statement). Kept
// distinct from `UNRESOLVED` (couldn't evaluate) so a falsy guard
// (`if (!key) return X`) continues evaluation instead of bailing.
const NO_RETURN = Symbol('no-return')
/** A zero-argument call of a name nothing static is bound to. */
const NOT_BOUND = Symbol('not-bound')
/**
 * A lenient-mode object member that holds a function (`{ get: () => … }`, `{ get() {…} }`).
 * Its body is never evaluated here, so the member has no static value: the
 * object's other members still resolve, a read or call of this one does not,
 * and an object that still holds one never reaches a seed (`resultToJsonable`).
 */
const FUNCTION_MEMBER = Symbol('function-member')

interface EvalContext {
  /** Strict returns the JS value or UNRESOLVED, never another value. */
  strict?: boolean
  /** Component consts whose references cannot be represented by a render literal. */
  unsafeRenderConsts?: ReadonlyMap<ConstantInfo, 'mutation' | 'reference'>
  /** The stash keeps its historical fallback vocabulary for unproven declarations. */
  extended?: boolean
  /** Permit strict predicate evaluation for a component const. */
  componentConst?: boolean
  globalMath?: boolean
  globalDate?: boolean
  globalObject?: boolean
  unboundImports?: ReadonlySet<string>
  templateIntrinsics?: boolean
  /** Only the root arrow of a memo computation is invoked. */
  memoComputation?: boolean
  /** Records when an expression used the empty-array callback rule. */
  onEmptyArrayCallback?: () => void
  /** Records when a callback initializer supplied a value. */
  onCallbackDefault?: () => void
  /** Identifier name → previously-resolved value (signal getters, memos). */
  bindings: Record<string, EvalResult>
  /** Names whose `<name>.X` / `<name>[X]` reads should resolve to `undefined`. */
  propsLike: ReadonlySet<string>
  /**
   * What a call of `name` with no arguments returns, for a name that
   * denotes a local function where this context's expression is written
   * (`localCall`); `NOT_BOUND` for any other name.
   */
  calls?: (name: string, onCallbackDefault?: EvalContext['onCallbackDefault']) => EvalResult | typeof NOT_BOUND
}

type Vocabulary = Record<LocalScope, Pick<EvalContext, 'globalMath' | 'globalDate' | 'globalObject' | 'unboundImports' | 'extended' | 'templateIntrinsics'>>

/**
 * The context a signal seed or memo body is evaluated in: the props in
 * scope by their bare name (`templatePropReadParams`, so a `(props)`-arg
 * component's typed prop the body never binds is not one) and the props
 * object, the component-scope consts that evaluate without reading a prop,
 * and the zero-argument calls of local functions.
 *
 * Each name is read in the scope it is written in (`localBindings`, #3721).
 * `bindings` arrives holding the module consts and leaves as the component
 * scope: a module const the component scope shadows is dropped, the
 * component's consts are added. A called function's returned expression is
 * evaluated against the bindings of the scope the function is declared in,
 * so a module function reads the module's `label` beside a component const
 * of that name.
 */
function componentEvalScope(metadata: IRMetadata, bindings: Record<string, EvalResult>, strict: boolean, vocabulary: Vocabulary, resolve: LocalBindingResolver, renderValues?: Map<ConstantInfo, ParsedExpr>, unsafeRenderConsts?: EvalContext['unsafeRenderConsts']): Omit<EvalContext, 'bindings'> {
  const propsLike = new Set(templatePropReadParams(metadata).map(p => p.name))
  if (metadata.propsObjectName) propsLike.add(metadata.propsObjectName)
  const noProps: ReadonlySet<string> = new Set()
  const constants = metadata.localConstants ?? []
  const scopes: Record<LocalScope, Record<string, EvalResult>> = { component: bindings, module: { ...bindings } }
  const calls = scopedCallEvaluator(resolve, scopes, noProps, strict, vocabulary)
  for (const c of constants) {
    if (c.isModule && c.shadowedInComponent) delete bindings[c.name]
  }
  const scope = { strict, ...vocabulary.component, bindings, propsLike: noProps, calls: calls('component'), unsafeRenderConsts }
  for (const c of constants) bindComponentConst(c, propsLike, scope, renderValues)
  return { strict, ...vocabulary.component, propsLike, calls: calls('component') }
}

function bindComponentConst(
  c: ConstantInfo,
  propsLike: ReadonlySet<string>,
  scope: EvalContext,
  renderValues?: Map<ConstantInfo, ParsedExpr>,
): void {
  if (c.isModule || c.value === undefined || !hasStableRenderValue(c)) return
  if (propsLike.has(c.name) || c.isFunctionValue) return
  if (renderValues) {
    const candidate = renderConstCandidate(c, scope)
    if (candidate && evaluateRenderConst(c, c.value, scope, renderValues, candidate)) return
  }
  if (c.renderValue) {
    const literal = evaluateRenderLiteral(c.renderValue)
    if (literal) scope.bindings[c.name] = literal.value
    return
  }
  if (c.containsArrow && !functionsOnlyAsObjectMembers(c.value)) return
  const value = tryStaticEval(c.value, scope)
  if (value !== UNRESOLVED) scope.bindings[c.name] = value
}

/** Whether this node requires a statically evaluated template initializer. */
function needsRenderValue(node: ts.Node, scope: EvalContext): boolean {
  if (scope.templateIntrinsics && ts.isCallExpression(node) && objectValuesReduction(node)) return true
  if (ts.isVoidExpression(node)) return true
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { name, expression: receiver } = node.expression
    if ((name.text === 'map' || name.text === 'filter') && Array.isArray(evaluateNode(receiver, scope))) return true
  }
  return false
}

function renderConstRequirement(node: ts.Expression, scope: EvalContext): 'evaluate' | 'unavailable' | undefined {
  let needsEvaluation = false
  const visit = (child: ts.Node): true | undefined => {
    if (ts.isFunctionLike(child)) return
    if (scope.templateIntrinsics && ts.isCallExpression(child) && constructedDateCall(child)) return true
    needsEvaluation ||= needsRenderValue(child, scope)
    return ts.forEachChild(child, visit)
  }
  if (visit(node)) return 'unavailable'
  if (needsEvaluation) return 'evaluate'
}

function evaluateRenderConst(
  c: ConstantInfo, source: JsSourceText, scope: EvalContext, values: Map<ConstantInfo, ParsedExpr>,
  candidate: 'inspect' | 'unavailable',
): boolean {
  const node = parseExpression(source)
  if (!node) return false
  const requirement = candidate === 'unavailable' ? candidate : renderConstRequirement(node, scope)
  if (!requirement) return false
  const unsafeRenderReference = scope.unsafeRenderConsts?.get(c)
  if (unsafeRenderReference) {
    values.set(c, { kind: 'unsupported', raw: c.name, unsafeRenderReference,
      reason: `The render value of '${c.name}' can be mutated or observed by reference`,
    })
    return true
  }
  const value = evaluateNode(node, { ...scope, componentConst: true })
  const literal = toRenderLiteral(value)
  values.set(c, literal ?? {
    kind: 'unsupported', raw: c.name,
    reason: `The initializer of '${c.name}' has no provable static value`,
    ...(requirement === 'unavailable' && { unsafeRenderReference: 'unavailable' as const }),
  })
  if (literal) scope.bindings[c.name] = value
  return true
}

/** Attach values for server and CSR template emission. */
export function withComponentConstRenderValues(
  metadata: IRMetadata, source: ts.SourceFile, body: ts.Node | undefined, emitsTemplates = true,
): ConstantInfo[] {
  const resolve = localBindings(metadata)
  const vocabulary = seedVocabulary(metadata, resolve, true, emitsTemplates)
  if (!metadata.localConstants.some(c => renderConstCandidate(c, vocabulary.component))) return metadata.localConstants
  const bindings = moduleSeedBindings(metadata, true, vocabulary)
  let renderValues = new Map<ConstantInfo, ParsedExpr>()
  componentEvalScope(metadata, bindings, true, vocabulary, resolve, renderValues)
  const aggregates = new Map([...renderValues].filter(([, expr]) => expr.kind === 'array-literal' || expr.kind === 'object-literal'))
  if (body && aggregates.size) {
    const unsafe = unsafeRenderReferences(source, body, metadata.localConstants, aggregates, metadata.effects)
    if (unsafe.size) {
      renderValues = new Map()
      componentEvalScope(metadata, moduleSeedBindings(metadata, true, vocabulary), true, vocabulary, resolve, renderValues, unsafe)
    }
  }
  return metadata.localConstants.map(c => {
    const renderValue = renderValues.get(c)
    return renderValue ? { ...c, renderValue } : c
  })
}

function renderConstCandidate(
  c: ConstantInfo, scope: Pick<EvalContext, 'templateIntrinsics' | 'unboundImports'>,
): 'inspect' | 'unavailable' | undefined {
  if (c.isModule || !c.value || c.isFunctionValue || c.isJsx || c.isJsxFunction || c.systemConstructKind) return
  // The analyzer records lexical reads even when a callee has a builtin spelling.
  if (scope.templateIntrinsics && c.valueUses && scope.unboundImports) {
    for (const name of scope.unboundImports) {
      const uses = c.valueUses.get(name)
      if (uses && (uses.size > 1 || !uses.has('deferred'))) return 'unavailable'
    }
  }
  if (c.containsArrow || !c.parsed) return 'inspect'
  const names = freeIdentifiers(c.parsed)
  if (names === null || (scope.templateIntrinsics && (names.has('Date') || names.has('Object')))) return 'inspect'
}

/**
 * {@link EvalContext.calls} for an expression written in a given scope: the
 * called name is resolved from that scope, and the returned expression is
 * evaluated in the declaring scope's bindings, whose own calls resolve from
 * there. A function a template cannot inline, and one that calls itself,
 * have no static value.
 */
function scopedCallEvaluator(
  resolve: LocalBindingResolver,
  scopes: Readonly<Record<LocalScope, Record<string, EvalResult>>>,
  propsLike: ReadonlySet<string>,
  strict: boolean,
  vocabulary: Vocabulary,
): (from: LocalScope) => NonNullable<EvalContext['calls']> {
  const running = new Set<unknown>()
  const callsFrom = (from: LocalScope) => (name: string, onCallbackDefault?: EvalContext['onCallbackDefault']): EvalResult | typeof NOT_BOUND => {
    const binding = resolve(name, from)
    const call = localCall(binding)
    if (!binding || !call) return NOT_BOUND
    if (call.kind === 'refuse' || running.has(binding)) return UNRESOLVED
    running.add(binding)
    try {
      return tryStaticEval(stringifyParsedExpr(call.body), { strict, ...vocabulary[binding.scope], bindings: scopes[binding.scope], propsLike, calls: callsFrom(binding.scope), onCallbackDefault })
    } finally {
      running.delete(binding)
    }
  }
  return callsFrom
}

/**
 * One entry per prop for {@link extractSsrDefaults} (see its comment on the
 * two parameter forms): a static destructure default seeds its evaluated
 * value, any other prop seeds `null`.
 */
function addPropSsrDefaults(
  metadata: IRMetadata,
  propsLike: ReadonlySet<string>,
  out: Record<string, SsrDefault>,
): void {
  // A prop whose default reads an earlier prop (`{ off = false, on = !off }`,
  // #3531) and that the seed plan re-binds in-template: its value depends on
  // what the caller passed, so no static value is right, and a non-null seed
  // would read as caller-supplied to the template's own `on ?? !off`. A
  // computed default that reads no earlier prop (`{ b = 'abc'.length }`)
  // keeps its static value when it has one: that value is the default
  // itself, so the template's `b ?? <default>` yields the same.
  const plan = metadata.ssrSeedPlan ?? computeSsrSeedPlan(metadata)
  const readsEarlier = new Set(metadata.propsParams.filter(p => p.defaultParts).map(p => p.name))
  const templateDefaulted = new Set(
    plan.steps.filter(s => s.kind === 'derived' && s.origin === 'prop' && readsEarlier.has(s.name)).map(s => s.name),
  )
  for (const p of metadata.propsParams) {
    if (p.isRest) continue
    // `propName` is the CALLER-facing key (`$props->{propName}` in the Perl
    // consumer above) — for a renaming destructure (`{ n: count }`) that's
    // `n`, not the local binding `count` the template variable is keyed by.
    // `sourceName ?? name` is an identity for every un-aliased prop.
    const callerPropName = p.sourceName ?? p.name
    if (p.defaultValue !== undefined && !templateDefaulted.has(p.name)) {
      const value = tryStaticEval(p.defaultValue, { bindings: {}, propsLike })
      out[p.name] = { propName: callerPropName, value: resultToJsonable(value) }
    } else {
      // No destructure default — the template reads the prop as-is;
      // Perl's `//` operator decides what `undef` becomes. The entry
      // still matters so the template variable exists and consumers
      // can supply the propName even with no static fallback. It has no
      // `value` (`spec/js-undefined-value.md`, "Shared: the seed and the
      // default"): every runtime's seed reads a missing `value` as its
      // nil, as it read the `null` this used to write.
      out[p.name] = { propName: callerPropName }
    }
  }
}

function seedVocabulary(metadata: IRMetadata, resolve: LocalBindingResolver, extended: boolean, templateIntrinsics = true): Vocabulary {
  const imported = new Map((metadata.imports ?? []).filter(i => !i.isTypeOnly).flatMap(i =>
    i.specifiers.filter(s => !s.isTypeOnly).map(s => [s.alias ?? s.name, i.source] as const)))
  const scope = (from: LocalScope) => {
    const isGlobal = (name: string) => metadata.componentName !== name && !imported.has(name) && !resolve(name, from)
    return {
      extended,
      templateIntrinsics,
      globalMath: isGlobal('Math'),
      globalDate: isGlobal('Date'),
      globalObject: isGlobal('Object'),
      unboundImports: new Set([...imported].filter(([name, source]) => source.startsWith('.') && !resolve(name, from)).map(([name]) => name)),
    }
  }
  return { module: scope('module'), component: scope('component') }
}

function seedReader(plan: IRMetadata['ssrSeedPlan']) {
  const values = new Map<string, EvalResult>()
  for (const step of plan?.steps ?? []) {
    if (step.kind !== 'static') continue
    values.set(`${step.origin}:${step.name}`, step.encoding ? decodeUndefinedMembers(step.value) : step.value)
  }
  return (key: string, expression: string, ctx: EvalContext) =>
    values.has(key) ? values.get(key) : tryStaticEval(expression, ctx)
}

/** What {@link evaluateSeeds} resolved, by the name the template variable carries. */
export interface SeedEvaluation {
  /** Each signal getter's initial value ({@link UNRESOLVED} when it has none). */
  readonly signals: ReadonlyMap<string, EvalResult>
  /** Each memo's value ({@link UNRESOLVED} when it has none). */
  readonly memos: ReadonlyMap<string, EvalResult>
  /** Origin-prefixed declarations evaluated with the empty-array callback rule. */
  readonly emptyArrayCallbacks: ReadonlySet<string>
  readonly callbackDefaults: ReadonlySet<string>
}

/**
 * The static value of every component-scope signal and memo, in declaration
 * order: each value joins the bindings the next one reads (Counter's
 * `doubled = createMemo(() => count() * 2)`), and the module consts
 * evaluate first so a memo template-literal over them resolves to a concrete
 * string (#checkbox). Env signals and an elided async-factory getter have no
 * static value and are absent.
 *
 * Strict evaluation supplies the plan. Stash extraction reuses each planned
 * static value, including it in the environment for later declarations.
 */
export function evaluateSeeds(metadata: IRMetadata, { strict = false }: { strict?: boolean } = {}): SeedEvaluation {
  return evaluateSeedBindings(metadata, strict ? 'strict' : 'lenient')
}

/** Evaluate module constants in declaration order before component seeds read them. */
function moduleSeedBindings(metadata: IRMetadata, strict: boolean, vocabulary: Vocabulary): Record<string, EvalResult> {
  const propsLike = new Set<string>()
  if (metadata.propsObjectName) propsLike.add(metadata.propsObjectName)
  for (const p of metadata.propsParams) propsLike.add(p.name)

  const bindings: Record<string, EvalResult> = {}
  // (#checkbox) Seed module-scope constants so a memo template-literal that
  // references them resolves to a concrete string. Checkbox's `classes` memo
  // interpolates `baseClasses` / `focusClasses` / `errorClasses` (pure string
  // consts) and `stateClasses` (`[...].join(' ')`). Without these in scope the
  // memo evaluates to `null` and the SSR `class="..."` renders empty, diverging
  // from Hono. Only module-scope consts are seeded (component-scope locals can
  // depend on signals/props and are evaluated lazily elsewhere).
  for (const c of metadata.localConstants ?? []) {
    if (!c.isModule || c.value === undefined) continue
    if (!hasStableRenderValue(c)) continue
    if (c.name in bindings) continue
    const v = tryStaticEval(c.value, { strict, ...vocabulary.module, bindings, propsLike })
    if (v !== UNRESOLVED) bindings[c.name] = v
    else seedExpandedArray(c, bindings)
  }
  return bindings
}

function evaluateSeedBindings(metadata: IRMetadata, mode: 'strict' | 'lenient' | 'stash'): SeedEvaluation {
  const strict = mode === 'strict'
  const resolve = localBindings({ ...metadata, localConstants: metadata.localConstants ?? [] })
  const vocabulary = seedVocabulary(metadata, resolve, mode !== 'stash')
  const bindings = moduleSeedBindings(metadata, strict, vocabulary)
  // Signals and memos read the names their component scope binds (#3721).
  const scope = componentEvalScope(metadata, bindings, strict, vocabulary, resolve)
  const readSeed = seedReader(mode === 'stash' ? metadata.ssrSeedPlan : undefined)
  const emptyArrayCallbacks = new Set<string>()
  const callbackDefaults = new Set<string>()
  const evaluate = (key: string, expression: string, memoComputation = false) => readSeed(key, expression, {
    ...scope, bindings, memoComputation,
    onEmptyArrayCallback: () => { emptyArrayCallbacks.add(key) },
    onCallbackDefault: () => { callbackDefaults.add(key) },
  })
  const signals = new Map<string, EvalResult>()
  for (const sig of metadata.signals) {
    if (!sig.getter || sig.isModule || sig.envReader || isElidedFactoryGetter(sig)) continue
    const key = `signal:${sig.getter}`
    const value = evaluate(key, sig.initialValue)
    signals.set(sig.getter, value)
    bindings[sig.getter] = value
  }
  const memos = new Map<string, EvalResult>()
  for (const memo of metadata.memos) {
    if (memo.isModule) continue
    const key = `memo:${memo.name}`
    const value = evaluate(key, memo.computation, true)
    memos.set(memo.name, value)
    bindings[memo.name] = value
  }
  return { signals, memos, emptyArrayCallbacks, callbackDefaults }
}

/**
 * Extract a JSON-encodable defaults map for the SSR stash. Static signal and
 * memo entries use their plan value. Lenient evaluation supplies prop defaults,
 * derived pre-seeds and the declaration seeds of unread bindings.
 *
 * The result keys are the template variables the generated SSR
 * template references — every destructured prop parameter plus every
 * signal getter and memo name. Returns `undefined` when the component
 * exposes no template variables (no props, no signals, no memos).
 */
export function extractSsrDefaults(metadata: IRMetadata): Record<string, SsrDefault> | undefined {
  const out: Record<string, SsrDefault> = {}

  const propsLike = new Set<string>()
  if (metadata.propsObjectName) propsLike.add(metadata.propsObjectName)
  for (const p of metadata.propsParams) propsLike.add(p.name)

  // Prop entries. Both parameter forms need one entry per prop:
  //   - Destructured form (`function Foo({ variant = 'default' })`):
  //     each `propsParam` is a template-stash variable; a literal
  //     destructure default becomes the static fallback value.
  //   - Bare-props form (`function Foo(props: Props)`): template-stash
  //     adapters flatten `props.X` to the same bare scalar (`$X` — see
  //     the Mojo emitter's `member()`), NOT a `$props->{X}` hash read,
  //     so an unseeded prop the caller forgets to pass is a strict-mode
  //     compile error, not a soft `undef` (#2126). A BODY-destructured
  //     default (`const { label = 'none' } = props`, #2943) reaches this
  //     same `p.defaultValue` too — the analyzer overlays it onto
  //     `propsParams` at the binding's own declaration (`collectConstant`,
  //     `analyzer.ts`) — so it needs no separate branch here: any prop
  //     with a static default, from either destructuring form, seeds the
  //     evaluated value; one with none seeds `null` (→ undef; the
  //     template-side `// …` recompute supplies the real default, and a
  //     caller-passed prop wins via `propName`).
  addPropSsrDefaults(metadata, propsLike, out)
  // Rest-props bag (`...props`) — tracked separately from `propsParams`
  // by the analyzer. Default to an empty plain hash so adapters can
  // forward it through `spreadAttrs` without a nullability check.
  if (metadata.restPropsName) {
    out[metadata.restPropsName] = { isRestProps: true, value: {} }
  }

  // Signal initial values, in declaration order, as `evaluateSeeds` resolved
  // them (each one joins the bindings the next signal / memo reads).
  const seeds = evaluateSeedBindings(metadata, 'stash')
  // Component-scope const locals, for the transitive prop-reference
  // resolution both `referencesOwnProp` calls below and the bare-props
  // safety net (further down) use — computed once so every caller shares
  // the same table.
  const localConsts = localConstValuesByName(metadata)

  for (const sig of metadata.signals) {
    if (!sig.getter || sig.isModule) continue
    // Env signals (#2057) have no static SSR default — their value is the
    // request-scoped reader, seeded by the adapter's env-signal binding, not a
    // baked initial value.
    if (sig.envReader) continue
    // An elided async-factory value (#3245): `getter` holds a synthesized
    // internal name that no expression in the source ever references.
    // Seeding it here would leak that compiler-internal name into every
    // template-stash backend's manifest (and, transitively, the Perl/etc.
    // stash) for a binding nothing reads. See `isElidedFactoryGetter`'s
    // docstring for the full rationale — a plain `createSignal`
    // getter-elided form is unaffected, a pre-existing, separate question
    // this issue doesn't cover.
    if (isElidedFactoryGetter(sig)) continue
    const value = seeds.signals.get(sig.getter)
    // Self-derivation collision (#2669): a signal whose getter shares its
    // name with the prop its OWN initializer derives from
    // (`const [label] = createSignal(props.label ?? 'Default')`) gets a
    // template-stash variable that the emitted template both READS (as the
    // raw caller prop) and OVERWRITES (with the derived signal value) under
    // that SAME name — see the Mojo/Jinja/etc. emitter's `{% set label =
    // (label if label is defined else 'Default') %}`. Seeding the stash
    // with the DERIVED value here would either permanently lock out a
    // caller-supplied prop (idempotent derivations like `?? 'Default'` hide
    // this — a caller's real value can never win) or double-apply a
    // non-idempotent derivation (`(props.count ?? 1) * 2` seeded with the
    // evaluated `2` re-derives to `2 * 2 = 4`). The correct seed is the RAW
    // prop, so the entry must be a PROP entry (`propName` set, `value:
    // null`) instead of a plain signal-value entry — the template's own
    // `?? <default>` / `is not none` guard performs the real derivation,
    // exactly like the bare-props safety net below.
    //
    // NOT self-derived (the initializer references a DIFFERENT prop, or no
    // prop at all) keeps today's behavior: the signal's evaluated value
    // wins its own entry. Literal-seeded getters that originally shared
    // a bare prop's name have already been separated during analysis;
    // their internal signal entry cannot overwrite the raw prop entry.
    //
    // Invariant this establishes (relied on by every template-stash
    // conformance harness's seeding loops — see `test-render.ts`): a
    // signal/memo entry carries `propName` IF AND ONLY IF it went through
    // this collision path. An ordinary signal/memo entry never has
    // `propName` — that's exclusively how a harness (or a production
    // manifest consumer) can tell "this local's stash seed must come from
    // the caller-facing prop, not the local's own evaluated value" apart
    // from "this is an internal signal/memo the caller cannot override".
    if (metadata.propsObjectName !== null && referencesOwnProp(sig.initialValue, metadata.propsObjectName, sig.getter, localConsts)) {
      // Pass 1 above already wrote the prop entry when the prop is
      // *declared* on the props type — leave it as-is. An undeclared
      // (untyped / inline-typed) prop has no pass-1 entry yet; create it
      // here so the collision is still resolved for that shape.
      if (!(sig.getter in out)) {
        out[sig.getter] = { propName: sig.getter, value: null }
      }
    } else {
      out[sig.getter] = { value: resultToJsonable(value) }
    }
    // `evaluateSeeds` binds the EVALUATED value regardless of which stash
    // seed the entry above ended up with — a later memo referencing this
    // getter (`createMemo(() => label() + '!')`) must keep resolving
    // through the chain exactly as before; only the manifest's own seed
    // choice changes, not the static-eval semantics.

    // #2924 (SSR half): a bare reference to the SETTER (`<Display
    // update={setCount} />`) can reach a template-stash adapter's own
    // rendered template text the same way a bare getter reference does
    // (`bf->render_child('display', update => $setCount, ...)`) — Mojo's
    // `Mojo::Template->new(vars => 1)` only declares `my $x` for stash
    // keys it's actually given, so an unseeded setter aborts the render
    // with Perl's strict-mode "Global symbol requires explicit package
    // name". Mirrors Hono's own unconditional SSR shim for every signal's
    // setter (`const setCount: (...) => void = () => {}`, emitted next to
    // the getter's `const count = () => 5` regardless of where either is
    // referenced) — seeded here the same unconditional way, since the
    // value is never read or invoked during SSR (only forwarded through
    // `render_child`), just needs to EXIST in the stash.
    if (sig.setter && !(sig.setter in out)) {
      out[sig.setter] = { value: null }
    }
  }

  for (const memo of metadata.memos) {
    if (memo.isModule) continue
    const value = seeds.memos.get(memo.name)
    // Same self-derivation collision as signals above, for a memo whose
    // computation derives from a same-named prop
    // (`createMemo(() => (props.label ?? 'Default') + n())`). See the
    // signal loop's comment for the full mechanism and the `propName`
    // invariant this relies on.
    if (metadata.propsObjectName !== null && referencesOwnProp(memo.computation, metadata.propsObjectName, memo.name, localConsts)) {
      if (!(memo.name in out)) {
        out[memo.name] = { propName: memo.name, value: null }
      }
    } else {
      out[memo.name] = { value: resultToJsonable(value) }
    }
  }

  // #2813: a bare local-const alias of a signal/memo getter
  // (`const items__alias = items`) is a DIFFERENT identifier from the
  // getter it aliases, but a template-stash adapter's `.map()` loop over
  // `items__alias()` looks up the stash entry BY THAT NAME — which the
  // loops above never create, since they only seed the getter's own
  // name. Reuses `resolveGetterAliases` (the same alias-hop walker
  // #2778's CSR-template fix introduced) rather than a third alias-hop
  // walker: every alias of a getter seeded above gets the SAME entry
  // under its own name, so the stash has both `items` and `items__alias`
  // pointing at one value. Env-signal getters are excluded from the
  // getter-name set (they're never given an `out` entry above — an
  // adapter's own env-signal binding seeds them instead).
  //
  // #2924 review follow-up: a local-const alias of a signal SETTER
  // (`const alias = setCount`) needs the identical treatment — the setter
  // loop above now seeds `out[sig.setter]` unconditionally, but
  // `collectAliasableGetterNames` only ever returns GETTER/memo names
  // (it's also the Go adapter's own `rootFieldRef` eligibility set, which
  // has no notion of a setter alias, so widening it there would be the
  // wrong fix). Union in the setter names locally instead, mirroring how
  // the CSR side's own `substitutions.has(n)` predicate already covers
  // both without any special-casing (`csr-substitute.ts`'s
  // `buildSignalMemoEnv`, since this PR's setter entries land in the same
  // `substitutions` map as getters).
  {
    const getterNames = collectAliasableGetterNames(metadata.signals, metadata.memos)
    for (const sig of metadata.signals) {
      if (sig.setter && !sig.isModule && !sig.envReader) getterNames.add(sig.setter)
    }
    for (const [alias, origin] of resolveGetterAliases(metadata.localConstants ?? [], (n) => getterNames.has(n))) {
      if (alias in out) continue
      out[alias] = out[origin]
    }
  }

  // #2788: a bare-props-form component (`function Foo(props: Props)`)
  // whose BODY destructures a prop under a different local name
  // (`const { children: kids } = props`) has no `ParamInfo.sourceName` to
  // key off above — `propsParams` here comes from the TYPE annotation
  // (`extractPropsFromTypeMembers`), which has no notion of a body-level
  // rename. `resolveBodyDestructuredPropAliases` recognizes such a
  // destructuring statement's `localConstants` shape; seeding the LOCAL
  // name too (alongside the caller-facing key already seeded above) is
  // enough to fix what a template-stash adapter's compiled output
  // actually reads (`v[:kids]` / `$kids`). Without this, a stash-based
  // adapter reading the renamed local sees an undefined/nil value instead
  // of the prop — fatal under Perl strict mode (Mojolicious), a
  // nonexistent Go struct field, or (on an adapter whose runtime
  // tolerates a missing key) a silent wrong render the moment a caller
  // actually supplies a value. Parameter-destructuring aliases (`{ n:
  // count }`) need no such entry — `sourceName`/`name` already handle
  // that shape via `callerPropName` above.
  for (const [local, callerKey] of resolveBodyDestructuredPropAliases(metadata.localConstants ?? [], metadata.propsObjectName)) {
    if (local in out) continue
    const origin = out[callerKey]
    if (origin) out[local] = origin
  }

  // Bare-props-arg safety net: the prop block above covers every prop
  // *declared* on the props type, but `propsParams` can miss props read
  // through an untyped / inline-typed `props` object. A signal / memo
  // initializer's `props.X` read is lowered by template-stash adapters
  // to a *bare scalar* recompute (`my $count = ($initial // 0)`, the
  // #1297 prop-derived seeding), and that bare `$initial` has to exist
  // in the stash or Perl's strict mode aborts the render with `Global
  // symbol "$initial" requires explicit package name` — so also seed
  // every prop a signal / memo initializer references. Value is `null`
  // (→ undef): the recompute's own `?? <literal>` supplies the real
  // fallback, and a caller-passed prop still wins via `propName`.
  if (metadata.propsObjectName !== null) {
    const referenced = new Set<string>()
    for (const sig of metadata.signals) {
      if (!sig.getter || sig.isModule || sig.envReader) continue
      collectPropRefsTransitive(sig.initialValue, metadata.propsObjectName, localConsts, referenced)
    }
    for (const memo of metadata.memos) {
      if (memo.isModule) continue
      collectPropRefsTransitive(memo.computation, metadata.propsObjectName, localConsts, referenced)
    }
    for (const name of referenced) {
      // Don't clobber a signal / memo (or already-seeded prop) of the same
      // name — those carry a resolved value the recompute relies on.
      if (name in out) continue
      out[name] = { propName: name, value: null }
    }
  }

  return Object.keys(out).length === 0 ? undefined : encodeSeedValues(out)
}

/**
 * Each entry's `value` through {@link encodeUndefinedMembers}, in place.
 * A getter alias shares its origin's entry object, so each distinct entry
 * is encoded exactly once: encoding twice would escape the first pass's
 * sentinels and `$`-prefixed keys again.
 */
function encodeSeedValues(out: Record<string, SsrDefault>): Record<string, SsrDefault> {
  for (const d of new Set(Object.values(out))) {
    if ('value' in d) d.value = encodeUndefinedMembers(d.value)
  }
  return out
}

/**
 * The manifest's spelling of JS `undefined` inside a seed value: the
 * one-key sentinel the golden vectors use (`spec/js-undefined-value.md`,
 * "JSON encoding for vectors"). JSON has no `undefined`, and dropping it
 * would turn an array element into `null` and a present member into a
 * missing key.
 */
export const UNDEFINED_SENTINEL: Readonly<{ $undef: true }> = Object.freeze({ $undef: true })

/**
 * `v` with each `undefined` array element and object member replaced by
 * {@link UNDEFINED_SENTINEL}, as a new tree; a top-level `undefined` stays
 * itself (the entry then has no `value`, which every seed reads as its
 * undefined value). So that seed data shaped like the sentinel stays data,
 * every object key that begins with `$` gets one more `$` (`$undef` to
 * `$$undef`, `$$x` to `$$$x`): the only object left with the single key
 * `$undef` is the sentinel, and {@link decodeUndefinedMembers} inverts the
 * encoding exactly.
 */
export function encodeUndefinedMembers(v: unknown): unknown {
  const member = (x: unknown): unknown => (x === undefined ? { ...UNDEFINED_SENTINEL } : encodeUndefinedMembers(x))
  if (Array.isArray(v)) return v.map(member)
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, x]) => [k.startsWith('$') ? `$${k}` : k, member(x)]),
    )
  }
  return v
}

/**
 * {@link encodeUndefinedMembers} inverted: each sentinel (an object whose
 * only key is `$undef`, holding `true`) becomes `undefined` again, and each
 * key that begins with `$$` loses one leading `$`.
 */
export function decodeUndefinedMembers(v: unknown): unknown {
  if (isUndefinedSentinel(v)) return undefined
  if (Array.isArray(v)) return v.map(decodeUndefinedMembers)
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, x]) => [k.startsWith('$$') ? k.slice(1) : k, decodeUndefinedMembers(x)]),
    )
  }
  return v
}

function isUndefinedSentinel(v: unknown): boolean {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
  const keys = Object.keys(v)
  return keys.length === 1 && keys[0] === '$undef' && (v as { $undef: unknown }).$undef === true
}

/**
 * Component-scope (non-module) `const` locals, by name → value source text.
 * `referencesOwnProp` and `collectPropRefsTransitive` (below) use this to
 * see PAST one hop of pure indirection between a prop read and the
 * signal/memo that derives from it — `const mid = props.label;
 * createSignal(mid ?? 'Default')` (#2685 review, one hop past #2669's
 * direct-access-only detection). Module-scope consts are excluded: a
 * MODULE const's value is fixed at compile time and isn't a `props.X` read
 * (a module const referencing `props` isn't legal JS — `props` is a
 * function parameter), so it can never contribute a prop reference here.
 */
export function localConstValuesByName(metadata: Pick<IRMetadata, 'localConstants'>): ReadonlyMap<string, string> {
  const out = new Map<string, string>()
  for (const c of metadata.localConstants ?? []) {
    if (c.isModule || c.value === undefined) continue
    out.set(c.name, c.value)
  }
  return out
}

/**
 * Does `expr` (a signal initializer or memo computation) read
 * `propsObjectName.<name>` where `name` is that SAME signal's getter / that
 * SAME memo's name — directly, or through a chain of component-scope
 * `const` locals? This is the #2669 self-derivation test (widened by
 * #2685 review to see through indirection): reuses `collectPropRefsTransitive`
 * (never a bespoke walker — see the CLAUDE.md rule this file already
 * follows for `props.X` collection) and just checks membership of the one
 * name we care about.
 *
 * Also the analyzer's test for which same-named signal/memo keeps sharing
 * the prop's template variable (`separateSignalPropBindings`): a binding
 * this answers `false` for is renamed before IR is built, and so is one it
 * answers `true` for when its seed is anything but the prop or its `??`
 * fallback to literal data, or the component also reads the raw prop
 * elsewhere.
 * A renamed binding no longer matches here, so the two callers cannot
 * disagree about which collisions stay collapsed.
 */
export function referencesOwnProp(
  expr: string | undefined,
  propsObjectName: string,
  name: string,
  localConsts: ReadonlyMap<string, string>,
): boolean {
  const referenced = new Set<string>()
  collectPropRefsTransitive(expr, propsObjectName, localConsts, referenced)
  return referenced.has(name)
}

/**
 * Collect the first-level property name of every `propsObjectName.X` access
 * within `expr` (e.g. `props.initial ?? 0` → `initial`). Used to seed the
 * stash vars a template-stash adapter's bare-scalar signal/memo recompute
 * references. A deeper chain (`props.a.b`) still contributes its *base*
 * prop `a`: adapters lower that to `$a->{b}`, so the bare `$a` needs
 * seeding just the same — the walk stops at the first
 * `propsObjectName.<name>` match and collects `a` (not `b`).
 *
 * Direct-access only — does NOT look through a component-scope `const`
 * that itself reads `propsObjectName.X`. Callers that need to see past
 * that indirection use `collectPropRefsTransitive` below, which wraps this
 * function rather than duplicating its walk.
 */
function collectPropRefs(
  expr: string | undefined,
  propsObjectName: string,
  out: Set<string>,
): void {
  if (!expr || !expr.trim()) return
  const node = parseExpression(expr)
  if (!node) return
  const visit = (n: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === propsObjectName &&
      ts.isIdentifier(n.name)
    ) {
      // `propsObjectName.<name>` — collect <name> and stop. For a deeper
      // chain (`props.a.b`) this node is the inner `props.a`, so we collect
      // the base prop `a` (which lowers to `$a->{b}`); the outer `.b`
      // access has no further `props.` reference to find.
      out.add(n.name.text)
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
}

/**
 * `collectPropRefs`, widened to look THROUGH component-scope `const`
 * locals (#2685 review): a signal/memo initializer often reads a prop one
 * hop removed — `const mid = props.label; createSignal(mid ?? 'Default')`
 * — rather than `propsObjectName.X` directly. Runs the existing
 * direct-access walk over `expr` first (unchanged behavior for the common
 * case), then finds every VALUE-POSITION identifier `expr` references
 * (via the analyzer's `extractFreeIdentifiersFromNode` — never a bespoke
 * identifier scan, so a property-access tail like `foo.mid` or an
 * object-literal key like `{ mid: 1 }` is correctly NOT mistaken for a
 * read of a local named `mid`) and, for each one that names a local
 * const, recurses into THAT const's own value expression the same way.
 *
 * `visited` guards re-entering the same const twice — both for the
 * (source-impossible, since JS TDZ forbids a const referencing itself)
 * pathological-cycle case, and for the ordinary diamond case (two
 * branches of `expr` both reading the same local) so it isn't walked
 * twice. Fresh per top-level call via the default parameter, so unrelated
 * calls for different signals/memos don't share state.
 */
function collectPropRefsTransitive(
  expr: string | undefined,
  propsObjectName: string,
  localConsts: ReadonlyMap<string, string>,
  out: Set<string>,
  visited: Set<string> = new Set(),
): void {
  if (!expr || !expr.trim()) return
  collectPropRefs(expr, propsObjectName, out)
  const node = parseExpression(expr)
  if (!node) return
  for (const id of extractFreeIdentifiersFromNode(node)) {
    if (visited.has(id)) continue
    const constValue = localConsts.get(id)
    if (constValue === undefined) continue
    visited.add(id)
    collectPropRefsTransitive(constValue, propsObjectName, localConsts, out, visited)
  }
}

function resultToJsonable(v: EvalResult): unknown {
  if (v === UNRESOLVED) return null
  if (v === undefined) return null
  if (holdsFunctionMember(v)) return null
  return v
}

/** Whether an object member is a function (`get: () => …`, `get: function () {…}`, `get() {…}`) whose body is never run here. */
function isFunctionMember(prop: ts.ObjectLiteralElementLike): boolean {
  if (ts.isMethodDeclaration(prop)) return true
  if (!ts.isPropertyAssignment(prop)) return false
  return isStoredFunction(prop.initializer)
}

function isStoredFunction(expression: ts.Expression): boolean {
  let init = expression
  while (ts.isParenthesizedExpression(init) || ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression
  return ts.isArrowFunction(init) || ts.isFunctionExpression(init)
}

/**
 * A plain object's own member by key: `undefined` when absent (JS reads it
 * so), {@link UNRESOLVED} for a function member, whose value is the function
 * and not anything a template holds.
 */
function ownMember(base: object, key: string, strict = false): EvalResult {
  if (!Object.prototype.hasOwnProperty.call(base, key)) return strict && key in base ? UNRESOLVED : undefined
  const member = (base as Record<string, unknown>)[key]
  return member === FUNCTION_MEMBER ? UNRESOLVED : member
}

/**
 * Whether JS would turn `v` into a primitive (`${v}`, `v + ''`, `v == 1`,
 * `[v].join()`) without running anything this evaluator cannot: a value that
 * holds a function member, or names a coercion hook (`toString`, `valueOf`,
 * `Symbol.toPrimitive`) of its own, has no static primitive. Native coercion
 * of such an object would throw (an opaque member is not callable) or run a
 * method the evaluator never models, so every coercion site asks first.
 */
function coercible(v: unknown): boolean {
  if (v === FUNCTION_MEMBER || v === UNRESOLVED) return false
  if (Array.isArray(v)) return v.every(coercible)
  if (v === null || typeof v !== 'object') return true
  if (Object.getPrototypeOf(v) !== Object.prototype) return false
  if (Object.prototype.hasOwnProperty.call(v, 'toString') || Object.prototype.hasOwnProperty.call(v, 'valueOf')) return false
  return !holdsFunctionMember(v) && !holdsUnresolved(v)
}

/** An evaluated value a template span or `+` operand can read as a primitive. */
function isCoercedValue(v: EvalResult): boolean {
  return v !== UNRESOLVED && coercible(v)
}

/** An evaluated value that names a member of a plain object or array (`o[k]`). */
function isIndexKey(key: EvalResult): boolean {
  return key !== UNRESOLVED && key !== undefined && key !== null && coercible(key)
}

/**
 * Whether both operands of a binary operator evaluated, and, for every
 * operator but the strict comparisons (which compare identity), can be read
 * as primitives.
 */
function operandsReadable(op: ts.SyntaxKind, l: EvalResult, r: EvalResult): boolean {
  if (l === UNRESOLVED || r === UNRESOLVED) return false
  if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsEqualsToken) return true
  return coercible(l) && coercible(r)
}

/** `recv.join(sep)` over an evaluated array, unresolved when an element has no primitive. */
function joinElements(recv: unknown[], sep: string, node: ts.CallExpression, ctx: EvalContext): EvalResult {
  // JavaScript evaluates even surplus arguments, which may mutate the receiver.
  if (ctx.strict && node.arguments.slice(1).some(arg => holdsUnresolved(evaluateNode(arg, ctx)))) return UNRESOLVED
  return joinResolvedArray(recv, sep) ?? UNRESOLVED
}

/** JS join for proven elements, including the string spelling of booleans. */
export function joinResolvedArray(array: unknown[], separator: string): string | undefined {
  return coercible(array) ? array.join(separator) : undefined
}

function holdsMarker(value: unknown, marker: symbol): boolean {
  if (value === marker) return true
  return value !== null && typeof value === 'object' && Object.values(value).some(member => holdsMarker(member, marker))
}

function holdsFunctionMember(value: unknown): boolean {
  return holdsMarker(value, FUNCTION_MEMBER)
}

export function holdsUnresolved(value: unknown): boolean {
  return holdsMarker(value, UNRESOLVED)
}

/**
 * Whether every function in a const's initializer is an object member (see
 * {@link FUNCTION_MEMBER}): evaluating the initializer never runs one, so a
 * const that holds an arrow only as such a member still has a static value.
 * A function anywhere else (`cond ? () => a : b`, a callback argument) is
 * not one this evaluator models.
 */
function functionsOnlyAsObjectMembers(value: string): boolean {
  const root = parseExpression(value)
  if (!root) return false
  // `forEachChild` stops at the first truthy result, so a child that fails
  // the check answers `true` to stop the walk.
  const visit = (node: ts.Node): boolean => {
    if (ts.isObjectLiteralExpression(node)) {
      return node.properties.every(p => isFunctionMember(p) || (ts.isPropertyAssignment(p) && visit(p.initializer)))
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) return false
    return !ts.forEachChild(node, n => !visit(n))
  }
  return visit(root)
}

function tryStaticEval(expr: string, ctx: EvalContext): EvalResult {
  if (!expr || !expr.trim()) return null
  const node = parseExpression(expr)
  if (!node) return UNRESOLVED
  if (ctx.memoComputation) {
    const root = unwrapJsxTransparent(node)
    if (ts.isArrowFunction(root)) return evalArrow(root, ctx)
    return evaluateNode(root, { ...ctx, memoComputation: false })
  }
  return evaluateNode(node, ctx)
}

/**
 * Bind a module array const whose source text spreads another const
 * (`[...BASE, 'z']`) to the elements Phase 1 expanded in its parsed tree
 * (`expandModuleArraySpreads`, #3979), when they are all literal.
 */
function seedExpandedArray(c: ConstantInfo, bindings: Record<string, EvalResult>): void {
  if (c.parsed?.kind !== 'array-literal') return
  const resolved = evaluateStaticLiteral(c.parsed)
  if (resolved) bindings[c.name] = resolved.value
}

/**
 * Evaluate a block-body's statements for its returned value. Handles
 * `const` declarations (bound into `ctx.bindings`, which mutate in
 * place so later statements and nested branches see them; an unresolved
 * or destructured one is bound to UNRESOLVED, so it shadows), `return`
 * statements, and `if (cond) …` guards whose condition is statically
 * resolvable — the early-return-on-default-state shape of
 * an `@client`-annotated memo (`const key = sortKey(); if (!key)
 * return payments; … sort …`). A resolvable-but-falsy guard continues
 * to the next statement (`NO_RETURN` from the skipped branch); an
 * unresolvable condition or any other statement kind bails to
 * `UNRESOLVED`. #1897 (data-table's `sortedData`).
 */
function evalStatementsForReturn(
  statements: readonly ts.Statement[],
  ctx: EvalContext,
  enclosing: ReadonlyArray<Record<string, EvalResult>> = [],
): EvalResult | typeof NO_RETURN {
  shadowBlockScoped(statements, ctx.bindings)
  const scopes = [...enclosing, ctx.bindings]
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      bindLocals(stmt, ctx, scopes)
    } else if (ts.isReturnStatement(stmt)) {
      return stmt.expression ? evaluateNode(stmt.expression, ctx) : UNRESOLVED
    } else if (ts.isIfStatement(stmt)) {
      const cond = evaluateNode(stmt.expression, ctx)
      if (cond === UNRESOLVED) return UNRESOLVED
      const branch = cond ? stmt.thenStatement : stmt.elseStatement
      if (branch) {
        // The branch is a block of its own: what it declares ends with it.
        const inner: EvalContext = { ...ctx, bindings: { ...ctx.bindings } }
        const taken = evalStatementsForReturn(ts.isBlock(branch) ? branch.statements : [branch], inner, scopes)
        if (taken !== NO_RETURN) return taken
      }
      // Guard not taken (or its branch fell through) — continue.
    } else {
      // Any other statement (loop, side-effecting call) — bail.
      return UNRESOLVED
    }
  }
  return NO_RETURN
}

/**
 * Bind each name `stmt` declares to its initializer's value. A local
 * shadows the name it declares, resolved or not: bound to UNRESOLVED (a
 * destructured one always is), a `return` / guard reading it surfaces
 * UNRESOLVED instead of an outer binding of that name (`const label =
 * o.kind; return label` beside a module `label`). A `let` / `const` lives in
 * the block `ctx` evaluates; a `var` in the function, so it is bound in
 * every enclosing block of it too (`scopes`, outermost first).
 */
function bindLocals(stmt: ts.VariableStatement, ctx: EvalContext, scopes: ReadonlyArray<Record<string, EvalResult>>): void {
  const isVar = (stmt.declarationList.flags & ts.NodeFlags.BlockScoped) === 0
  for (const d of stmt.declarationList.declarations) {
    // `var v` alone assigns nothing: `v` keeps its hoisted `undefined`, or
    // the value an earlier `var v = …` gave it.
    if (isVar && !d.initializer) continue
    const v = ts.isIdentifier(d.name) && d.initializer ? evaluateNode(d.initializer, ctx) : UNRESOLVED
    for (const name of bindingNames(d.name)) {
      ctx.bindings[name] = v
      if (isVar) for (const scope of scopes) scope[name] = v
    }
  }
}

/**
 * Bind the names the `let` / `const` statements directly in `statements`
 * declare to UNRESOLVED: such a name is in scope for its whole block, before
 * its declaration too (where reading it throws), so no outer name of it
 * shows through.
 */
function shadowBlockScoped(statements: readonly ts.Statement[], bindings: Record<string, EvalResult>): void {
  for (const stmt of statements) {
    if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.BlockScoped)) continue
    for (const d of stmt.declarationList.declarations) for (const name of bindingNames(d.name)) bindings[name] = UNRESOLVED
  }
}

/**
 * The bindings a function body starts with: `outer`'s, and each name its
 * `var` statements declare, hoisted to `undefined` (`hoistedVarNames`).
 */
function functionBodyBindings(outer: Record<string, EvalResult>, statements: readonly ts.Statement[]): Record<string, EvalResult> {
  const bindings: Record<string, EvalResult> = { ...outer }
  for (const name of hoistedVarNames(statements)) bindings[name] = undefined
  return bindings
}

/**
 * The names the `var` declarations of a function body declare, in any
 * statement (`if` branches, loops and their heads, `switch`, `try` /
 * `catch`, bare blocks), but not inside a nested function or class, whose
 * `var`s are its own.
 */
function hoistedVarNames(statements: readonly ts.Statement[]): string[] {
  const names: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.BlockScoped) === 0) {
      for (const d of node.declarations) names.push(...bindingNames(d.name))
    }
    ts.forEachChild(node, visit)
  }
  statements.forEach(visit)
  return names
}

/** The names a declaration binds, through destructuring patterns. */
function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text]
  const names: string[] = []
  for (const element of name.elements) if (!ts.isOmittedExpression(element)) names.push(...bindingNames(element.name))
  return names
}

function parseExpression(expr: string): ts.Expression | null {
  // Wrap in parens so a leading `{}` parses as an object literal rather
  // than an empty block statement. Parent nodes ARE set (unlike a bare
  // parse) so `collectPropRefsTransitive` can call the analyzer's
  // `extractFreeIdentifiersFromNode` — which needs `.parent` to tell a
  // value-position identifier from a property-access tail / object-literal
  // key / parameter name — on the result.
  const sf = ts.createSourceFile(
    '__ssr_default__.ts',
    `(${expr})`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isExpressionStatement(stmt)) return null
  const inner = ts.isParenthesizedExpression(stmt.expression)
    ? stmt.expression.expression
    : stmt.expression
  return inner
}

/**
 * What a zero-argument call of a bound name returns: a function's result
 * (`ctx.calls`, #3721), or a binding's value, which resolves the signal
 * getter pattern (`count() * 2` in a memo). `NOT_BOUND` for any other call.
 */
function zeroArgCallResult(node: ts.CallExpression, ctx: EvalContext): EvalResult | typeof NOT_BOUND {
  if (node.arguments.length > 0 || !ts.isIdentifier(node.expression)) return NOT_BOUND
  const name = node.expression.text
  if (ctx.strict && ctx.bindings[name] === UNRESOLVED) return UNRESOLVED
  const called = ctx.calls ? ctx.calls(name, ctx.onCallbackDefault) : NOT_BOUND
  if (called !== NOT_BOUND) return called
  return name in ctx.bindings ? ctx.bindings[name] : NOT_BOUND
}

function unboundRead(ctx: EvalContext): typeof UNRESOLVED | undefined {
  return ctx.strict ? UNRESOLVED : undefined
}

/**
 * `<base>.<name>`: `undefined` for a read off an unbound or `undefined` base
 * (`props.X`, a chain of them), `.length` of a resolved array or string, and a
 * member of a resolved plain object.
 */
function evalPropertyAccess(node: ts.PropertyAccessExpression, ctx: EvalContext): EvalResult {
  const baseResult = evaluateNode(node.expression, ctx)
  // `props.X` / `props?.X` — read of a binding we know nothing about, so
  // resolve to `undefined`. Chained access (`a.b.c`) collapses the same way
  // because the base read is already undefined.
  if (baseResult === undefined) return unboundRead(ctx)
  // `.length` of a resolved array or string is the length JS reads: this
  // evaluator runs in JS, so a string counts UTF-16 code units as the
  // reference render does (#3953).
  if (node.name.text === 'length' && (Array.isArray(baseResult) || typeof baseResult === 'string')) {
    return baseResult.length
  }
  if (baseResult === UNRESOLVED || baseResult === null || typeof baseResult !== 'object') {
    return UNRESOLVED
  }
  // Own-property reads are only faithful for a plain object. An array (or
  // any other non-plain object) exposes prototype members (`.map`,
  // `.length`) that `hasOwnProperty` would wrongly resolve to `undefined`
  // instead of the real function/value (#2698 review).
  const proto = Object.getPrototypeOf(baseResult)
  if (proto !== Object.prototype && proto !== null) return UNRESOLVED
  // A resolved plain-object base — an object-literal value, e.g. a
  // `.map()` callback param bound to one element (#2696's `t.a`). Missing
  // key → JS `undefined`, mirroring `isElementAccessExpression`'s own
  // missing-key handling above.
  return ownMember(baseResult, node.name.text, ctx.strict)
}

function evalLogical(node: ts.BinaryExpression, op: ts.LogicalOperator | ts.SyntaxKind.QuestionQuestionToken, ctx: EvalContext): EvalResult {
  const left = evaluateNode(node.left, ctx)
  if (left === UNRESOLVED) {
    if (ctx.strict || op === ts.SyntaxKind.AmpersandAmpersandToken) return UNRESOLVED
  } else {
    switch (op) {
      case ts.SyntaxKind.QuestionQuestionToken:
        if (left !== null && left !== undefined) return left
        break
      case ts.SyntaxKind.BarBarToken:
        if (left) return left
        break
      case ts.SyntaxKind.AmpersandAmpersandToken:
        if (!left) return left
        break
    }
  }
  return evaluateNode(node.right, ctx)
}

function evalArrow(node: ts.ArrowFunction, { memoComputation, ...ctx }: EvalContext): EvalResult {
  if (node.parameters.length !== 0 || (ctx.strict && !memoComputation)) return UNRESOLVED
  if (!ts.isBlock(node.body)) return evaluateNode(node.body, ctx)
  // An empty memo block has no render-time statements and returns undefined.
  if (ctx.strict && node.body.statements.length === 0) return undefined
  const localCtx = { ...ctx, bindings: functionBodyBindings(ctx.bindings, node.body.statements) }
  const result = evalStatementsForReturn(node.body.statements, localCtx)
  return result === NO_RETURN ? UNRESOLVED : result
}

/** A stored function preserves its slot. Any other failed evaluation invalidates the literal. */
function evalContainerMember(
  node: ts.Expression | ts.MethodDeclaration,
  container: 'array' | 'object',
  ctx: EvalContext,
): { value: EvalResult } | undefined {
  const storedFunction = ts.isMethodDeclaration(node) || (
    (ctx.strict || container === 'object') && isStoredFunction(ctx.strict ? unwrapJsxTransparent(node) : node)
  )
  if (storedFunction) return { value: ctx.strict ? UNRESOLVED : FUNCTION_MEMBER }
  const value = evaluateNode(node, ctx)
  return value === UNRESOLVED ? undefined : { value }
}

function nullishSpan(value: unknown, ctx: EvalContext): string {
  return ctx.strict ? String(value) : ''
}

function seedNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)
}

const relations = new Map<ts.SyntaxKind, (a: number | string, b: number | string) => boolean>([
  [ts.SyntaxKind.LessThanToken, (a, b) => a < b],
  [ts.SyntaxKind.LessThanEqualsToken, (a, b) => a <= b],
  [ts.SyntaxKind.GreaterThanToken, (a, b) => a > b],
  [ts.SyntaxKind.GreaterThanEqualsToken, (a, b) => a >= b],
])

function evalRelation(op: ts.SyntaxKind, left: EvalResult, right: EvalResult, ctx: EvalContext): EvalResult {
  if (!ctx.extended) return UNRESOLVED
  if ((seedNumber(left) && seedNumber(right)) || (typeof left === 'string' && typeof right === 'string')) {
    return relations.get(op)?.(left, right) ?? UNRESOLVED
  }
  return UNRESOLVED
}

const mathFunctions = new Map<string, (...args: number[]) => number>([
  ['round', Math.round], ['floor', Math.floor], ['ceil', Math.ceil], ['trunc', Math.trunc],
  ['abs', Math.abs], ['min', Math.min], ['max', Math.max],
])

function evalMath(node: ts.CallExpression, ctx: EvalContext): EvalResult {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) ||
      !ctx.globalMath || callee.expression.text !== 'Math' || 'Math' in ctx.bindings) return UNRESOLVED
  if (!ctx.extended) return UNRESOLVED
  const fn = mathFunctions.get(callee.name.text)
  if (!fn) return UNRESOLVED
  const args = node.arguments.map(arg => evaluateNode(arg, ctx))
  if (!args.every(seedNumber)) return UNRESOLVED
  const value = fn(...args)
  return seedNumber(value) ? value : UNRESOLVED
}

function constructedDateCall(node: ts.CallExpression): { receiver: ts.NewExpression; field: 'getDate' | 'getMonth' } | undefined {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee)) return
  const field = callee.name.text
  if (field !== 'getDate' && field !== 'getMonth') return
  const receiver = unwrapJsxTransparent(callee.expression)
  if (ts.isNewExpression(receiver) && ts.isIdentifier(receiver.expression) && receiver.expression.text === 'Date') return { receiver, field }
}

function evalConstructedDate(node: ts.CallExpression, { receiver, field }: NonNullable<ReturnType<typeof constructedDateCall>>, ctx: EvalContext): EvalResult {
  if (!ctx.globalDate || 'Date' in ctx.bindings || node.arguments.length) return UNRESOLVED
  const args = receiver.arguments?.map(arg => evaluateNode(arg, ctx)) ?? []
  if (args.length < 2 || args.length > 3 || !args.every(seedNumber)) return UNRESOLVED
  const [year, month, day = 1] = args
  const date = new Date(year!, month!, day)
  const value = date[field]()
  return seedNumber(value) ? value : UNRESOLVED
}

function objectValuesReduction(node: ts.CallExpression): ts.CallExpression | undefined {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'reduce') return
  const values = unwrapJsxTransparent(callee.expression)
  if (!ts.isCallExpression(values) || !ts.isPropertyAccessExpression(values.expression)) return
  const { expression, name } = values.expression
  if (ts.isIdentifier(expression) && expression.text === 'Object' && name.text === 'values') return values
}

function reducerParameter(parameter: ts.ParameterDeclaration): string | undefined {
  if (ts.isIdentifier(parameter.name) && !parameter.initializer && !parameter.dotDotDotToken && parameter.name.text !== 'undefined') {
    return parameter.name.text
  }
}

function evalRecordReduction(node: ts.CallExpression, values: ts.CallExpression, ctx: EvalContext): EvalResult {
  if (!ctx.globalObject || 'Object' in ctx.bindings || values.arguments.length !== 1 || node.arguments.length !== 2) return UNRESOLVED
  const arrow = unwrapJsxTransparent(node.arguments[0]!)
  if (!ts.isArrowFunction(arrow) || arrow.modifiers?.length || arrow.parameters.length !== 2) return UNRESOLVED
  const sum = reducerParameter(arrow.parameters[0]!)
  const item = reducerParameter(arrow.parameters[1]!)
  if (!sum || !item || sum === item) return UNRESOLVED
  const record = evaluateNode(values.arguments[0]!, ctx)
  if (!record || typeof record !== 'object' || Object.getPrototypeOf(record) !== Object.prototype || holdsUnresolved(record)) return UNRESOLVED
  const bindings = Object.assign(Object.create(null), ctx.bindings)
  const inner = callbackInitializerScope(callbackInitializerScope(ctx, bindings, sum), bindings, item)
  let result = evaluateNode(node.arguments[1]!, ctx)
  for (const value of Object.values(record)) {
    if (holdsUnresolved(result)) return UNRESOLVED
    bindings[sum] = result
    bindings[item] = value
    result = evalMapBody(arrow.body, inner)
  }
  return result
}

function evalBuiltinCall(node: ts.CallExpression, ctx: EvalContext): EvalResult {
  if (ctx.extended && ctx.templateIntrinsics !== false) {
    const date = constructedDateCall(node)
    if (date) return evalConstructedDate(node, date, { ...ctx, strict: true })
    const values = objectValuesReduction(node)
    if (values) return evalRecordReduction(node, values, { ...ctx, strict: true })
  }
  return evalMath(node, ctx)
}

function strictMapBlock(body: ts.Block, ctx: EvalContext): EvalResult {
  const statements = body.statements
  const last = statements.at(-1)
  if (!last || !ts.isReturnStatement(last) || !last.expression) return UNRESOLVED
  const bindings = functionBodyBindings(ctx.bindings, statements)
  shadowBlockScoped(statements, bindings)
  const inner = { ...ctx, bindings }
  for (const statement of statements.slice(0, -1)) {
    if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Using)) return UNRESOLVED
    for (const decl of statement.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) return UNRESOLVED
      const value = evaluateNode(decl.initializer, inner)
      if (holdsUnresolved(value)) return UNRESOLVED
      bindings[decl.name.text] = value
    }
  }
  return evaluateNode(last.expression, inner)
}

function evalMapBody(body: ts.ConciseBody, ctx: EvalContext): EvalResult {
  if (!ts.isBlock(body)) return evaluateNode(body, ctx)
  if (ctx.strict) return strictMapBlock(body, ctx)
  const bindings = functionBodyBindings(ctx.bindings, body.statements)
  const result = evalStatementsForReturn(body.statements, { ...ctx, bindings })
  return result === NO_RETURN ? UNRESOLVED : result
}

/** Collect parameter names only for map callbacks the evaluator can bind. */
function mapParameterNames(arrow: ts.ArrowFunction): string[] | typeof UNRESOLVED {
  const names: string[] = []
  for (const param of arrow.parameters) {
    if (!ts.isIdentifier(param.name) || (param.initializer && arrow.parameters.length !== 1) || param.dotDotDotToken) return UNRESOLVED
    if (param.initializer && param.name.text === 'undefined') return UNRESOLVED
    names.push(param.name.text)
  }
  if (names.length > 1 || ts.isBlock(arrow.body)) {
    const reads = extractFreeIdentifiersFromNode(arrow.body)
    if (names.some(name => reads.has(name))) return UNRESOLVED
  }
  return names
}

function callbackInitializerScope(ctx: EvalContext, bindings: EvalContext['bindings'], name: string): EvalContext {
  return {
    ...ctx,
    bindings,
    globalMath: ctx.globalMath && name !== 'Math',
    calls(called, onCallbackDefault) {
      if (called === name) return UNRESOLVED
      return ctx.calls ? ctx.calls(called, onCallbackDefault) : NOT_BOUND
    },
  }
}

function arrayCallbackArgument(item: unknown, initializer: ts.Expression | undefined, ctx: EvalContext): EvalResult {
  if (item !== undefined || !initializer) return item
  ctx.onCallbackDefault?.()
  return evaluateNode(initializer, { ...ctx, strict: true })
}

function evalArrayTransform(node: ts.CallExpression, array: unknown[], ctx: EvalContext, filter: boolean): EvalResult {
  const arrow = node.arguments[0]
  if (!arrow || !ts.isArrowFunction(arrow) || arrow.modifiers?.length) return UNRESOLVED
  if (!ctx.extended && (arrow.parameters.length !== 1 || ts.isBlock(arrow.body))) return UNRESOLVED
  const names = mapParameterNames(arrow)
  if (names === UNRESOLVED) return UNRESOLVED
  const initializer = arrow.parameters[0]?.initializer
  const name = names.length === 1 ? names[0] : undefined
  const bindings = initializer ? Object.assign(Object.create(null), ctx.bindings) : { ...ctx.bindings }
  for (const name of names) bindings[name] = UNRESOLVED
  const inner = initializer && name !== undefined
    ? callbackInitializerScope(ctx, bindings, name)
    : { ...ctx, bindings }
  const result: unknown[] = []
  for (const item of array) {
    // Preserve the established one-parameter element mapping. Additional
    // parameters may be declared only when the result is independent of them.
    if (name !== undefined) {
      bindings[name] = UNRESOLVED
      const argument = arrayCallbackArgument(item, initializer, inner)
      if (argument === UNRESOLVED) return UNRESOLVED
      bindings[name] = argument
    }
    const value = evalMapBody(arrow.body, inner)
    if (value === UNRESOLVED) return UNRESOLVED
    if (!filter) result.push(value)
    else if (value) result.push(item)
  }
  return result
}

const emptyArrayCallbackResults = new Map<string, () => EvalResult>([
  ['filter', () => []], ['map', () => []], ['flatMap', () => []],
  ['some', () => false], ['every', () => true],
  ['find', () => undefined], ['findLast', () => undefined],
  ['findIndex', () => -1], ['findLastIndex', () => -1],
])

function evalArrayCallback(node: ts.CallExpression, callee: ts.PropertyAccessExpression, ctx: EvalContext): EvalResult {
  const method = callee.name.text
  const emptyResult = emptyArrayCallbackResults.get(method)

  const receiver = evaluateNode(callee.expression, ctx)
  if (!Array.isArray(receiver)) return UNRESOLVED
  if (emptyResult && receiver.length === 0) {
    // JS still evaluates the arguments and checks that the callback is callable.
    // Creating a function literal evaluates neither its parameters nor its body.
    const [callback, ...rest] = node.arguments
    if (!callback || !isStoredFunction(unwrapJsxTransparent(callback))) return UNRESOLVED
    if (rest.some(arg => holdsUnresolved(evaluateNode(arg, ctx)))) return UNRESOLVED
    ctx.onEmptyArrayCallback?.()
    return emptyResult()
  }
  if (node.arguments.length !== 1) return UNRESOLVED
  if (method === 'map' || (method === 'filter' && ctx.componentConst)) {
    return evalArrayTransform(node, receiver, ctx, method === 'filter')
  }
  return UNRESOLVED
}

function evaluateNode(node: ts.Expression, ctx: EvalContext): EvalResult {
  if (ts.isVoidExpression(node)) return ctx.extended && evaluateNode(node.expression, ctx) !== UNRESOLVED ? undefined : UNRESOLVED
  const value = evalNode(node, ctx)
  return ctx.strict && typeof value === 'number' && !seedNumber(value) ? UNRESOLVED : value
}

function evalNode(node: ts.Expression, ctx: EvalContext): EvalResult {
  // Strip parentheses / `as` / `satisfies` — they don't affect the value.
  if (ts.isParenthesizedExpression(node)) return evaluateNode(node.expression, ctx)
  if (ts.isAsExpression(node)) return evaluateNode(node.expression, ctx)
  if (ts.isSatisfiesExpression(node)) return evaluateNode(node.expression, ctx)
  if (ts.isTypeAssertionExpression(node)) return evaluateNode(node.expression, ctx)
  if (ts.isNonNullExpression(node)) return evaluateNode(node.expression, ctx)

  if (ts.isArrowFunction(node)) return evalArrow(node, ctx)

  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (ts.isStringLiteralLike(node)) return node.text
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  if (node.kind === ts.SyntaxKind.NullKeyword) return null

  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return undefined
    if (node.text in ctx.bindings) return ctx.bindings[node.text]
    if (ctx.propsLike.has(node.text)) return unboundRead(ctx)
    return UNRESOLVED
  }

  if (ts.isPrefixUnaryExpression(node)) {
    const arg = evaluateNode(node.operand, ctx)
    if (arg === UNRESOLVED) return UNRESOLVED
    switch (node.operator) {
      case ts.SyntaxKind.MinusToken:
        return typeof arg === 'number' ? -arg : UNRESOLVED
      case ts.SyntaxKind.PlusToken:
        return typeof arg === 'number' ? +arg : UNRESOLVED
      case ts.SyntaxKind.ExclamationToken:
        return !arg
    }
    return UNRESOLVED
  }

  if (ts.isObjectLiteralExpression(node)) {
    const obj: Record<string, unknown> = {}
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop) && !ts.isMethodDeclaration(prop)) return UNRESOLVED
      let key: string
      if (ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name)) {
        key = prop.name.text
      } else if (ts.isNumericLiteral(prop.name)) {
        key = prop.name.text
      } else {
        return UNRESOLVED
      }
      const initializer = ts.isMethodDeclaration(prop) ? prop : prop.initializer
      const member = evalContainerMember(initializer, 'object', ctx)
      if (!member) return UNRESOLVED
      // An `undefined` member is a present key holding `undefined`; the
      // manifest carries it as `{"$undef": true}` (`encodeUndefinedMembers`).
      obj[key] = member.value
    }
    return obj
  }

  if (ts.isArrayLiteralExpression(node)) {
    const arr: unknown[] = []
    for (const elem of node.elements) {
      if (ts.isOmittedExpression(elem)) return UNRESOLVED
      const member = evalContainerMember(elem, 'array', ctx)
      if (!member) return UNRESOLVED
      arr.push(member.value)
    }
    return arr
  }

  if (ts.isElementAccessExpression(node)) {
    // Index into a resolved object / array with a resolved scalar key — the
    // Toggle `classes` memo's `variantClasses[variant]` where `variantClasses`
    // is a seeded module-const object and `variant` resolved to `'default'`.
    const base = evaluateNode(node.expression, ctx)
    if (base === undefined) return unboundRead(ctx)
    if (base === UNRESOLVED || base === null || typeof base !== 'object') return UNRESOLVED
    if (!node.argumentExpression) return UNRESOLVED
    const key = evaluateNode(node.argumentExpression, ctx)
    if (!isIndexKey(key)) return UNRESOLVED
    const k = String(key as string | number)
    // Missing key → JS `undefined` (the `??`/`||` defaulting flows through it).
    return ownMember(base, k, ctx.strict)
  }

  if (ts.isPropertyAccessExpression(node)) return evalPropertyAccess(node, ctx)

  if (ts.isCallExpression(node)) {
    // Zero-arg call of a bound identifier — resolves the signal getter
    // pattern (`count() * 2` in a memo).
    const zeroArg = zeroArgCallResult(node, ctx)
    if (zeroArg !== NOT_BOUND) return zeroArg
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      emptyArrayCallbackResults.has(node.expression.name.text)
    ) {
      return evalArrayCallback(node, node.expression, ctx)
    }
    // `<array>.join(<sep?>)` — evaluate when the receiver resolves to an array
    // and the separator (default `,`) is a string. Covers `stateClasses =
    // [...].join(' ')` (#checkbox).
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'join'
    ) {
      const recv = evaluateNode(node.expression.expression, ctx)
      if (Array.isArray(recv)) {
        let sep = ','
        if (node.arguments.length >= 1) {
          const sepVal = evaluateNode(node.arguments[0], ctx)
          if (typeof sepVal !== 'string') return UNRESOLVED
          sep = sepVal
        }
        return joinElements(recv, sep, node, ctx)
      }
      return UNRESOLVED
    }
    return evalBuiltinCall(node, ctx)
  }

  if (ts.isConditionalExpression(node)) {
    const cond = evaluateNode(node.condition, ctx)
    if (cond === UNRESOLVED) return UNRESOLVED
    return cond ? evaluateNode(node.whenTrue, ctx) : evaluateNode(node.whenFalse, ctx)
  }

  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind

    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.AmpersandAmpersandToken) {
      return evalLogical(node, op, ctx)
    }

    const l = evaluateNode(node.left, ctx)
    const r = evaluateNode(node.right, ctx)
    if (!operandsReadable(op, l, r)) return UNRESOLVED

    switch (op) {
      case ts.SyntaxKind.PlusToken:
        if (typeof l === 'string' || typeof r === 'string') return `${l}${r}`
        if (typeof l === 'number' && typeof r === 'number') return l + r
        return UNRESOLVED
      case ts.SyntaxKind.MinusToken:
        return typeof l === 'number' && typeof r === 'number' ? l - r : UNRESOLVED
      case ts.SyntaxKind.AsteriskToken:
        return typeof l === 'number' && typeof r === 'number' ? l * r : UNRESOLVED
      case ts.SyntaxKind.SlashToken:
        return typeof l === 'number' && typeof r === 'number' && r !== 0 ? l / r : UNRESOLVED
      case ts.SyntaxKind.PercentToken:
        return typeof l === 'number' && typeof r === 'number' && r !== 0 ? l % r : UNRESOLVED
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsToken:
        return l === r
      case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsToken:
        return l !== r
    }
    return evalRelation(op, l, r, ctx)
  }

  if (ts.isTemplateExpression(node)) {
    // Template literal with no holes is a plain head literal text.
    if (node.templateSpans.length === 0) return node.head.text
    let acc = node.head.text
    for (const span of node.templateSpans) {
      const v = evaluateNode(span.expression, ctx)
      if (!isCoercedValue(v)) return UNRESOLVED
      acc += `${v ?? nullishSpan(v, ctx)}${span.literal.text}`
    }
    return acc
  }
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text

  return UNRESOLVED
}
