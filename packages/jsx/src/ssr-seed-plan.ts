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
 * constant expression can be classified from metadata alone. An unlowerable
 * seed starts as refuse and the render walk can settle it as unread or static.
 */

import { collectModuleStringConsts } from './augment-inherited-props.ts'
import { collectAliasableGetterNames, resolveGetterAliases } from './ir-to-client-js/csr-substitute.ts'
import { envSignalReaderFor, type EnvSignalReader } from './adapters/env-signal.ts'
import {
  CALLBACK_METHODS,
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
import { isElidedFactoryGetter, type CompilerError, type IRMetadata, type ParamInfo, type SourceLocation } from './types.ts'

type SeedRefuseCause =
  | 'unsupported-shape' | 'unanalyzable-free-set' | 'out-of-scope-free'
  | 'empty-init' | 'block-body' | 'elided-getter'

const refusalReasons = {
  'block-body': 'statement-body',
  'unanalyzable-free-set': 'unbound-name',
  'out-of-scope-free': 'unbound-name',
  'unsupported-shape': 'unsupported-shape',
  'empty-init': 'unsupported-shape',
  'elided-getter': 'unsupported-shape',
} as const satisfies Record<SeedRefuseCause, string>

export type CheckedSeedRefuseReason = 'operator' | 'uninlinable-call' | 'array-element' | 'iife' | 'inherited-const' | 'prop-default' | 'const-initializer' | 'unreadable-read'
export type SeedRefuseReason = CheckedSeedRefuseReason | typeof refusalReasons[SeedRefuseCause]

export interface CheckedSeedRefusal {
  reason: CheckedSeedRefuseReason
  error: CompilerError
  /** Index of the declaration in the plan, when the diagnostic has a seed step. */
  step?: number
}

type SeedBindingStep = { name: string; origin: 'signal' | 'memo' | 'prop'; loc?: SourceLocation }
type RefusalDetails = { frees?: string[]; shape?: string }
type SeedCandidate = Exclude<SsrSeedStep, { kind: 'unread' | 'refuse' }>
  | (SeedBindingStep & RefusalDetails & { kind: 'refuse'; cause: SeedRefuseCause })

/**
 * One binding in dependency order (dependent prop defaults, signals, memos,
 * then getter aliases — matching `IRMetadata` order and the adapters'
 * iteration).
 *
 * - `env-reader`: an env signal whose `envReader` key resolves in the shared
 *   registry (`envSignalReaderFor`). The runtime provides the per-request
 *   reader, so there is nothing to seed; the name still enters scope so a
 *   later derived step may reference it. An `envReader` key UNKNOWN to the
 *   registry falls through to the normal classification rules instead.
 * - `derived`: the binding's value expression is a supported shape whose free
 *   identifiers are all in scope at this point (baseScope + earlier steps) —
 *   an adapter may seed it in-template by lowering `parsed`/`expr`. An
 *   `origin: 'prop'` step re-binds a prop whose destructure default reads an
 *   earlier prop (`{ off = false, on = off }` → `on ?? off`, #3531): the
 *   static ssr-defaults seed cannot hold a value that depends on what the
 *   caller passed, so the template applies the default itself, reading the
 *   earlier prop's template variable.
 * - `static`: the strict value, stored in the stash for each render.
 *   `useSettledValue` requires the constructor to use the proof rather than recompute it.
 * - `unread`: an unlowerable seed with no transitive server read.
 * - `refuse`: an unlowerable seed with a cause-based or checked reason.
 *   The binding still enters scope for later steps. Template adapters report BF101.
 */
export type SsrSeedStep = { loc?: SourceLocation } & (
  | { kind: 'env-reader'; name: string; reader: Omit<EnvSignalReader, 'methods'> & { methods: readonly string[] } }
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
  | { kind: 'static'; name: string; origin: 'signal' | 'memo' | 'prop'; value: JsonValue; encoding?: 'undefined-members'; serverRead: boolean; useSettledValue?: true }
  | (SeedBindingStep & ({ kind: 'unread' } | (RefusalDetails & { kind: 'refuse'; reason: SeedRefuseReason })))
)

export interface SsrSeedPlan {
  /**
   * Names in scope before any step: props params, the props-object name
   * (when the component takes an undestructured props object), and module
   * pure-string consts (compile-time inlined by every adapter).
   */
  baseScope: string[]
  steps: SsrSeedStep[]
  /** Ordered diagnostics whose wording comes from an authored expression or declaration. */
  refusals?: CheckedSeedRefusal[]
  /** Constructor inputs whose binding substitution would be lost by folding the step. */
  staticSignalInputs?: Record<string, { parsed: ParsedExpr; frees: string[] }>
}

/**
 * Classify one value expression against the current scope: `derived` when it
 * parses to a supported shape whose free identifiers are all `available`
 * (an unanalyzable free set — `freeIdentifiers` → null — fails safe to
 * refuse). The scope check runs over the parsed SOURCE tree, so a shadowed
 * name (`items.filter((p) => p.ok) && p`, where the trailing `p` is a
 * different, unbound reference from the callback's own param) is rejected.
 *
 * Uses `isSupportedValue`, not `isSupported`: a signal/memo initializer is an
 * ASSIGNMENT, never a render, so it's checked at VALUE position — this is
 * what admits e.g. `createSignal([{ a: 'p' }].map(t => t.a).join(','))`
 * (an object-literal array-method receiver) as `derived` instead of refuse.
 */
function classify(
  name: string,
  origin: 'signal' | 'memo' | 'prop',
  expr: string,
  parsed: ParsedExpr,
  available: ReadonlySet<string>,
): SeedCandidate {
  const refused = { kind: 'refuse', name, origin } as const
  const support = isSupportedValue(parsed)
  if (!support.supported) {
    return { ...refused, cause: 'unsupported-shape', shape: refusalShape(parsed, support.reason) }
  }
  const frees = freeIdentifiers(parsed)
  if (frees === null) return { ...refused, cause: 'unanalyzable-free-set' }
  const unbound = [...frees].filter(free => !available.has(free))
  if (unbound.length) return { ...refused, cause: 'out-of-scope-free', frees: unbound }
  return { kind: 'derived', name, origin, expr, parsed, frees: [...frees], serverRead: false }
}

/** Keep the shape detail separate from the recorder's context-dependent suggestion. */
function refusalShape(parsed: ParsedExpr, reason?: string): string | undefined {
  if (reason === 'Unsupported syntax: NewExpression') return 'a new expression'
  if (reason?.includes('Block body cannot be normalized')) return 'a block-bodied callback'
  if (reason && !reason.includes('@client')) return reason
  return parsed.kind === 'unsupported' ? undefined : parsed.kind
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
  const useSettledValue = seeds.callbackDefaults.has(`${origin}:${name}`)
  const binding = { kind: 'static', name, origin, serverRead: false, ...(useSettledValue && { useSettledValue: true as const }) } as const
  if (isJsonSeed(value)) return { ...binding, value }
  if (!allowEncoded || !hasSeedShape(value, true)) return undefined
  // Existing constant seeds can contain JS undefined. Preserve its established
  // lossless stash representation while the plan travels through JSON.
  const encoded = value === undefined ? UNDEFINED_SENTINEL : encodeUndefinedMembers(value)
  return isJsonSeed(encoded) ? { ...binding, value: encoded, encoding: 'undefined-members' } : undefined
}

/** A getter or a projection of the value it returns. */
function readsGetterValue(expr: ParsedExpr): boolean {
  if (expr.kind === 'member' || expr.kind === 'index-access') return readsGetterValue(expr.object)
  return expr.kind === 'call' && expr.callee.kind === 'identifier' && expr.args.length === 0
}

/** Finish the plan when the render IR supplies its transitive server reads. */
export function finalizeSeedReads(metadata: IRMetadata, reads: ReadonlyMap<string, unknown>): void {
  const steps = metadata.ssrSeedPlan?.steps ?? []
  let seeds: SeedEvaluation | undefined
  for (const [index, step] of steps.entries()) {
    if (step.kind === 'env-reader' || step.kind === 'unread') continue
    const serverRead = reads.has(`${step.origin}:${step.name}`)
    if (step.kind !== 'refuse') step.serverRead = serverRead
    if (!serverRead) continue
    const getterProjection = step.kind === 'derived' && step.origin === 'memo' && readsGetterValue(step.parsed)
    if (step.kind !== 'refuse' && !getterProjection) continue

    seeds ??= evaluateSeeds(metadata, { strict: true })
    const proven = staticSeedFor(step, seeds, true)
    if (!proven) continue
    // A projected aggregate needs a concrete seed for adapters that choose
    // member access from its stored shape. Scalar derivations keep their plan.
    if (getterProjection && (proven.value === null || typeof proven.value !== 'object' ||
        seeds.memos.get(step.name) === undefined)) continue
    steps[index] = { ...proven, serverRead, ...(step.loc && { loc: step.loc }) }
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
 * check like any other out-of-scope reference (fails safe to `refuse`,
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

type SeedValue = readonly SeedValueOption[]
type SeedValueOption =
  | 'primitive'
  | 'unknown'
  | { kind: 'array'; elements: SeedValue[]; exact: boolean }
  | { kind: 'record'; fields: ReadonlyMap<string, SeedValue>; hasSpread: boolean; nonEmpty: boolean }

type SeedBinding = { kind: 'getter' | 'parameter'; value: SeedValue }
type SeedBindings = ReadonlyMap<string, SeedBinding>
const primitiveSeedValue: SeedValue = ['primitive']
const unknownSeedValue: SeedValue = ['unknown']

function literalReference(value: SeedValue): boolean {
  return value.some(option => typeof option === 'object')
}

function selectedSeedValues(value: SeedValue, key: string | undefined): SeedValue {
  return value.flatMap(option => {
    if (typeof option === 'string') return unknownSeedValue
    if (option.kind === 'record') {
      const missing = option.hasSpread ? unknownSeedValue : primitiveSeedValue
      return key === undefined
        ? [...option.fields.values()].flat().concat(missing)
        : option.fields.get(key) ?? missing
    }
    if (key === 'length') return primitiveSeedValue
    if (key === undefined || !option.exact) return option.elements.flat().concat('primitive')
    return readArraySeedValue(option.elements, key)
  })
}

function readArraySeedValue(elements: SeedValue[], key: string): SeedValue {
  const index = Number(key)
  return String(index) === key ? elements[index] ?? primitiveSeedValue : primitiveSeedValue
}

type SeedMethod = { name: string; receiver: ParsedExpr; args: ParsedExpr[]; depth?: ParsedExpr }

function seedMethod(expr: ParsedExpr): SeedMethod | undefined {
  if (expr.kind === 'array-method') {
    return { name: expr.method, receiver: expr.object, args: expr.args,
      depth: expr.method === 'flat' ? expr.depthExpr : undefined }
  }
  if (expr.kind === 'call' && expr.callee.kind === 'member' &&
      !expr.callee.computed && CALLBACK_METHODS.has(expr.callee.property) && expr.args[0]?.kind === 'arrow') {
    return { name: expr.callee.property, receiver: expr.callee.object, args: expr.args }
  }
}

const searchSeedMethods: ReadonlySet<string> = new Set(['indexOf', 'lastIndexOf', 'includes'])
const copySeedMethods: ReadonlySet<string> = new Set(['filter', 'slice', 'concat', 'reverse', 'toReversed', 'sort', 'toSorted'])
const selectSeedMethods: ReadonlySet<string> = new Set(['at', 'find', 'findLast'])
const mapSeedMethods: ReadonlySet<string> = new Set(['map', 'flatMap'])
const reduceSeedMethods: ReadonlySet<string> = new Set(['reduce', 'reduceRight'])

function recordSeedValue(expr: Extract<ParsedExpr, { kind: 'object-literal' }>, values: SeedBindings): SeedValue {
  const fields = new Map<string, SeedValue>()
  let hasSpread = false
  let nonEmpty = false
  for (const prop of expr.properties) {
    if (prop.kind === 'prop') {
      fields.set(prop.key, seedValue(prop.value, values))
      nonEmpty ||= prop.key !== '__proto__'
      continue
    }
    const source = seedValue(prop.expr, values)
    if (copySeedFields(fields, source)) {
      // The union of possible fields can have keys even when one record is empty.
      nonEmpty ||= source.length > 0 && source.every(nonEmptySeedRecord)
    } else {
      hasSpread = true
      for (const [key, value] of fields) fields.set(key, value.concat(unknownSeedValue))
    }
  }
  return [{ kind: 'record', fields, hasSpread, nonEmpty }]
}

function knownSeedRecord(option: SeedValueOption): option is Extract<SeedValueOption, { kind: 'record' }> {
  return typeof option === 'object' && option.kind === 'record' && !option.hasSpread && !option.fields.has('__proto__')
}

function nonEmptySeedRecord(option: SeedValueOption): boolean {
  return knownSeedRecord(option) && option.nonEmpty
}

function copySeedFields(fields: Map<string, SeedValue>, source: SeedValue): boolean {
  if (!source.every(knownSeedRecord)) return false
  const keys = new Set(source.flatMap(record => [...record.fields.keys()]))
  for (const key of keys) {
    const before = fields.get(key) ?? primitiveSeedValue
    fields.set(key, source.flatMap(record => record.fields.get(key) ?? before))
  }
  return true
}

function methodSeedValue(method: SeedMethod, values: SeedBindings): SeedValue {
  const receiver = seedValue(method.receiver, values)
  if (selectSeedMethods.has(method.name)) return selectedSeedValues(receiver, undefined)
  if (copySeedMethods.has(method.name)) {
    return receiver.map(option => typeof option === 'object' && option.kind === 'array'
      ? { ...option, exact: false }
      : option)
  }
  if (method.name === 'flat') return flatSeedValue(receiver)
  const callback = method.args[0]
  if (callback?.kind !== 'arrow') return unknownSeedValue
  const body = seedValue(callback.body, callbackSeedBindings(method, callback, values, receiver))
  if (mapSeedMethods.has(method.name)) {
    const element = method.name === 'map' ? body : [...body, ...selectedSeedValues(body, undefined)]
    return literalReference(receiver) || literalReference(element)
      ? [{ kind: 'array', elements: [element], exact: false }]
      : unknownSeedValue
  }
  if (reduceSeedMethods.has(method.name)) return body.concat(seedValue(method.args[1], values))
  return unknownSeedValue
}

function flatSeedValue(value: SeedValue): SeedValue {
  return value.map(option => {
    if (typeof option === 'string' || option.kind !== 'array') return option
    // A dynamic depth can preserve an element or select any of its descendants.
    return { kind: 'array', elements: [possibleFlattenedElements(option.elements.flat())], exact: false }
  })
}

function possibleFlattenedElements(value: SeedValue): SeedValue {
  return value.flatMap(option => typeof option === 'object' && option.kind === 'array'
    ? [option, ...possibleFlattenedElements(option.elements.flat())]
    : [option])
}

/** Value shape for literal data and its projections. Getter entries are captured in plan order. */
function seedValue(expr: ParsedExpr | undefined, values: SeedBindings): SeedValue {
  if (!expr) return unknownSeedValue
  switch (expr.kind) {
    case 'array-literal':
      return [{ kind: 'array', elements: expr.elements.map(element => seedValue(element, values)), exact: true }]
    case 'object-literal':
      return recordSeedValue(expr, values)
    case 'member':
      return selectedSeedValues(seedValue(expr.object, values), expr.property)
    case 'index-access':
      return selectedSeedValues(seedValue(expr.object, values), staticIndexKey(expr.index) ?? undefined)
    case 'conditional':
      return [...seedValue(expr.consequent, values), ...seedValue(expr.alternate, values)]
    case 'logical':
      return [...seedValue(expr.left, values), ...seedValue(expr.right, values)]
    case 'literal':
    case 'binary':
    case 'unary':
    case 'template-literal':
      return primitiveSeedValue
    case 'identifier':
      return bindingSeedValue(values, expr.name, 'parameter')
    case 'call':
      if (expr.callee.kind === 'identifier' && expr.args.length === 0) {
        return bindingSeedValue(values, expr.callee.name, 'getter')
      }
      return callSeedValue(expr, values)
    case 'array-method':
      return callSeedValue(expr, values)
    default:
      return unknownSeedValue
  }
}

function bindingSeedValue(values: SeedBindings, name: string, kind: SeedBinding['kind']): SeedValue {
  const binding = values.get(name)
  return binding?.kind === kind ? binding.value : unknownSeedValue
}

function callSeedValue(expr: ParsedExpr, values: SeedBindings): SeedValue {
  const method = seedMethod(expr)
  return method ? methodSeedValue(method, values) : unknownSeedValue
}

function provablyPrimitive(expr: ParsedExpr, values: SeedBindings): boolean {
  switch (expr.kind) {
    case 'literal':
    case 'binary':
    case 'unary':
    case 'template-literal':
      return true
    case 'member':
    case 'index-access':
      return seedValue(expr, values).every(option => option === 'primitive')
    case 'conditional':
      return provablyPrimitive(expr.consequent, values) && provablyPrimitive(expr.alternate, values)
    default:
      return false
  }
}

function shadowSeedBindings(values: SeedBindings, names: Iterable<string>): Map<string, SeedBinding> {
  const visible = new Map(values)
  for (const name of names) visible.delete(name)
  return visible
}

function callbackSeedBindings(method: SeedMethod, callback: Extract<ParsedExpr, { kind: 'arrow' }>,
  values: SeedBindings, receiver: SeedValue): SeedBindings {
  const visible = shadowSeedBindings(values, callback.params)
  // A callback receives an existing item, whereas an index may miss the array.
  const element = receiver.flatMap(option => typeof option === 'object' && option.kind === 'array'
    ? option.elements.flat()
    : unknownSeedValue)
  let inputs = [element, primitiveSeedValue, receiver]
  if (method.name === 'sort' || method.name === 'toSorted') inputs = [element, element]
  if (reduceSeedMethods.has(method.name)) {
    const initial = method.args[1] ? seedValue(method.args[1], values) : element
    inputs = [initial, element, primitiveSeedValue, receiver]
  }
  callback.params.forEach((name, index) => {
    if (inputs[index]) visible.set(name, { kind: 'parameter', value: inputs[index] })
  })
  return visible
}

type SeedConsumer = 'seed-or-receiver' | 'strict-primitive' | 'test' | 'other'

function unsafeLiteralValue(expr: ParsedExpr, values: SeedBindings, use: SeedConsumer): boolean {
  if (use !== 'test' && use !== 'other') return false
  const value = seedValue(expr, values)
  if (!literalReference(value)) return false
  if (use === 'other') return true
  // Empty collections have different truthiness across template engines.
  return !value.every(option => {
    if (typeof option === 'string') return option === 'primitive'
    return option.kind === 'array' ? option.exact && option.elements.length > 0 : nonEmptySeedRecord(option)
  })
}

/** Literal references can be projected, stored or tested when their truthiness is portable. */
function unsafeLiteralConsumer(expr: ParsedExpr, values: SeedBindings, use: SeedConsumer = 'seed-or-receiver'): boolean {
  if (unsafeLiteralValue(expr, values, use)) return true
  // Closed data is constructed as a single value, including any nested literals.
  if (isLiteralData(expr)) return false
  switch (expr.kind) {
    case 'conditional':
      return unsafeLiteralConsumer(expr.test, values, 'test') ||
        unsafeLiteralBranch(expr.consequent, values, use) || unsafeLiteralBranch(expr.alternate, values, use)
    case 'logical':
      return unsafeLiteralBranch(expr.left, values, use) || unsafeLiteralBranch(expr.right, values, use)
    case 'unary':
      return unsafeLiteralConsumer(expr.argument, values, expr.op === '!' ? 'test' : 'other')
    case 'member':
      return unsafeLiteralConsumer(expr.object, values)
    case 'index-access':
      return unsafeLiteralConsumer(expr.object, values) || unsafeLiteralConsumer(expr.index, values, 'other')
    case 'binary':
      return unsafeBinaryOperands(expr, values)
    case 'object-literal':
      return unsafeRecordOperands(expr, values)
    case 'call':
    case 'array-method': {
      const method = seedMethod(expr)
      if (method) return unsafeMethodOperands(method, values)
      return unsafeCallOperands(expr, values)
    }
    default:
      return unsafeOtherOperands(expr, values)
  }
}

function unsafeRecordOperands(expr: Extract<ParsedExpr, { kind: 'object-literal' }>, values: SeedBindings): boolean {
  return expr.properties.some(prop => {
    if (prop.kind === 'prop') return unsafeLiteralConsumer(prop.value, values, 'other')
    // Spreading a known record reads its own fields. Its new container is
    // checked at the enclosing consumer, just like a member read's result.
    const use = seedValue(prop.expr, values).every(knownSeedRecord) ? 'seed-or-receiver' : 'other'
    return unsafeLiteralConsumer(prop.expr, values, use)
  })
}

function unsafeLiteralBranch(expr: ParsedExpr, values: SeedBindings, use: SeedConsumer): boolean {
  return unsafeLiteralConsumer(expr, values, use === 'strict-primitive' ? 'other' : use)
}

function unsafeBinaryOperands(expr: Extract<ParsedExpr, { kind: 'binary' }>, values: SeedBindings): boolean {
  const strict = expr.op === '===' || expr.op === '!=='
  const use = (other: ParsedExpr) => strict && provablyPrimitive(other, values) ? 'strict-primitive' : 'other'
  return unsafeLiteralConsumer(expr.left, values, use(expr.right)) ||
    unsafeLiteralConsumer(expr.right, values, use(expr.left))
}

function unsafeCallOperands(expr: ParsedExpr, values: SeedBindings): boolean {
  if (expr.kind === 'call' && expr.callee.kind === 'member') {
    return unsafeLiteralConsumer(expr.callee.object, values, 'other') ||
      expr.args.some(arg => unsafeLiteralConsumer(arg, values, 'other'))
  }
  return unsafeOtherOperands(expr, values)
}

function unsafeMethodOperands(method: SeedMethod, values: SeedBindings): boolean {
  const receiver = seedValue(method.receiver, values)
  if (receiver.some(option => typeof option === 'object' && option.kind === 'record')) return true
  const use = arraySeedMethod(method.name) ? 'seed-or-receiver' : 'other'
  if (unsafeLiteralConsumer(method.receiver, values, use)) return true
  if (searchSeedMethods.has(method.name) || method.name === 'join') {
    // These methods compare or coerce the elements, rather than just projecting them.
    if (literalReference(selectedSeedValues(receiver, undefined))) return true
  }
  if (method.depth && unsafeLiteralConsumer(method.depth, values, 'other')) return true
  return method.args.some((arg, index) => unsafeMethodArgument(method, arg, index, values, receiver))
}

function arraySeedMethod(name: string): boolean {
  return CALLBACK_METHODS.has(name) || copySeedMethods.has(name) || selectSeedMethods.has(name) ||
    searchSeedMethods.has(name) || name === 'join' || name === 'flat'
}

function unsafeMethodArgument(method: SeedMethod, arg: ParsedExpr, index: number, values: SeedBindings, receiver: SeedValue): boolean {
  if (index !== 0 || arg.kind !== 'arrow' || !CALLBACK_METHODS.has(method.name)) {
    return unsafeLiteralConsumer(arg, values, 'other')
  }
  const visible = callbackSeedBindings(method, arg, values, receiver)
  const use = mapSeedMethods.has(method.name) || reduceSeedMethods.has(method.name) ? 'seed-or-receiver' : 'other'
  return unsafeLiteralConsumer(arg.body, visible, use) ||
    (arg.defaults ?? []).some(init => init && unsafeLiteralConsumer(init, visible, 'other'))
}

function unsafeOtherOperands(expr: ParsedExpr, values: SeedBindings): boolean {
  let root = true
  let unsafe = false
  // Delegate the default case's child enumeration (including callback scope)
  // to the ParsedExpr walker. The recursive call handles each edge's own use.
  mapParsedExpr(expr, (child, enclosing) => {
    if (root) {
      root = false
      return null
    }
    unsafe ||= unsafeLiteralConsumer(child, enclosing.size ? shadowSeedBindings(values, enclosing) : values, 'other')
    return child
  })
  return unsafe
}

/**
 * The expression a memo seeds from: the returned expression, as the analyzer
 * read it from the callback node (#3510). A body that must be called as a
 * whole seeds from the analyzer's fold of its statements into one expression
 * when there is one (#3523); `''` otherwise.
 */
function memoSeedExpr(memo: IRMetadata['memos'][number]): string {
  if (!memo.bodyExprIsCall) return memo.bodyExpr?.trim() ?? ''
  return memo.parsed ? stringifyParsedExpr(memo.parsed) : ''
}

function missingMemoSeedCause(memo: IRMetadata['memos'][number]): SeedRefuseCause {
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
function dependentPropDefaultSteps(metadata: IRMetadata, inlined: ReadonlySet<string>) {
  const available = propDefaultScope(metadata, inlined)
  const steps: Extract<SsrSeedStep, { kind: 'derived' }>[] = []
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

/** Classify seeds from metadata. Render reads and diagnostics are settled on the live IR. */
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
  const steps: SeedCandidate[] = []
  // The static seeds, evaluated once and only when a constant step needs them.
  let seeds: SeedEvaluation | undefined
  const staticSeeds = (): SeedEvaluation => (seeds ??= evaluateSeeds(metadata, { strict: true }))

  const staticSignalInputs: NonNullable<SsrSeedPlan['staticSignalInputs']> = Object.create(null)
  function fold(step: SeedCandidate, signal?: IRMetadata['signals'][number]): SeedCandidate {
    if (step.kind !== 'derived') return step
    const evaluated = staticSeeds()
    const key = `${step.origin}:${step.name}`
    if (!step.frees.every(free => inlined.has(free)) &&
        !evaluated.emptyArrayCallbacks.has(key) && !evaluated.callbackDefaults.has(key)) return step
    const proven = staticSeedFor(step, evaluated, true)
    if (!proven) {
      return evaluated.callbackDefaults.has(key)
        ? { kind: 'refuse', origin: step.origin, name: step.name, cause: 'unsupported-shape', shape: 'a callback default without a provable static result' }
        : step
    }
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
        steps.push({ kind: 'env-reader', name: signal.getter, reader: { ...reader, methods: [...reader.methods] } })
        available.add(signal.getter)
        continue
      }
    }
    const expr = signal.initialValue.trim()
    const step: SeedCandidate =
      // An elided async-factory value (#3245): `signal.getter` is a
      // synthesized internal name nothing in the source ever references
      // (see `isElidedFactoryGetter`'s docstring). Forced `refuse` (never
      // `derived`) so an adapter that seeds `derived` steps in-template
      // (Jinja/Erb/Pebble's `generateDerivedMemoSeed`) can't emit a
      // `{% set __bfGet_x = ... %}` for it — the invariant "one step per
      // signal" still holds (the name stays out of every backend's
      // rendered output; only ITS OWN classify outcome is overridden, not
      // the name's presence in `steps`/`available` for other signals'
      // scope checks).
      expr === '' || isElidedFactoryGetter(signal)
        ? { kind: 'refuse', name: signal.getter, origin: 'signal', cause: expr === '' ? 'empty-init' : 'elided-getter' }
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
            // rule), rejecting an otherwise-derivable signal (#2696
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
    const step: SeedCandidate =
      expr === ''
        ? { kind: 'refuse', name: memo.name, origin: 'memo', cause: missingMemoSeedCause(memo) }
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
  const plan: SsrSeedPlan = { baseScope, steps: steps.map(seedStep) }
  if (Object.keys(staticSignalInputs).length) plan.staticSignalInputs = { ...staticSignalInputs }
  return plan
}

/** Retain the diagnostic details after retrying scope failures. */
function seedStep(candidate: SeedCandidate): SsrSeedStep {
  if (candidate.kind !== 'refuse') return candidate
  const { cause, ...step } = candidate
  if (cause === 'elided-getter') return { ...step, reason: refusalReasons[cause], shape: 'an elided getter' }
  if (cause === 'empty-init') return { ...step, reason: refusalReasons[cause], shape: 'an empty initializer' }
  return { ...step, reason: refusalReasons[cause] }
}

/** Retry scope failures with closed module data and source-earlier memo dependencies. */
function widenSeedSteps(metadata: IRMetadata, steps: SeedCandidate[], baseScope: string[],
  locals: ReadonlyMap<string, ParsedExpr>, inlined: ReadonlySet<string>, seeds: () => SeedEvaluation): void {
  if (!steps.some(step => step.kind === 'refuse' && step.cause === 'out-of-scope-free')) return
  const data = moduleLiteralData(metadata, inlined)
  const memoByName = new Map(metadata.memos.map(m => [m.name, m]))
  const signals = new Map(metadata.signals.map(s => [s.getter, s]))
  const getterValues = new Map<string, SeedBinding>()
  const available = new Set(baseScope)
  const placed = new Set<SeedCandidate>()
  const ordered: SeedCandidate[] = []
  const memoSteps = new Map(steps.filter(s => s.kind !== 'env-reader' && s.origin === 'memo').map(s => [s.name, s]))

  function seedExpression(step: SeedCandidate): ParsedExpr | undefined {
    if (step.kind === 'env-reader' || step.origin === 'prop') return
    if (step.kind === 'derived') return step.parsed
    const source = step.origin === 'signal' ? signals.get(step.name)?.parsed : memoByName.get(step.name)?.parsed
    if (!source) return
    const local = resolveThroughLocalConsts(source, locals)
    const substituted = resolveThroughLocalConsts(local, data)
    return substituted === local ? local : foldLiteralReads(substituted)
  }

  function candidate(step: SeedCandidate): ParsedExpr | undefined {
    if (step.kind !== 'refuse' || step.cause !== 'out-of-scope-free') return
    const values = step.origin === 'signal' ? seeds().signals : seeds().memos
    // A strict result already decides this step, even when it is lossy in JSON.
    if (values.has(step.name) && !holdsUnresolved(values.get(step.name))) return
    return seedExpression(step)
  }

  function rememberGetter(step: SeedCandidate, parsed: ParsedExpr | undefined, values: Map<string, SeedBinding>): void {
    if (step.kind === 'env-reader' || step.origin === 'prop') return
    // Stash seeds can hold the original module object too, even if a
    // strict static value or a veto kept the expression out of the template.
    const value = seedValue(parsed ?? seedExpression(step), values)
    if (literalReference(value)) values.set(step.name, { kind: 'getter', value })
  }

  function place(step: SeedCandidate, parsed?: ParsedExpr) {
    let result = step
    if (step.kind === 'refuse' && parsed) {
      const widened = classify(step.name, step.origin, stringifyParsedExpr(parsed), parsed, available)
      if (widened.kind === 'derived') result = { ...widened, widened: true }
      else if (widened.kind === 'refuse' && widened.cause === 'out-of-scope-free') result = widened
    }
    rememberGetter(step, parsed, getterValues)
    available.add(step.name)
    placed.add(step)
    ordered.push(result)
  }

  // Commit a dependency chain only when the whole chain precedes the signal
  // in source and can be seeded. A cycle or forward read keeps the old order.
  function scheduleMemo(name: string, consumer: SourceLocation | undefined,
    pending: Map<SeedCandidate, ParsedExpr | undefined>, values: Map<string, SeedBinding>): boolean {
    if (available.has(name)) return true
    const step = memoSteps.get(name)
    if (!step) return false
    if (pending.has(step)) return true
    const loc = memoByName.get(name)?.loc
    if (!loc || !before(loc, consumer)) return false
    const parsed = candidate(step)
    const frees = parsed ? freeIdentifiers(parsed) : step.kind === 'derived' ? step.frees : []
    if (step.kind === 'refuse' && !staticSeedFor(step, seeds()) && (!parsed || !isSupportedValue(parsed).supported)) return false
    if (!frees || ![...frees].every(free => scheduleMemo(free, loc, pending, values))) return false
    if (parsed && unsafeLiteralConsumer(parsed, values)) return false
    rememberGetter(step, parsed, values)
    pending.set(step, parsed)
    return true
  }

  for (const step of steps) {
    if (placed.has(step)) continue
    const parsed = candidate(step)
    if (step.kind === 'refuse' && step.origin === 'signal' && parsed && isSupportedValue(parsed).supported) {
      const pending = new Map<SeedCandidate, ParsedExpr | undefined>()
      // Inspect source-earlier memos in tentative plan order. A veto rejects
      // both the widened seed and the reordering it would have required.
      const values = new Map(getterValues)
      const frees = freeIdentifiers(parsed)
      if (frees && [...frees].every(free => scheduleMemo(free, signals.get(step.name)?.loc, pending, values)) &&
          !unsafeLiteralConsumer(parsed, values)) {
        for (const [memo, body] of pending) place(memo, body)
        place(step, parsed)
        continue
      }
    }
    place(step, parsed && !unsafeLiteralConsumer(parsed, getterValues) ? parsed : undefined)
  }
  steps.splice(0, steps.length, ...ordered)
}

function before(a: SourceLocation, b?: SourceLocation): boolean {
  return !!b && (a.start.line < b.start.line || (a.start.line === b.start.line && a.start.column < b.start.column))
}

/** Append getter aliases after the declarations they can reference. */
function appendGetterAliasSteps(metadata: IRMetadata, steps: SeedCandidate[], available: Set<string>): void {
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

function attachDeclarationLocations(metadata: IRMetadata, steps: SeedCandidate[]) {
  const locations = new Map<string, SourceLocation | undefined>()
  for (const prop of metadata.propsParams) locations.set('prop:' + prop.name, prop.defaultLoc)
  for (const signal of metadata.signals) locations.set('signal:' + signal.getter, signal.loc)
  for (const local of metadata.localConstants ?? []) {
    locations.set((local.propsDestructure ? 'prop:' : 'memo:') + local.name, local.loc)
  }
  for (const memo of metadata.memos) locations.set('memo:' + memo.name, memo.loc)
  for (const step of steps) {
    const loc = locations.get((step.kind === 'env-reader' ? 'signal' : step.origin) + ':' + step.name)
    if (loc) step.loc = loc
  }
}
