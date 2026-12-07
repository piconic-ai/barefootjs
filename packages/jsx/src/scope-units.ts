/**
 * Scope units (spec/scope-ids.md "Units", spec/compiler.md "Scope units").
 *
 * A scope id is spelled with the unit its instance belongs to: the document,
 * a `<Region>`, a `data-bf-permanent` node. The compiler is the one place that
 * sees those boundaries, so it decides, once and from the IR, what every
 * backend needs:
 *
 * - which unit each component call is written in, or opens (`IRComponent.inUnit`
 *   / `opens`) and which loops surround it (`rowPath`);
 * - which calls are arguments of another component call (`passedVia`), since
 *   the callee decides where such a call renders;
 * - where each component renders what it receives, and which unit its own root
 *   element opens (`IRMetadata.scopeUnits`);
 * - which props of a marked call cannot reach an independent root
 *   (`unsendableProps`).
 *
 * `resolveCallUnit` combines the caller's and the callee's facts into the
 * unit a call's instance renders in, for a backend that has the callees'
 * metadata (the same file, or every compiled component of a build).
 *
 * The walk threads an immutable `UnitScope`, as `BindingScope` is threaded; the
 * only state that outlives a node is the accumulator for the slot reads and
 * for the literal permanent keys seen so far.
 */

import type { TemplateAdapter } from './adapters/interface.ts'
import { createError, ErrorCodes } from './errors.ts'
import { parseExpression } from './expression-parser.ts'
import { walkIR, type ComponentVisitContext, type VisitContext } from './ir-to-client-js/walker.ts'
import { BindingScope } from './scope/binding-scope.ts'
import { isServerOnlyComponent } from './server-component.ts'
import { importedClientComponents } from './server-component-boundary.ts'
import { unsendableContext, unsendablePropsOf, type UnsendableContext } from './unsendable-props.ts'
import type {
  AttrValue,
  CompilerError,
  ComponentIR,
  IRAsync,
  IRComponent,
  IRConditional,
  IRElement,
  IRExpression,
  IRIfStatement,
  IRLoop,
  IRNode,
  IRPermanentKey,
  IRPlacedVia,
  IRRowPathStep,
  IRScopeUnit,
  IRScopeUnits,
  IRSlotPlacement,
  SourceLocation,
} from './types.ts'

// =============================================================================
// Reading a unit off a node
// =============================================================================

const PERMANENT_ATTR = 'data-bf-permanent'

/** A key written as a string the compiler can read, or one that is evaluated at render; null when `value` names no key. */
function keyOfValue(value: AttrValue | undefined): IRPermanentKey | null {
  if (!value) return null
  if (value.kind === 'literal') return value.value === '' ? null : { kind: 'literal', value: value.value }
  if (value.kind === 'template') return { kind: 'dynamic', value }
  if (value.kind !== 'expression') return null
  const parsed = value.parsed
  if (parsed?.kind === 'literal' && typeof parsed.value === 'string') {
    return parsed.value === '' ? null : { kind: 'literal', value: parsed.value }
  }
  return { kind: 'dynamic', value }
}

interface NamedValue {
  name: string
  value: AttrValue
  freeIdentifiers?: ReadonlySet<string>
}

interface ReadPermanent {
  unit: IRScopeUnit
  /** The names a dynamic key reads: evaluated where the unit's calls are, so no binding between may hide them. */
  names: ReadonlySet<string>
}

const NO_NAMES: ReadonlySet<string> = new Set()

/**
 * A marker computed at render may evaluate to an empty string, which the
 * router reads as no marker: the node's `id` is then the key. Carry the `id`
 * so a backend evaluating the key keeps that fallback, and its names, so a
 * loop that hides one is found.
 */
function dynamicKey(own: IRPermanentKey & { kind: 'dynamic' }, marker: NamedValue, idAttr: NamedValue | undefined): ReadPermanent {
  const fallback = idAttr && keyOfValue(idAttr.value) ? idAttr.value : undefined
  const names = new Set([...(marker.freeIdentifiers ?? NO_NAMES), ...(fallback ? (idAttr?.freeIdentifiers ?? NO_NAMES) : NO_NAMES)])
  return { unit: { kind: 'permanent', key: fallback ? { ...own, fallback } : own }, names }
}

