/**
 * Backend-neutral SSR seed plan — which signals/memos an adapter may seed
 * in-template at SSR time, and from what scope.
 *
 * Design principle: the IR/analyzer side ANALYZES and attaches structured
 * information; adapters only EMIT. The "is this binding derivable from names
 * already in template scope" decision used to live (triplicated) in the
 * template adapters' seed paths; this module computes it once, on the IR, so
 * every adapter consumes the same plan and only supplies its own syntax.
 *
 * Ordering / acyclicity guarantee: `steps` lists the props whose destructure
 * default reads an earlier prop first, in parameter order, then the
 * component's signals, then its memos, each group in declaration order
 * (matching `IRMetadata.signals` / `IRMetadata.memos`), then canonical getter
 * aliases. A signal reading a source-earlier memo pulls its dependency chain ahead of it.
 * A binding's name only enters
 * the scope set AFTER its own step is decided, so a `derived` step's `frees`
 * can only name `baseScope` entries or EARLIER steps — self- and
 * forward-references are rejected by construction, and a consumer emitting
 * the steps top-to-bottom never reads an undeclared local.
 *
 * Module-scope pure-string consts count as in-scope (they are part of
 * `baseScope`) because every adapter compile-time-inlines them to their
 * literal value — `collectModuleStringConsts` is the shared source of that
 * set — so a reference to one is never a template-variable read.
 *
 * A static step carries the strict JSON seed shared by every caller. A
 * constant expression can be classified from metadata alone. An opaque
 * expression needs the render walk first, so unread declarations stay opaque.
 */

import { collectModuleStringConsts } from './augment-inherited-props.ts'
import { collectAliasableGetterNames, resolveGetterAliases } from './ir-to-client-js/csr-substitute.ts'
import { envSignalReaderFor, type EnvSignalReader } from './adapters/env-signal.ts'
import {
  freeIdentifiers,
  inlineBinding,
  mapParsedExpr,
  isSupportedValue,
  parseExpression,
  stringifyParsedExpr,
  type ParsedExpr,
} from './expression-parser.ts'
import { readLiteralMember, staticIndexKey } from './static-const-member.ts'
import { keepsDeclaredValue, templatePropReadParams } from './props-binding.ts'
import { encodeUndefinedMembers, evaluateSeeds, holdsUnresolved, UNDEFINED_SENTINEL, type SeedEvaluation } from './ssr-defaults.ts'
import { localCallBodies, type LocalCallBindings } from './local-call-body.ts'
import { propDefaultResolver, type PropDefaultBindings, type ResolvedPropDefault } from './prop-default-resolution.ts'
import type { IRMetadata, ParamInfo, SourceLocation } from './types.ts'
import { isElidedFactoryGetter } from './types.ts'

export type OpaqueSeedCause =
  | 'unsupported-shape' | 'unanalyzable-free-set' | 'out-of-scope-free'
  | 'empty-init' | 'block-body' | 'elided-getter'

/**
 * One binding in dependency order (dependent prop defaults, signals, memos,
 * then getter aliases — matching `IRMetadata` order and the adapters'
 * iteration).
 *
 * - `env-reader`: an env signal whose `envReader` key resolves in the shared
 *   registry (`envSignalReaderFor`). The runtime provides the per-request
 *   reader, so there is nothing to seed; the name still enters scope so a
 *   later derived step may reference it. An `envReader` key UNKNOWN to the
 *   registry falls through to the normal derived/opaque rules instead.
 * - `derived`: the binding's value expression is a supported shape whose free
 *   identifiers are all in scope at this point (baseScope + earlier steps) —
 *   an adapter may seed it in-template by lowering `parsed`/`expr`. An
 *   `origin: 'prop'` step re-binds a prop whose destructure default reads an
 *   earlier prop (`{ off = false, on = off }` → `on ?? off`, #3531): the
 *   static ssr-defaults seed cannot hold a value that depends on what the
 *   caller passed, so the template applies the default itself, reading the
 *   earlier prop's template variable.
 * - `static`: the strict value, stored in the stash for each render.
 * - `opaque`: not seedable this way (empty init, unsupported shape,
 *   unanalyzable free set, out-of-scope reference, or a block-bodied memo).
 *   The name still enters scope for later steps; adapters keep their static
 *   ssr-defaults seeding for it.
 */
export type SsrSeedStep = { loc?: SourceLocation } & (
  | { kind: 'env-reader'; name: string; reader: EnvSignalReader }
  | {
      kind: 'derived'
      name: string
      /** Newly admitted module-data or dependency-ordered seed. */
      widened?: true
      origin: 'signal' | 'memo' | 'prop'
      expr: string
      parsed: ParsedExpr
      frees: string[]
      /** Filled by the server-read walk once the component's render IR exists. */
      serverRead: boolean
    }
  | { kind: 'static'; name: string; origin: 'signal' | 'memo' | 'prop'; value: JsonValue; encoding?: 'undefined-members'; serverRead: boolean }
  | { kind: 'opaque'; cause: OpaqueSeedCause; name: string; origin: 'signal' | 'memo' | 'prop' }

)