/**
 * The permanent unit an element's attributes or a call's props open, the way
 * the router reads it (`permanentKey`, `packages/router/src/morph.ts`): the
 * value of `data-bf-permanent`, else the `id`. A node with neither key is
 * ordinary content to the router and opens no unit. A spread may carry the
 * attribute; the compiler cannot see it, and the spec leaves it out of the
 * units.
 */
function readPermanent(attrs: readonly NamedValue[]): ReadPermanent | undefined {
  const marker = attrs.find(a => a.name === PERMANENT_ATTR)
  if (!marker) return undefined
  const idAttr = attrs.find(a => a.name === 'id')
  const own = keyOfValue(marker.value)
  if (own?.kind === 'dynamic') return dynamicKey(own, marker, idAttr)
  const key = own ?? keyOfValue(idAttr?.value)
  if (!key) return undefined
  return { unit: { kind: 'permanent', key }, names: (own ? marker : idAttr)?.freeIdentifiers ?? NO_NAMES }
}

/** The unit `el` opens, with the names a dynamic key reads: a `<Region>` host, else a permanent node. At one element the region wins: the router matches permanent nodes inside a swap, never the swap host. */
function readElementUnit(el: IRElement): ReadPermanent | undefined {
  if (el.regionId !== undefined) return { unit: { kind: 'region', id: el.regionId }, names: NO_NAMES }
  return readPermanent(el.attrs)
}

/** The unit `el` opens. */
export function unitOpenedByElement(el: IRElement): IRScopeUnit | undefined {
  return readElementUnit(el)?.unit
}

/** The unit a call opens: `data-bf-permanent` written on the call. */
export function unitOpenedByCall(call: Pick<IRComponent, 'props'>): IRScopeUnit | undefined {
  return readPermanent(call.props)?.unit
}

// =============================================================================
// The walk
// =============================================================================

/** The binding scope a dynamic key was written in, to tell a name a later loop hides. */
interface KeyOrigin {
  names: ReadonlySet<string>
  bindings: BindingScope
  /** The key is on the root element: its calls are the host's own, so no binding can hide it from them. */
  atRoot: boolean
}

interface UnitScope {
  /**
   * The innermost unit opened strictly below the root element and below the
   * nearest argument boundary: the units written around that boundary are the
   * `outer` of its link.
   */
  readonly below?: IRScopeUnit
  /** The unit the root element this node is under opens: a slot read falls back to it, branch by branch. */
  readonly root?: IRScopeUnit
  /** Where the innermost unit's dynamic key was written; absent when that unit has none. */
  readonly origin?: KeyOrigin
  readonly via: readonly IRPlacedVia[]
  readonly rows: readonly IRRowPathStep[]
  readonly bindings: BindingScope
}

interface PassState {
  slots: IRSlotPlacement[]
  /** The literal permanent keys seen so far in this file, and where. */
  keys: Map<string, SourceLocation>
  /** Where BF120 and BF122 are reported. */
  errors: CompilerError[]
  /** The unit(s) the rendered root element(s) open: the component's own. */
  roots: Array<IRScopeUnit | undefined>
  /** Calls marked by what this body shows (`opens`, `inUnit`, `passedVia`). */
  marked: IRComponent[]
  /** Calls with props that cannot cross, written where nothing in this body marks them: a known callee's own root can still. */
  unmarked: IRComponent[]
  names: UnsendableContext
}

type Visit<N extends IRNode> = VisitContext<UnitScope, N>

function sameUnit(a: IRScopeUnit | undefined, b: IRScopeUnit | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** `scope` inside `unit`. A root element's own unit is the host's, so it does not count as below. */
function enterUnit(scope: UnitScope, read: ReadPermanent, atRoot: boolean): UnitScope {
  const { unit } = read
  const dynamic = unit.kind === 'permanent' && unit.key.kind === 'dynamic'
  return {
    ...scope,
    ...(atRoot ? { root: unit } : {}),
    below: atRoot ? scope.below : unit,
    origin: dynamic ? { names: read.names, bindings: scope.bindings, atRoot } : undefined,
  }
}

function rowStep(loop: IRLoop): IRRowPathStep {
  const key = loop.key && loop.key.trim() ? loop.key : null
  return {
    key,
    ...(key ? { keyParsed: parseExpression(key.trim()) } : {}),
    index: loop.index,
  }
}

/** The link for an argument written at `scope` of the call to `component`. */
function linkAt(component: string, slot: string, scope: UnitScope): IRPlacedVia {
  return { component, slot, ...(scope.below ? { outer: scope.below } : {}) }
}

function placement(slot: string, scope: UnitScope, extraVia?: IRPlacedVia): IRSlotPlacement {
  const via = extraVia ? [extraVia, ...scope.via] : scope.via
  return {
    slot,
    ...(scope.below ? { unit: scope.below } : {}),
    ...(scope.root ? { root: scope.root } : {}),
    ...(via.length > 0 ? { via: [...via] } : {}),
  }
}

/** Record the literal permanent key `unit` opens at `loc`; a second one in the file is BF120. */
function registerKey(state: PassState, unit: IRScopeUnit | undefined, loc: SourceLocation): void {
  if (unit?.kind !== 'permanent' || unit.key.kind !== 'literal') return
  const key = unit.key.value
  const first = state.keys.get(key)
  if (first === undefined) {
    state.keys.set(key, loc)
    return
  }
  state.errors.push(createError(ErrorCodes.DUPLICATE_PERMANENT_KEY, loc, {
    severity: 'error',
    message:
      `Two \`data-bf-permanent\` nodes in this file have the key "${key}" (the first is at line ${first.start.line}): ` +
      'the router keeps one live node per key, and the ids of the two would share a unit.',
    suggestion: { message: 'Give each permanent node its own key, or render only one of them at a time (in the branches of a conditional).' },
  }))
}

function elementVisitor(state: PassState): (ctx: Visit<IRElement>) => void {
  return ({ node, scope, descend }) => {
    const read = readElementUnit(node)
    if (node.needsScope) state.roots.push(read?.unit)
    if (!read) return descend()
    registerKey(state, read.unit, node.loc)
    descend(enterUnit(scope, read, node.needsScope))
  }
}

/** A dynamic key that a binding between its node and `call` hides: the names it reads no longer mean what they meant. */
function shadowedKeyNames(scope: UnitScope): string[] {
  const origin = scope.origin
  if (!origin || origin.atRoot) return []
  return [...origin.names].filter(name => scope.bindings.lookup(name)?.frame !== origin.bindings.lookup(name)?.frame)
}

function reportShadowedKey(state: PassState, call: IRComponent, names: string[]): void {
  const list = names.map(n => `\`${n}\``).join(', ')
  state.errors.push(createError(ErrorCodes.PERMANENT_KEY_SHADOWED, call.loc, {
    severity: 'error',
    message:
      `<${call.name}> is inside a \`data-bf-permanent\` node whose key reads ${list}, but a loop or callback in between binds the same name: ` +
      'the unit of this call would be named from the inner value, not the one the key was written with.',
    suggestion: { message: 'Rename the loop or callback binding, or compute the key once outside the loop and read that name.' },
  }))
}

/** Set the unit facts of `call`; `scope` is where it is written. */
function annotateCall(state: PassState, call: IRComponent, scope: UnitScope, opens: IRScopeUnit | undefined): void {
  if (opens) call.opens = opens
  if (scope.below) call.inUnit = scope.below
  if (scope.via.length > 0) call.passedVia = [...scope.via]
  if (scope.rows.length > 0) call.rowPath = [...scope.rows]
  const names = shadowedKeyNames(scope)
  if (names.length > 0) reportShadowedKey(state, call, names)
  const unsendable = unsendablePropsOf(call, state.names, scope.bindings)
  if (unsendable.length === 0) return
  call.unsendableProps = unsendable
  if (opens || scope.below || scope.via.length > 0) state.marked.push(call)
  else state.unmarked.push(call)
}

function componentVisitor(state: PassState): (ctx: ComponentVisitContext<UnitScope>) => void {
  return ({ node, scope, walk }) => {
    const read = readPermanent(node.props)
    annotateCall(state, node, scope, read?.unit)
    for (const prop of node.props) {
      if (prop.forwardsSlot !== undefined) {
        state.slots.push(placement(prop.forwardsSlot, scope, linkAt(node.name, prop.name, scope)))
      }
    }
    registerKey(state, read?.unit, node.loc)
    const inner = read ? enterUnit(scope, read, false) : scope
    const argument = (slot: string): UnitScope => ({ ...inner, below: undefined, via: [linkAt(node.name, slot, inner), ...inner.via] })
    for (const child of node.children) walk(child, argument('children'))
    for (const prop of node.props) {
      if (prop.value.kind !== 'jsx-children') continue
      for (const child of prop.value.children) walk(child, argument(prop.name))
    }
  }
}

function loopVisitor(): (ctx: Visit<IRLoop>) => void {
  return ({ node, scope, walk }) => {
    const row: UnitScope = { ...scope, rows: [...scope.rows, rowStep(node)], bindings: scope.bindings.enterLoopRow(node) }
    for (const child of node.children) walk(child, row)
    for (const seg of node.flatMapCallback?.segments ?? []) if (seg.kind === 'jsx') walk(seg.ir, row)
    for (const seg of node.preamble?.segments ?? []) if (seg.kind === 'jsx') walk(seg.ir, row)
  }
}

/** Walk the branches of a conditional: at most one renders, so a key in one does not repeat a key in another. */
function walkExclusive(
  state: PassState,
  branches: ReadonlyArray<IRNode | null | undefined>,
  scope: UnitScope,
  walk: (node: IRNode, scope: UnitScope) => void,
): void {
  const before = state.keys
  const merged = new Map(before)
  for (const branch of branches) {
    if (!branch) continue
    state.keys = new Map(before)
    walk(branch, scope)
    for (const [key, loc] of state.keys) merged.set(key, loc)
  }
  // `before` is the map every later component of the file is checked against.
  for (const [key, loc] of merged) before.set(key, loc)
  state.keys = before
}

function buildVisitor(state: PassState) {
  return {
    element: elementVisitor(state),
    component: componentVisitor(state),
    loop: loopVisitor(),
    expression: ({ node, scope }: Visit<IRExpression>) => {
      if (node.slotRead !== undefined) state.slots.push(placement(node.slotRead, scope))
    },
    conditional: ({ node, scope, walk }: Visit<IRConditional>) => walkExclusive(state, [node.whenTrue, node.whenFalse], scope, walk),
    ifStatement: ({ node, scope, walk }: Visit<IRIfStatement>) => walkExclusive(state, [node.consequent, node.alternate], scope, walk),
    async: ({ node, scope, walk }: Visit<IRAsync>) => {
      walk(node.fallback, scope)
      for (const child of node.children) walk(child, scope)
    },
  }
}

/** The unit every rendered root element opens, when they agree; `varies` when some differ, so only a render knows. */
function rootUnitOf(roots: ReadonlyArray<IRScopeUnit | undefined>): { root?: IRScopeUnit; varies: boolean } {
  const [first] = roots
  if (roots.every(r => sameUnit(r, first))) return first ? { root: first, varies: false } : { varies: false }
  return { varies: true }
}

/**
 * Annotate one component's calls and set its `metadata.scopeUnits`; literal
 * permanent keys accumulate in `keys` across the components of a file.
 */
function annotateComponent(ir: ComponentIR, keys: Map<string, SourceLocation>, errors: CompilerError[]): PassState {
  const state: PassState = { slots: [], keys, errors, roots: [], marked: [], unmarked: [], names: unsendableContext(ir.metadata) }
  const scope: UnitScope = { via: [], rows: [], bindings: BindingScope.forComponent(ir.metadata.propsObjectName) }
  walkIR<UnitScope>(ir.root, scope, buildVisitor(state))
  const { root, varies } = rootUnitOf(state.roots)
  ir.metadata.scopeUnits = { ...(root ? { root } : {}), ...(varies ? { rootVaries: true } : {}), slots: state.slots }
  return state
}

// =============================================================================
// Resolving a call's unit
// =============================================================================

/**
 * The scope-unit facts of the components a backend can see, by name. Absent
 * (`undefined`) means the component is unknown: not compiled with this build.
 */
export type ScopeUnitsLookup = (component: string) => IRScopeUnits | undefined

/**
 * The unit a call's instance renders in.
 *
 * - `host`: no unit of its own; it is in the unit of the instance that hosts it;
 * - `unit`: a unit the call site can name (a region, a literal permanent key, or a
 *   dynamic key written in the call's own body);
 * - `unit-at-render`: a unit a callee opens whose key is computed from that
 *   callee's own data, so only its render knows the tag;
 * - `unknown`: a callee is not known, or two reads of one slot disagree. When
 *   the call is written in, or opens, a unit (`lexical`), the instance is in
 *   it or in one nested deeper, so it is not in its host's unit whatever the
 *   callee does.
 */
export type ResolvedUnit =
  | { kind: 'host' }
  | { kind: 'unit'; unit: IRScopeUnit }
  | { kind: 'unit-at-render'; unit: IRScopeUnit }
  | { kind: 'unknown'; reason: 'callee' | 'ambiguous'; lexical?: IRScopeUnit }

const HOST: ResolvedUnit = { kind: 'host' }

/** A unit written in a callee's body: its dynamic key is the callee's own. */
function ownedByCallee(unit: IRScopeUnit): ResolvedUnit {
  return unit.kind === 'permanent' && unit.key.kind === 'dynamic'
    ? { kind: 'unit-at-render', unit }
    : { kind: 'unit', unit }
}

/** A unit written in the calling body, where a dynamic key is evaluated. */
function ownedByCaller(unit: IRScopeUnit): ResolvedUnit {
  return { kind: 'unit', unit }
}

function agreed(results: readonly ResolvedUnit[]): ResolvedUnit {
  const [first] = results
  if (!first) return HOST
  return results.every(r => JSON.stringify(r) === JSON.stringify(first)) ? first : { kind: 'unknown', reason: 'ambiguous' }
}

/**
 * The unit content lands in, from the units and calls around it, innermost
 * first: the unit written inside the nearest argument boundary, then what the
 * callee of that boundary places it in, then the unit written around that call,
 * and so on out. This is the order the units nest in the rendered DOM; the first
 * that names a unit decides.
 */
function unitAround(
  below: IRScopeUnit | undefined,
  via: readonly IRPlacedVia[] | undefined,
  lookup: ScopeUnitsLookup,
  seen: ReadonlySet<string>,
  owned: (unit: IRScopeUnit) => ResolvedUnit,
): ResolvedUnit {
  if (below) return owned(below)
  for (const link of via ?? []) {
    const placed = resolveSlot(link, lookup, seen)
    if (placed.kind !== 'host') return placed
    if (link.outer) return owned(link.outer)
  }
  return HOST
}

/** What one read of a slot resolves to: the units around it, else the root of the branch it is in. */
function resolveRead(read: IRSlotPlacement, lookup: ScopeUnitsLookup, seen: ReadonlySet<string>): ResolvedUnit {
  const around = unitAround(read.unit, read.via, lookup, seen, ownedByCallee)
  if (around.kind !== 'host') return around
  return read.root ? ownedByCallee(read.root) : HOST
}

function resolveSlot(link: IRPlacedVia, lookup: ScopeUnitsLookup, seen: ReadonlySet<string>): ResolvedUnit {
  const callee = lookup(link.component)
  if (!callee) return { kind: 'unknown', reason: 'callee' }
  const visit = `${link.component}\0${link.slot}`
  if (seen.has(visit)) return { kind: 'unknown', reason: 'ambiguous' }
  const next = new Set(seen).add(visit)
  return agreed(callee.slots.filter(read => read.slot === link.slot).map(read => resolveRead(read, lookup, next)))
}

type CallFacts = Pick<IRComponent, 'name' | 'opens' | 'inUnit' | 'passedVia'>

/** The innermost unit a call shows around itself, without its callee: the one an unknown callee still sits in. */
function lexicalUnit(call: CallFacts): IRScopeUnit | undefined {
  return call.opens ?? call.inUnit ?? call.passedVia?.find(link => link.outer)?.outer
}

/**
 * The unit `call`'s instance renders in, from the facts the compiler put on
 * the call and on its callee. The order is the order of nesting in the
 * rendered DOM, deepest first: the callee's own root element, the unit the call
 * opens, then the units around the call and the places the callees of the calls
 * it is an argument of put it (`unitAround`), and last the host's.
 *
 * The runtime rule still holds for `unknown` (an instance adopts a received id
 * only if it belongs to its own unit); this is the part a backend can decide
 * before it renders.
 */
export function resolveCallUnit(call: CallFacts, lookup: ScopeUnitsLookup): ResolvedUnit {
  const resolved = resolveKnown(call, lookup)
  const lexical = lexicalUnit(call)
  return resolved.kind === 'unknown' && lexical ? { lexical, ...resolved } : resolved
}

/** The unit around a call, from the call alone: the one it opens, else the units around it and where its slots are placed. */
function unitAroundCall(call: CallFacts, lookup: ScopeUnitsLookup): ResolvedUnit {
  if (call.opens) return ownedByCaller(call.opens)
  return unitAround(call.inUnit, call.passedVia, lookup, new Set(), ownedByCaller)
}

/**
 * A callee whose rendered roots differ: which root the instance has is known only
 * at render, but every root sits inside the unit around the call, so when that
 * unit is known the instance is in it or deeper (`lexical`).
 */
function aroundWhenRootVaries(call: CallFacts, lookup: ScopeUnitsLookup): ResolvedUnit {
  const around = unitAroundCall(call, lookup)
  return around.kind === 'unit' ? { kind: 'unknown', reason: 'ambiguous', lexical: around.unit } : { kind: 'unknown', reason: 'ambiguous' }
}

function resolveKnown(call: CallFacts, lookup: ScopeUnitsLookup): ResolvedUnit {
  const callee = lookup(call.name)
  if (!callee) return { kind: 'unknown', reason: 'callee' }
  if (callee.rootVaries) return aroundWhenRootVaries(call, lookup)
  if (callee.root) return ownedByCallee(callee.root)
  return unitAroundCall(call, lookup)
}

/** A unit whose key is evaluated at render may come out empty and then be no unit at all. */
function isComputed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && unit.key.kind === 'dynamic'
}