export interface SsrSeedPlan {
  /**
   * Names in scope before any step: props params, the props-object name
   * (when the component takes an undestructured props object), and module
   * pure-string consts (compile-time inlined by every adapter).
   */
  baseScope: string[]
  steps: SsrSeedStep[]
  /** Constructor inputs whose binding substitution would be lost by folding the step. */
  staticSignalInputs?: Record<string, { parsed: ParsedExpr; frees: string[] }>
}

/**
 * Classify one value expression against the current scope: `derived` when it
 * parses to a supported shape whose free identifiers are all `available`
 * (an unanalyzable free set — `freeIdentifiers` → null — fails safe to
 * opaque). The scope check runs over the parsed SOURCE tree, so a shadowed
 * name (`items.filter((p) => p.ok) && p`, where the trailing `p` is a
 * different, unbound reference from the callback's own param) is rejected.
 *
 * Uses `isSupportedValue`, not `isSupported`: a signal/memo initializer is an
 * ASSIGNMENT, never a render, so it's checked at VALUE position — this is
 * what admits e.g. `createSignal([{ a: 'p' }].map(t => t.a).join(','))`
 * (an object-literal array-method receiver) as `derived` instead of opaque.
 */
function classify(
  name: string,
  origin: 'signal' | 'memo' | 'prop',
  expr: string,
  parsed: ParsedExpr,
  available: ReadonlySet<string>,
): SsrSeedStep {
  const opaque = { kind: 'opaque', name, origin } as const
  if (!isSupportedValue(parsed).supported) return { ...opaque, cause: 'unsupported-shape' }
  const frees = freeIdentifiers(parsed)
  if (frees === null) return { ...opaque, cause: 'unanalyzable-free-set' }
  for (const free of frees) {
    if (!available.has(free)) return { ...opaque, cause: 'out-of-scope-free' }
  }
  return { kind: 'derived', name, origin, expr, parsed, frees: [...frees], serverRead: false }
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

/** Evaluator records and arrays must retain every member, including nested numbers. */
function hasSeedShape(value: unknown, allowUndefined: boolean): boolean {
  if (value === undefined) return allowUndefined
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (Array.isArray(value)) return Object.keys(value).length === value.length && value.every(member => hasSeedShape(member, allowUndefined))
  if (typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return (proto === null || proto === Object.prototype) && Object.values(value).every(member => hasSeedShape(member, allowUndefined))
}

function isJsonSeed(value: unknown): value is JsonValue {
  return hasSeedShape(value, false)
}

function staticSeedFor(step: { name: string; origin: 'signal' | 'memo' | 'prop' }, seeds: SeedEvaluation, allowEncoded = false): Extract<SsrSeedStep, { kind: 'static' }> | undefined {
  const { name, origin } = step
  if (origin === 'prop') return undefined
  const values = origin === 'signal' ? seeds.signals : seeds.memos
  if (!values.has(name)) return undefined
  const value = values.get(name)
  const binding = { kind: 'static', name, origin, serverRead: false } as const
  if (isJsonSeed(value)) return { ...binding, value }
  if (!allowEncoded || !hasSeedShape(value, true)) return undefined
  // Existing constant seeds can contain JS undefined. Preserve its established
  // lossless stash representation while the plan travels through JSON.
  const encoded = value === undefined ? UNDEFINED_SENTINEL : encodeUndefinedMembers(value)
  return isJsonSeed(encoded) ? { ...binding, value: encoded, encoding: 'undefined-members' } : undefined
}

/** Finish the plan when the render IR supplies its transitive server reads. */
export function finalizeSeedReads(metadata: IRMetadata, reads: ReadonlyMap<string, unknown>): void {
  const steps = metadata.ssrSeedPlan?.steps ?? []
  let seeds: SeedEvaluation | undefined
  for (const [index, step] of steps.entries()) {
    if (step.kind === 'env-reader') continue
    const serverRead = reads.has(`${step.origin}:${step.name}`)
    if (step.kind !== 'opaque') {
      step.serverRead = serverRead
    } else if (serverRead) {
      seeds ??= evaluateSeeds(metadata, { strict: true })
      const proven = staticSeedFor(step, seeds)
      if (proven) steps[index] = { ...proven, serverRead, loc: step.loc }
    }
  }
}

function moduleLiteralData(metadata: IRMetadata, inlined: ReadonlySet<string>) {
  const out = new Map<string, ParsedExpr>()
  const shadowed = componentBindingNames(metadata)
  if (metadata.restPropsName) shadowed.add(metadata.restPropsName)
  for (const p of templatePropReadParams(metadata)) shadowed.add(p.name)
  if (metadata.propsObjectName) shadowed.add(metadata.propsObjectName)
  for (const c of metadata.localConstants ?? []) {
    if (c.isModule && c.declarationKind === 'const' && keepsDeclaredValue(c) && !c.shadowedInComponent &&
        c.parsed && isLiteralData(c.parsed) && !shadowed.has(c.name) && !inlined.has(c.name)) {
      out.set(c.name, c.parsed)
    }
  }
  return out
}

/** Local constants and zero-argument helpers visible at the seed declaration. */
function localConstExprsByName(metadata: IRMetadata): ReadonlyMap<string, ParsedExpr> {
  const out = new Map<string, ParsedExpr>()
  for (const c of metadata.localConstants ?? []) {
    if (c.isModule || c.declarationKind !== 'const' || c.value === undefined) continue
    out.set(c.name, c.parsed ?? parseExpression(c.value.trim()))
  }
  // A zero-argument call of a function returning one expression reads that
  // expression (#3721): `inlineBinding` inlines a zero-param arrow's call as
  // its body. The plan's scope is the component's, so a module function is
  // listed as its body resolved in module scope, and only when nothing is
  // left to read there.
  const bindings = { ...metadata, localConstants: metadata.localConstants ?? [] }
  const moduleScope = moduleScopeExprsByName(bindings)
  for (const [name, { body, scope }] of localCallBodies(bindings)) {
    if (out.has(name)) continue
    const resolved = scope === 'module' ? resolveThroughLocalConsts(body, moduleScope) : body
    if (scope === 'module' && freeIdentifiers(resolved)?.size !== 0) continue
    out.set(name, { kind: 'arrow', params: [], body: resolved })
  }
  return out
}

/**
 * What each module-scope name a module function's body can be resolved
 * through holds: a `const` no statement reassigns, and a function a
 * template inlines, read from the module scope (so no component binding of
 * the name stands in for it).
 */
function moduleScopeExprsByName(bindings: LocalCallBindings): ReadonlyMap<string, ParsedExpr> {
  const out = new Map<string, ParsedExpr>()
  for (const c of bindings.localConstants) {
    if (!c.isModule || c.declarationKind !== 'const' || c.mutatedAfterDeclaration || !c.parsed) continue
    out.set(c.name, c.parsed)
  }
  for (const [name, { body }] of localCallBodies(bindings, 'module')) out.set(name, { kind: 'arrow', params: [], body })
  return out
}

/**
 * Resolve a signal/memo's parsed expression through any component-scope
 * `const` locals it references, so a hop of pure indirection between a
 * prop read and its derived signal/memo — `const mid = props.label;
 * createSignal(mid ?? 'Default')` — classifies from the SAME scope its
 * fully-inlined form (`props.label ?? 'Default'`) would (#2685 review, the
 * jsx-side twin of `ssr-defaults.ts`'s own `collectPropRefs` closure).
 *
 * Structural substitution only (never string splicing, per CLAUDE.md):
 * reuses `inlineBinding`, the exact "let-inline" step `foldBlockToExpr`
 * already performs for a block-bodied memo's own internal `const`s. A
 * chained const (`const a = props.x; const b = a; createSignal(b ?? 1)`)
 * closes the same way — each pass substitutes whatever local consts are
 * still free in the current form, so `b` resolves to `a` first and `a`
 * resolves to `props.x` on the next pass. Bounded to `localConsts.size + 1`
 * iterations (the longest possible chain) purely as a cycle guard; a real
 * cycle is impossible in valid source (JS TDZ forbids a const referencing
 * itself, directly or transitively).
 *
 * `inlineBinding` returns `null` only on a capture hazard (the const's own
 * free variable would be shadowed by a nested callback parameter of the
 * same name inside the current form) — that occurrence is left un-inlined,
 * so its name simply stays free and later fails `classify`'s availability
 * check like any other out-of-scope reference (fails safe to `opaque`,
 * never a wrong substitution).
 */
function resolveThroughLocalConsts(
  parsed: ParsedExpr,
  localConsts: ReadonlyMap<string, ParsedExpr>,
): ParsedExpr {
  let current = parsed
  const maxIter = localConsts.size + 1
  for (let i = 0; i < maxIter; i++) {
    const frees = freeIdentifiers(current)
    if (frees === null) break
    let changed = false
    for (const name of frees) {
      const value = localConsts.get(name)
      if (!value) continue
      const inlined = inlineBinding(current, name, value)
      if (inlined === null) continue
      current = inlined
      changed = true
    }
    if (!changed) break
  }
  return current
}

/** Fold nested literal reads from the receiver outwards. */
function foldLiteralReads(expr: ParsedExpr): ParsedExpr {
  return mapParsedExpr(expr, node => {
    // An inherited method call still needs the receiver for its lowering.
    if (node.kind === 'call' && node.callee.kind === 'member') {
      return { ...node, callee: { ...node.callee, object: foldLiteralReads(node.callee.object) },
        args: node.args.map(foldLiteralReads) }
    }
    if (node.kind !== 'member' && node.kind !== 'index-access') return null
    const object = foldLiteralReads(node.object)
    const index = node.kind === 'index-access' ? foldLiteralReads(node.index) : undefined
    const key = node.kind === 'member' ? node.property : index && staticIndexKey(index)
    if (typeof key === 'string' && isLiteralData(object)) {
      const stringMember = literalStringMember(object, key)
      if (stringMember) return stringMember
      const read = readLiteralMember(object, key)
      if (read?.kind === 'value') return read.expr
      if (read?.kind === 'inherited') return { kind: 'unsupported', raw: stringifyParsedExpr(node), reason: 'Inherited literal member' }
    }
    return node.kind === 'member' ? { ...node, object } : { ...node, object, index: index ?? node.index }
  })
}

function literalStringMember(object: ParsedExpr, key: string): ParsedExpr | undefined {
  if (object.kind !== 'literal' || typeof object.value !== 'string') return
  if (key === 'length') return { kind: 'literal', literalType: 'number', value: object.value.length }
  const char = Object.getOwnPropertyDescriptor(object.value, key)?.value
  if (typeof char === 'string') return { kind: 'literal', literalType: 'string', value: char }
}

const identityComparisonOperators: ReadonlySet<string> = new Set(['===', '!==', '==', '!='])
const identitySearchMethods: ReadonlySet<string> = new Set(['indexOf', 'lastIndexOf', 'includes'])

type ReferenceValue = 'none' | 'unknown' | 'literal'

function mergeReferenceValues(values: readonly ReferenceValue[]): ReferenceValue {
  if (values.includes('literal')) return 'literal'
  return values.includes('unknown') ? 'unknown' : 'none'
}

function observesLiteralIdentity(expr: ParsedExpr, templateVariables: ReadonlySet<string>): boolean {
  function identifierReferenceValue(name: string, enclosing: ReadonlySet<string>): ReferenceValue {
    if (enclosing.has(name)) return 'unknown'
    // Template variables keep their identity through module-data substitution.
    return name === 'undefined' || templateVariables.has(name) ? 'none' : 'unknown'
  }

  /** Could the value be a reference, including one constructed from literal data? */
  function referenceValue(node: ParsedExpr, enclosing: ReadonlySet<string>): ReferenceValue {
    const valueOf = (value: ParsedExpr) => referenceValue(value, enclosing)
    switch (node.kind) {
      case 'object-literal':
      case 'array-literal':
        return 'literal'
      case 'member':
      case 'index-access':
        return memberReferenceValue(node.object, valueOf)
      case 'conditional':
        return mergeReferenceValues([valueOf(node.consequent), valueOf(node.alternate)])
      case 'logical':
        return mergeReferenceValues([valueOf(node.left), valueOf(node.right)])
      case 'binary':
      case 'unary':
      case 'template-literal':
      case 'literal':
        return 'none'
      case 'identifier':
        return identifierReferenceValue(node.name, enclosing)
      case 'call':
        if (node.callee.kind === 'identifier' && node.args.length === 0 && valueOf(node.callee) === 'none') return 'none'
        return mergeReferenceValues(['unknown', valueOf(node.callee), ...node.args.map(valueOf)])
      case 'array-method':
        if (identitySearchMethods.has(node.method)) return 'none'
        return mergeReferenceValues(['unknown', valueOf(node.object), ...node.args.map(valueOf)])
      default:
        return 'unknown'
    }
  }

  let observes = false
  mapParsedExpr(expr, (node, enclosing) => {
    if (observes) return node
    const valueOf = (value: ParsedExpr) => referenceValue(value, enclosing)
    if (node.kind === 'binary' && identityComparisonOperators.has(node.op)) {
      const left = valueOf(node.left)
      const right = valueOf(node.right)
      // Comparing two existing values (such as callback parameters) does
      // not introduce a fresh literal reference at either operand.
      observes = left !== 'none' && right !== 'none' && (left === 'literal' || right === 'literal')
    } else if (node.kind === 'array-method' && node.object.kind === 'array-literal' && identitySearchMethods.has(node.method)) {
      const needle = node.args[0]
      observes = needle !== undefined && valueOf(needle) !== 'none' &&
        node.object.elements.some(element => valueOf(element) !== 'none')
    }
    return observes ? node : null
  })
  return observes
}

function memberReferenceValue(object: ParsedExpr, valueOf: (value: ParsedExpr) => ReferenceValue): ReferenceValue {
  // Known reads have already folded. The remaining key may select any value.
  if (object.kind === 'array-literal') return mergeReferenceValues(object.elements.map(valueOf))
  if (object.kind === 'object-literal') {
    return mergeReferenceValues(object.properties.map(prop => prop.kind === 'spread' ? 'literal' : valueOf(prop.value)))
  }
  return valueOf(object)
}

/**
 * Compute the component's SSR seed plan from its metadata. See the module
 * doc for the contract. A memo step reads the expression its callback
 * returns (`MemoInfo.bodyExpr`): an arrow expression body, or a block or
 * `function` body that is a single `return`. A multi-statement body seeds
 * from the analyzer's fold of its statements (`MemoInfo.parsed`, #2040,
 * #3523), and is `opaque` when the fold failed.
 */
/**
 * The expression a memo seeds from: the returned expression, as the analyzer
 * read it from the callback node (#3510). A body that must be called as a
 * whole seeds from the analyzer's fold of its statements into one expression
 * when there is one (#3523); `''` (opaque) otherwise.
 */
function memoSeedExpr(memo: IRMetadata['memos'][number]): string {
  if (!memo.bodyExprIsCall) return memo.bodyExpr?.trim() ?? ''
  return memo.parsed ? stringifyParsedExpr(memo.parsed) : ''
}

function missingMemoSeedCause(memo: IRMetadata['memos'][number]): OpaqueSeedCause {
  if (memo.parsedBlock) return 'block-body'
  return memo.bodyExpr ? 'unsupported-shape' : 'empty-init'
}

/**
 * Whether `p`'s destructure default is computed when the prop is absent: a
 * default that is neither a function nor literal data
 * ({@link isLiteralData}). A default reading an earlier prop
 * (`ParamInfo.defaultParts`, `{ a, b = a }`) is one, and so is one that
 * calls or reads anything else (`{ b = ['y', ''].filter((x) => x !== '') }`,
 * `{ n = 'abc'.length }`, `{ m = DEFAULT }`). A callback inside the default
 * does not make it a function default.
 *
 * Every backend applies such a default when it renders (the SSR seed plan's
 * prop steps, Go's props constructor) instead of a value fixed at compile
 * time, which only literal data has.
 */
export function hasComputedDefault(p: ParamInfo): boolean {
  if (p.isRest || p.defaultValue === undefined || !p.parsed || p.parsed.kind === 'arrow') return false
  return p.defaultParts !== undefined || !isLiteralData(p.parsed)
}

/**
 * A literal (`'x'`, `-1`, `null`, `undefined`), a template literal with no
 * substitution, or an array / object literal of literal data: a value that
 * reads and calls nothing.
 */
export function isLiteralData(e: ParsedExpr): boolean {
  switch (e.kind) {
    case 'literal':
      return true
    case 'identifier':
      return e.name === 'undefined'
    case 'unary':
      return (e.op === '-' || e.op === '+') && e.argument.kind === 'literal' && e.argument.literalType === 'number'
    case 'template-literal':
      return e.parts.every(part => part.type === 'string')
    case 'array-literal':
      return e.elements.every(isLiteralData)
    case 'object-literal':
      return e.properties.every(prop => prop.kind !== 'spread' && isLiteralData(prop.value))
    default:
      return false
  }
}

/**
 * A `derived` step per prop with a computed destructure default
 * ({@link hasComputedDefault}): `on ?? <default>`, the default being the
 * expression it stands for once the consts and functions it reads are
 * resolved (`propDefaultResolver`, #3725): a component const for a body
 * destructure, a module const for either form. A default reading an earlier
 * prop of the same pattern (`ParamInfo.defaultParts`, #3531) reads the
 * earlier props' template variables. Every prop is already in `available`
 * (baseScope), and the steps run in dependency order
 * ({@link appliedPropDefaults}), so a chain (`{ a = 1, b = a, c = b }`) reads
 * `b` after its own step re-bound it. A default the plan cannot lower adds
 * no step and keeps the static ssr-defaults seed.
 */
function dependentPropDefaultSteps(metadata: IRMetadata, inlined: ReadonlySet<string>): SsrSeedStep[] {
  const available = propDefaultScope(metadata, inlined)
  const steps: SsrSeedStep[] = []
  const { order, defaults } = appliedPropDefaults(metadata)
  for (const param of order) {
    const resolved = defaults.get(param.name)
    if (!resolved || resolved.blocked.length > 0) continue
    const { expr } = resolved
    const parsed: ParsedExpr = { kind: 'logical', op: '??', left: { kind: 'identifier', name: param.name }, right: expr }
    const step = classify(param.name, 'prop', stringifyParsedExpr(parsed), parsed, available)
    if (step.kind === 'derived') steps.push(step)
  }
  return steps
}

/** The computed destructure defaults of a component, as its backends apply them. */
export interface PropDefaultApplication {
  /**
   * Every prop, each after the props its default reads: the order a backend
   * applying the defaults one prop at a time takes.
   */
  order: readonly ParamInfo[]
  /** By binding name, each computed default as the expression it stands for. */
  defaults: ReadonlyMap<string, ResolvedPropDefault>
}

/**
 * The computed destructure defaults ({@link hasComputedDefault}) of the
 * props a template reads as their live prop (`templatePropReadParams`, so a
 * binding that a local of the same name shadows has none), each as the
 * expression it stands for (`propDefaultResolver`), and the order to apply
 * them in. {@link inDefaultReadOrder} orders by the reads a default makes
 * directly; a read through a const (`const L = a + '!'`, `{ b = L }`) shows
 * only in the resolved expression, so the order follows those too.
 */
export function appliedPropDefaults(metadata: PropDefaultBindings): PropDefaultApplication {
  const readable = new Set(templatePropReadParams({ ...metadata, localConstants: metadata.localConstants ?? [] }).map(p => p.name))
  const resolveDefault = propDefaultResolver(metadata)
  const defaults = new Map<string, ResolvedPropDefault>()
  for (const param of metadata.propsParams) {
    if (!hasComputedDefault(param) || !readable.has(param.name)) continue
    const resolved = resolveDefault(param)
    if (resolved) defaults.set(param.name, resolved)
  }
  const reads = (p: ParamInfo): Iterable<string> => {
    const resolved = defaults.get(p.name)
    return (resolved && freeIdentifiers(resolved.expr)) ?? []
  }
  return { order: inDefaultReadOrder(metadata.propsParams, reads), defaults }
}

/**
 * The names a prop default step may read: the props a template reads as
 * their live prop (`templatePropReadParams`), the props object, and the
 * module string consts no component-scope binding shadows (`const DEF = 'z'`
 * in the body hides a module `DEF`, whatever the declaration order).
 */
function propDefaultScope(
  metadata: IRMetadata,
  inlined: ReadonlySet<string>,
): ReadonlySet<string> {
  const readable = new Set(templatePropReadParams(metadata).map(p => p.name))
  const locals = componentBindingNames(metadata)
  const unshadowed = [...inlined].filter(name => !locals.has(name))
  const available = new Set([...readable, ...unshadowed])
  if (metadata.propsObjectName) available.add(metadata.propsObjectName)
  return available
}

function componentBindingNames(metadata: IRMetadata): Set<string> {
  const locals = new Set<string>()
  for (const c of metadata.localConstants ?? []) if (!c.isModule) locals.add(c.name)
  for (const f of metadata.localFunctions ?? []) if (!f.isModule) locals.add(f.name)
  for (const s of metadata.signals) {
    locals.add(s.getter)
    if (s.setter) locals.add(s.setter)
  }
  for (const m of metadata.memos) locals.add(m.name)
  return locals
}

/**
 * `params` with every prop placed after the props its destructure default
 * reads (`ParamInfo.defaultParts`). `propsParams` follows the props TYPE's
 * member order for a body destructure (`const { a = 'x', b = a } = props`
 * over `{ b?: string; a?: string }`), which need not be the pattern's order,
 * so the order comes from the reads themselves. The reads only ever name an
 * EARLIER binding of the same pattern, so they form no cycle; otherwise the
 * input order is kept. Every backend applying these defaults one prop at a
 * time (the in-template re-binds here, Go's constructor) uses this order.
 * `alsoReads` names further props a default reads, which its parts do not
 * show ({@link appliedPropDefaults}).
 */
export function inDefaultReadOrder(
  params: readonly ParamInfo[],
  alsoReads?: (p: ParamInfo) => Iterable<string>,
): ParamInfo[] {
  const byName = new Map(params.filter(p => !p.isRest).map(p => [p.name, p]))
  const ordered: ParamInfo[] = []
  const placed = new Set<ParamInfo>()
  const place = (p: ParamInfo): void => {
    if (placed.has(p)) return
    placed.add(p)
    for (const part of p.defaultParts ?? []) {
      const read = part.kind === 'param' ? byName.get(part.param.name) : undefined
      if (read) place(read)
    }
    for (const name of alsoReads?.(p) ?? []) {
      const read = byName.get(name)
      if (read) place(read)
    }
    ordered.push(p)
  }
  for (const p of params) place(p)
  return ordered
}

export function computeSsrSeedPlan(metadata: IRMetadata): SsrSeedPlan {
  // A prop is in scope by its bare name only where the component binds it
  // so: a destructured parameter, or a `(props)`-arg component's body
  // binding that holds it. A typed prop the body never binds names nothing
  // here; a local or module binding of that name is what the code reads
  // (#3721).
  const baseScope: string[] = templatePropReadParams(metadata).map(p => p.name)
  if (metadata.propsObjectName) baseScope.push(metadata.propsObjectName)
  const inlined = new Set(collectModuleStringConsts(metadata.localConstants).keys())
  baseScope.push(...inlined)

  const available = new Set<string>(baseScope)
  const localConsts = localConstExprsByName(metadata)
  const steps: SsrSeedStep[] = []
  // The static seeds, evaluated once and only when a constant step needs them.
  let seeds: SeedEvaluation | undefined
  const staticSeeds = (): SeedEvaluation => (seeds ??= evaluateSeeds(metadata, { strict: true }))

  const staticSignalInputs: NonNullable<SsrSeedPlan['staticSignalInputs']> = Object.create(null)
  function fold(step: SsrSeedStep, signal?: IRMetadata['signals'][number]): SsrSeedStep {
    if (step.kind !== 'derived' || !step.frees.every(free => inlined.has(free))) return step
    const proven = staticSeedFor(step, staticSeeds(), true)
    if (!proven) return step
    if (signal && (step.parsed !== signal.parsed || step.frees.length)) {
      staticSignalInputs[step.name] = { parsed: step.parsed, frees: step.frees }
    }
    return proven
  }

  steps.push(...dependentPropDefaultSteps(metadata, inlined))

  for (const signal of metadata.signals) {
    if (signal.envReader) {
      const reader = envSignalReaderFor(signal.envReader)
      if (reader) {
        steps.push({ kind: 'env-reader', name: signal.getter, reader })
        available.add(signal.getter)
        continue
      }
    }
    const expr = signal.initialValue.trim()
    const step: SsrSeedStep =
      // An elided async-factory value (#3245): `signal.getter` is a
      // synthesized internal name nothing in the source ever references
      // (see `isElidedFactoryGetter`'s docstring). Forced `opaque` (never
      // `derived`) so an adapter that seeds `derived` steps in-template
      // (Jinja/Erb/Pebble's `generateDerivedMemoSeed`) can't emit a
      // `{% set __bfGet_x = ... %}` for it — the invariant "one step per
      // signal" still holds (the name stays out of every backend's
      // rendered output; only ITS OWN classify outcome is overridden, not
      // the name's presence in `steps`/`available` for other signals'
      // scope checks).
      expr === '' || isElidedFactoryGetter(signal)
        ? { kind: 'opaque', name: signal.getter, origin: 'signal', cause: expr === '' ? 'empty-init' : 'elided-getter' }
        : classify(
            signal.getter,
            'signal',
            expr,
            // Prefer the analyzer's already-parenthesised parse (`analyzer.ts`'s
            // `parseExpression(\`(${signal.initialValue})\`)`, Roadmap A) over
            // re-parsing the bare `expr` string here — re-parsing WITHOUT the
            // wrap misreads a bare object-literal initializer
            // (`createSignal({ ...base, done: true })`) as a block statement
            // (`parseExpression`'s documented block-vs-expression-statement
            // rule), silently opaquing an otherwise-derivable signal (#2696
            // Step 2 follow-up: this only became observable once `object-
            // literal` could classify `derived` at all). Falling back to a
            // parenthesised re-parse (not the bare string) keeps a signal
            // whose shape the analyzer's pass left unparsed (`signal.parsed`
            // undefined) equally safe.
            resolveThroughLocalConsts(signal.parsed ?? parseExpression(`(${expr})`), localConsts),
            available,
          )
    steps.push(fold(step, signal))
    available.add(signal.getter)
  }

  for (const memo of metadata.memos) {
    const expr = memoSeedExpr(memo)
    const step: SsrSeedStep =
      expr === ''
        ? { kind: 'opaque', name: memo.name, origin: 'memo', cause: missingMemoSeedCause(memo) }
        : classify(
            memo.name,
            'memo',
            expr,
            resolveThroughLocalConsts(memo.parsed ?? parseExpression(expr), localConsts),
            available,
          )
    steps.push(fold(step))
    available.add(memo.name)
  }

  widenSeedSteps(metadata, steps, baseScope, localConsts, inlined, staticSeeds)
  appendGetterAliasSteps(metadata, steps, available)
  attachDeclarationLocations(metadata, steps)
  return Object.keys(staticSignalInputs).length ? { baseScope, steps, staticSignalInputs } : { baseScope, steps }
}

/** Retry scope failures with closed module data and source-earlier memo dependencies. */
function widenSeedSteps(metadata: IRMetadata, steps: SsrSeedStep[], baseScope: string[],
  locals: ReadonlyMap<string, ParsedExpr>, inlined: ReadonlySet<string>, seeds: () => SeedEvaluation): void {
  if (!steps.some(step => step.kind === 'opaque' && step.cause === 'out-of-scope-free')) return
  const data = moduleLiteralData(metadata, inlined)
  const memoByName = new Map(metadata.memos.map(m => [m.name, m]))
  const signals = new Map(metadata.signals.map(s => [s.getter, s]))
  const templateVariables = new Set([...baseScope, ...signals.keys(), ...memoByName.keys()])
  const available = new Set(baseScope)
  const placed = new Set<SsrSeedStep>()
  const ordered: SsrSeedStep[] = []
  const memoSteps = new Map(steps.filter(s => s.kind !== 'env-reader' && s.origin === 'memo').map(s => [s.name, s]))

  function candidate(step: SsrSeedStep): ParsedExpr | undefined {
    if (step.kind !== 'opaque' || step.cause !== 'out-of-scope-free') return
    const source = step.origin === 'signal' ? signals.get(step.name)?.parsed : memoByName.get(step.name)?.parsed
    if (!source) return
    const values = step.origin === 'signal' ? seeds().signals : seeds().memos
    // A strict result already decides this step, even when it is lossy in JSON.
    if (values.has(step.name) && !holdsUnresolved(values.get(step.name))) return
    const local = resolveThroughLocalConsts(source, locals)
    const substituted = resolveThroughLocalConsts(local, data)
    if (substituted === local) return local
    const folded = foldLiteralReads(substituted)
    // Substitution would construct a fresh container at each read.
    return observesLiteralIdentity(folded, templateVariables) ? undefined : folded
  }

  function place(step: SsrSeedStep, parsed?: ParsedExpr) {
    let result = step
    if (step.kind === 'opaque' && parsed) {
      const widened = classify(step.name, step.origin, stringifyParsedExpr(parsed), parsed, available)
      if (widened.kind === 'derived') result = { ...widened, widened: true }
    }
    available.add(step.name)
    placed.add(step)
    ordered.push(result)
  }

  // Commit a dependency chain only when the whole chain precedes the signal
  // in source and can be seeded. A cycle or forward read keeps the old order.
  function scheduleMemo(name: string, consumer: SourceLocation | undefined, pending: Map<SsrSeedStep, ParsedExpr | undefined>): boolean {
    if (available.has(name)) return true
    const step = memoSteps.get(name)
    if (!step) return false
    if (pending.has(step)) return true
    const loc = memoByName.get(name)?.loc
    if (!loc || !before(loc, consumer)) return false
    const parsed = candidate(step)
    const frees = parsed ? freeIdentifiers(parsed) : step.kind === 'derived' ? step.frees : []
    if (step.kind === 'opaque' && !staticSeedFor(step, seeds()) && (!parsed || !isSupportedValue(parsed).supported)) return false
    if (!frees || ![...frees].every(free => scheduleMemo(free, loc, pending))) return false
    pending.set(step, parsed)
    return true
  }

  for (const step of steps) {
    if (placed.has(step)) continue
    const parsed = candidate(step)
    if (step.kind === 'opaque' && step.origin === 'signal' && parsed && isSupportedValue(parsed).supported) {
      const pending = new Map<SsrSeedStep, ParsedExpr | undefined>()
      const frees = freeIdentifiers(parsed)
      if (frees && [...frees].every(free => scheduleMemo(free, signals.get(step.name)?.loc, pending))) {
        for (const [memo, body] of pending) place(memo, body)
      }
    }
    place(step, parsed)
  }
  steps.splice(0, steps.length, ...ordered)
}

function before(a: SourceLocation, b?: SourceLocation): boolean {
  return !!b && (a.start.line < b.start.line || (a.start.line === b.start.line && a.start.column < b.start.column))
}

/** Append getter aliases after the declarations they can reference. */
function appendGetterAliasSteps(metadata: IRMetadata, steps: SsrSeedStep[], available: Set<string>): void {
  // A getter alias names the live binding, not its pre-recompute default.
  // Seed aliases after every signal/memo so stash adapters do not freeze an
  // unresolved prop-derived memo before its runtime value is available.
  const getters = collectAliasableGetterNames(metadata.signals, metadata.memos)
  for (const [alias, origin] of resolveGetterAliases(metadata.localConstants ?? [], name => getters.has(name))) {
    if (metadata.propsParams.some(p => p.name === alias)) continue
    const parsed: ParsedExpr = { kind: 'call', optional: false, callee: { kind: 'identifier', name: origin }, args: [] }
    steps.push(classify(alias, 'memo', `${origin}()`, parsed, available))
    available.add(alias)
  }
}

function attachDeclarationLocations(metadata: IRMetadata, steps: SsrSeedStep[]) {
  const locations = new Map<string, SourceLocation | undefined>()
  for (const prop of metadata.propsParams) locations.set('prop:' + prop.name, prop.defaultLoc)
  for (const signal of metadata.signals) locations.set('signal:' + signal.getter, signal.loc)
  for (const local of metadata.localConstants ?? []) {
    locations.set((local.propsDestructure ? 'prop:' : 'memo:') + local.name, local.loc)
  }
  for (const memo of metadata.memos) locations.set('memo:' + memo.name, memo.loc)
  for (const step of steps) step.loc = locations.get((step.kind === 'env-reader' ? 'signal' : step.origin) + ':' + step.name)
}