/**
 * Whether a call's instance is in a different unit from its host:
 * true or false when the facts decide it, null when only a render can (the
 * callee is not known, or the unit's key is computed and may come out empty).
 */
export function crossesUnit(resolved: ResolvedUnit, hostRoot: IRScopeUnit | undefined): boolean | null {
  switch (resolved.kind) {
    case 'host': return false
    case 'unit-at-render': return null
    case 'unit': return isComputed(resolved.unit) ? null : !sameUnit(resolved.unit, hostRoot)
    case 'unknown': return resolved.lexical && !isComputed(resolved.lexical) ? !sameUnit(resolved.lexical, hostRoot) : null
  }
}

// =============================================================================
// BF121: a prop that cannot cross
// =============================================================================

function describeUnit(unit: IRScopeUnit): string {
  if (unit.kind === 'region') return `the region "${unit.id}"`
  return unit.key.kind === 'literal' ? `the permanent node "${unit.key.value}"` : 'a permanent node'
}

function crossingError(host: string, call: IRComponent, unit: IRScopeUnit): CompilerError {
  const props = (call.unsendableProps ?? []).map(p => `'${p.name}' (${p.why})`).join(', ')
  return createError(ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP, call.loc, {
    severity: 'error',
    message:
      `<${call.name}> is rendered in ${describeUnit(unit)}, outside the unit of '${host}'. It initializes on its own there and takes props that can be serialized; ` +
      `it cannot take ${props}: a function, a signal or a memo belongs to '${host}'.`,
    suggestion: {
      message:
        `Create the state inside <${call.name}> and pass it data only; or share it with provideContext in the layout and useContext in <${call.name}>; ` +
        'or keep it in a signal created at module scope, which a client navigation does not reload.',
    },
  })
}

interface CrossingContext {
  lookup: ScopeUnitsLookup
  interactive: (callee: string, host: ComponentIR) => boolean
  adapter: Pick<TemplateAdapter, 'emitsTemplates' | 'serverComponentsStayOnServer'>
}

/** The calls of `host` that provably cross a unit with a prop an independent root cannot take. */
function crossingErrors(host: ComponentIR, marked: readonly IRComponent[], context: CrossingContext): CompilerError[] {
  // A server component's calls are already refused by BF004 for the same props.
  if (isServerOnlyComponent(host, context.adapter)) return []
  const errors: CompilerError[] = []
  for (const call of marked) {
    if (!context.interactive(call.name, host)) continue
    const resolved = resolveCallUnit(call, context.lookup)
    if (crossesUnit(resolved, host.metadata.scopeUnits?.root) !== true) continue
    const unit = resolved.kind === 'unknown' ? resolved.lexical : resolved.kind === 'host' ? undefined : resolved.unit
    if (unit) errors.push(crossingError(host.metadata.componentName, call, unit))
  }
  return errors
}

// =============================================================================
// Entry
// =============================================================================

/** A callee whose root element opens a unit, or may (its rendered roots differ). */
function opensUnit(units: IRScopeUnits | undefined): boolean {
  return units !== undefined && (units.root !== undefined || units.rootVaries === true)
}

/**
 * A call nothing around it marks still crosses a unit when its callee, known
 * in this file, opens one at its own root element. Such a call is marked now;
 * an unmarked call with no such callee carries no `unsendableProps`.
 */
function markByCalleeRoot(states: ReadonlyMap<ComponentIR, PassState>, byName: ReadonlyMap<string, ComponentIR>): void {
  for (const state of states.values()) {
    for (const call of state.unmarked) {
      if (opensUnit(byName.get(call.name)?.metadata.scopeUnits)) state.marked.push(call)
      else delete call.unsendableProps
    }
  }
}

/**
 * Decide the scope-unit facts of every component of one file (the IRs a file
 * compiles to), then report what is provable: BF120 for a literal permanent
 * key used twice, BF122 for a dynamic key a loop hides, BF121 for a prop that
 * cannot reach the independent root a call renders as.
 *
 * Callees are known only inside the file; for a callee imported from another
 * file, `"use client"` and a relative import decide whether it is interactive
 * (the rule of BF004), and only a call that crosses a unit by what this file
 * shows (`opens`, `inUnit`) is reported. A call the callee decides is left to
 * the render-time check.
 */
export function decideScopeUnits(
  irs: readonly ComponentIR[],
  options: { filePath: string; adapter: CrossingContext['adapter']; errors: CompilerError[] },
): void {
  const keys = new Map<string, SourceLocation>()
  const states = new Map(irs.map(ir => [ir, annotateComponent(ir, keys, options.errors)]))
  const byName = new Map(irs.map(ir => [ir.metadata.componentName, ir]))
  markByCalleeRoot(states, byName)
  const imported = new Map<ComponentIR, Set<string>>()
  const context: CrossingContext = {
    adapter: options.adapter,
    lookup: name => byName.get(name)?.metadata.scopeUnits,
    interactive: (name, host) => {
      const local = byName.get(name)
      if (local) return local.metadata.clientAnalysis?.needsInit === true
      if (!imported.has(host)) imported.set(host, importedClientComponents(host.metadata, options.filePath))
      return imported.get(host)!.has(name)
    },
  }
  for (const ir of irs) options.errors.push(...crossingErrors(ir, states.get(ir)?.marked ?? [], context))
}
