/**
 * Where a component call sits, spelled for the Pebble runtime (spec/scope-ids.md).
 *
 * The compiler decides, once, which unit each call is written in or opens, the
 * loops around it and the props that cannot cross a unit (`IRComponent.opens`,
 * `inUnit`, `passedVia`, `rowPath`, `unsendableProps`; spec/compiler.md "Scope
 * units"). This module spells those facts as the reserved keys of the
 * `render_child` hash and as the first statement of a component's template; the
 * runtime (`packages/adapter-pebble/java/.../Bf.java`, `client_root` /
 * `server_root` / `enter`) mints the ids from them. Nothing here hashes or
 * mints: one decision, in `packages/shared/src/scope-id.ts` and its Java port.
 *
 * The reserved keys are the runtime's `RESERVED_CALL_KEYS`; the runtime strips
 * them before a renderer or a template sees the props.
 */

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRProp, type IRScopeUnit, type ObjectLiteralProperty, type ParsedExpr, freeIdentifiers, isFunctionShapedExpression } from '@barefootjs/jsx'
import { pebbleHashKey, pebbleStringLiteral } from './lib/pebble-naming.ts'

/** How the adapter spells an attribute value (a permanent key that is computed at render) as a Pebble expression. */
export type AttrValuePebble = (value: AttrValue) => string

/** The Pebble expression for the runtime unit `unit` stands for. A computed key is evaluated where the node is written. */
export function unitPebble(unit: IRScopeUnit, attr: AttrValuePebble): string {
  if (unit.kind === 'region') return `bf.region_unit(${pebbleStringLiteral(unit.id)})`
  const { key } = unit
  if (key.kind === 'literal') return `bf.permanent_unit(${pebbleStringLiteral(key.value)})`
  // No `null` literal argument: Pebble resolves a method by its exact arity, so
  // a key with no fallback calls the one-argument form.
  return key.fallback
    ? `bf.permanent_unit(${attr(key.value)}, ${attr(key.fallback)})`
    : `bf.permanent_unit(${attr(key.value)})`
}

/**
 * Whether the runtime may resolve `unit` to no unit: a permanent node whose key
 * is computed (or empty) names none when the key comes out empty, and the
 * router reads the node as ordinary content (`Bf.permanent_unit`).
 */
export function mayBeUnnamed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && (unit.key.kind !== 'literal' || unit.key.value === '')
}

/** A unit an enclosing element or call opens, with the Pebble that stands for it where a call below reads it. */
export interface EnclosingUnit {
  unit: IRScopeUnit
  pebble: string
}

/**
 * The Pebble expression for the unit a call renders in, as far as the caller
 * shows it: the unit the call opens, else the innermost unit written around it
 * (`enclosing`, innermost first: the units of the elements and calls the call
 * is written inside, outside the component's own root element; a computed key
 * is read where its element opens, since a loop below can bind the name again).
 * A permanent node whose key comes out empty opens nothing, so the next
 * enclosing unit applies, as in the reference; the chain ends at the first unit
 * that always names itself, and a chain that ends open falls back to the host's
 * own unit. A call that is the argument of another call (`passedVia`) lands
 * where that callee places it, which only the callee's own source shows (a
 * layout that renders its children inside a `<Region>`): a template renders
 * what it passes before the callee does, so the unit the callee adds cannot
 * reach the instance (`children-placed-in-callee-unit`). The units written
 * around the call are still in `enclosing`. `null` when no unit is written
 * around the call. Pebble has no `?:`, so the chain is `bf.first_unit([...])`, which picks the first that names itself.
 */
export function callUnitPebble(
  comp: Pick<IRComponent, 'opens'>,
  enclosing: readonly EnclosingUnit[],
  attr: AttrValuePebble,
): string | null {
  const chain: string[] = []
  const units: EnclosingUnit[] = [...(comp.opens ? [{ unit: comp.opens, pebble: unitPebble(comp.opens, attr) }] : []), ...enclosing]
  for (const { unit, pebble } of units) {
    chain.push(pebble)
    if (!mayBeUnnamed(unit)) break
  }
  if (chain.length === 0) return null
  return chain.length === 1 ? chain[0]! : `bf.first_unit([${chain.join(', ')}])`
}

/**
 * Where a prop that the caller wrote can be a function: the whole prop
 * (`always`), or the branches of the expression that selects it (`when`, a
 * branch that selects none is `null`). The template cannot hold the function,
 * so what it passes is decided from the written expression and the value of its
 * test at render, as the value is in JS.
 */
type Selection = { kind: 'always' } | { kind: 'when'; test: ParsedExpr; then: Branch; otherwise: Branch }

/** A branch of a selection: what it picks (`null` for none) and the expression it is, whose value the prop takes when it picks none. */
interface Branch {
  picks: Selection | null
  expr: ParsedExpr
}

/** The names of the local constants that are object literals, to read a function out of (`callbacks.pick`). */
export type ConstantObjects = ReadonlyMap<string, Extract<ParsedExpr, { kind: 'object-literal' }>>

/** Spells the tests and values of a selection as Pebble. */
export interface SelectionPebble {
  /** A test, as a JS truthiness test. */
  condition: (test: ParsedExpr) => string
  /** A value a branch that picks no function leaves the prop with. */
  value: (expr: ParsedExpr) => string
}

/**
 * The values `markCallbackProps` put in the place of the functions the caller
 * wrote, with the selection each stands for. A mark keeps the prop's authored
 * name, so the prop planner folds it with the same-named props before and after
 * it like any other; its identity is this map, not a name.
 */
const CALLBACK_VALUES = new WeakMap<AttrValue, Selection>()

export interface FunctionScope {
  functionNames: ReadonlySet<string>
  isBound: (name: string) => boolean
  constants: ConstantObjects
}

/**
 * Which part of `parsed` the caller certainly wrote as a function: an arrow, a
 * bare read of a function the component declares, a member read of one that a
 * local object literal holds, or a conditional / logical expression that picks
 * one. A handler read by name that may hold `undefined` (`onLike={props.onLike}`)
 * is not: nothing the template receives says it is a function.
 */
function selectFunction(parsed: ParsedExpr | undefined, name: string, scope: FunctionScope): Selection | null {
  if (!parsed) return null
  switch (parsed.kind) {
    case 'arrow':
      return ALWAYS
    // A block-bodied arrow parses as `unsupported`; it is a function only when its source is function-shaped
    // (`void 0` is unsupported too, and is data).
    case 'unsupported':
      return isFunctionShapedExpression(parsed.raw) ? ALWAYS : null
    case 'identifier':
      return scope.functionNames.has(parsed.name) && !scope.isBound(parsed.name) ? ALWAYS : null
    case 'member':
      return selectMember(parsed, name, scope)
    case 'conditional':
      return when(
        parsed.test,
        { picks: selectFunction(parsed.consequent, name, scope), expr: parsed.consequent },
        { picks: selectFunction(parsed.alternate, name, scope), expr: parsed.alternate },
      )
    case 'logical':
      return selectLogical(parsed, name, scope)
    default:
      return null
  }
}

/** A branch pair, or null when neither picks a function. */
function when(test: ParsedExpr, then: Branch, otherwise: Branch): Selection | null {
  return then.picks || otherwise.picks ? { kind: 'when', test, then, otherwise } : null
}

const NOT_NULLISH = (expr: ParsedExpr): ParsedExpr => ({
  kind: 'binary',
  op: '!=',
  left: expr,
  right: { kind: 'literal', value: null, literalType: 'null' },
})

/** `a && fn` picks `fn` when `a` holds, else it is `a`; `a || fn` is `a` (picking what it picks) when `a` holds, else `fn`. `a ?? fn` is `a` unless `a` is nullish. */
function selectLogical(parsed: Extract<ParsedExpr, { kind: 'logical' }>, name: string, scope: FunctionScope): Selection | null {
  const left = { picks: selectFunction(parsed.left, name, scope), expr: parsed.left }
  const right = { picks: selectFunction(parsed.right, name, scope), expr: parsed.right }
  if (parsed.op === '&&') return when(parsed.left, right, { picks: null, expr: parsed.left })
  if (parsed.op === '||') return when(parsed.left, left, right)
  // `a ?? fn` is `a` unless `a` is nullish.
  return when(NOT_NULLISH(parsed.left), left, right)
}

/**
 * The last entry of an object literal for `key`, as JS reads it: a later entry
 * wins, a spread of another object literal (written in place, or a local
 * constant that is one) is read through, and a spread of anything else may
 * overwrite the key, so nothing is known (`undefined`).
 */
function lastEntry(properties: readonly ObjectLiteralProperty[], key: string, scope: FunctionScope): ParsedExpr | null | undefined {
  for (let i = properties.length - 1; i >= 0; i--) {
    const entry = properties[i]!
    if (entry.kind === 'prop') {
      if (entry.key === key) return entry.value
      continue
    }
    const spread = spreadLiteral(entry.expr, scope)
    if (!spread) return undefined
    const found = lastEntry(spread.properties, key, scope)
    if (found !== null) return found
  }
  return null
}

/** The object literal a spread source is, in place or through a local constant. */
function spreadLiteral(expr: ParsedExpr, scope: FunctionScope): Extract<ParsedExpr, { kind: 'object-literal' }> | null {
  if (expr.kind === 'object-literal') return expr
  return expr.kind === 'identifier' && !scope.isBound(expr.name) ? (scope.constants.get(expr.name) ?? null) : null
}

/** A callback prop (`onPick`, `ref`): the template is never given its value. */
function isEventProp(name: string): boolean {
  return /^on[A-Z]/.test(name) || name === 'ref'
}

/**
 * Whether the call reads every expression the selection evaluates (its tests,
 * and for a prop that is passed as data the values of the branches that pick no
 * function) with the bindings the object's declaration had: none of the names
 * they use is rebound at the call. The branches that pick a function are not
 * evaluated, and a callback prop's other branches are only absent, so what is
 * inside them does not matter.
 */
function evaluatedAtCall(selection: Selection, isEvent: boolean, scope: FunctionScope): boolean {
  if (selection.kind === 'always') return true
  const branches = [selection.then, selection.otherwise]
  const exprs = [selection.test, ...(isEvent ? [] : branches.filter(b => !b.picks).map(b => b.expr))]
  return exprs.map(freeIdentifiers).every(ids => ids !== null && [...ids].every(id => !scope.isBound(id)))
    && branches.every(b => !b.picks || evaluatedAtCall(b.picks, isEvent, scope))
}

/** `callbacks.pick`, where `callbacks` is a local object literal. A function chosen by a test inside it is recognised where the call does not rebind a name the initializer uses. */
function selectMember(parsed: Extract<ParsedExpr, { kind: 'member' }>, name: string, scope: FunctionScope): Selection | null {
  if (parsed.computed || parsed.object.kind !== 'identifier' || scope.isBound(parsed.object.name)) return null
  const object = scope.constants.get(parsed.object.name)
  const entry = object ? lastEntry(object.properties, parsed.property, scope) : null
  // A test inside the object's initializer is read with the bindings of the
  // object's declaration. The call that reads it can rebind a name the
  // initializer uses (`rows.map(props => <X value={callbacks.pick} />)`), and
  // then the test is not evaluated at the call; where no name is rebound it is.
  const selection = entry ? selectFunction(entry, name, scope) : null
  if (!selection || selection.kind === 'always') return selection
  return evaluatedAtCall(selection, isEventProp(name), scope) ? selection : null

}

const ALWAYS: Selection = { kind: 'always' }

function selectedFunction({ name, value }: IRProp, scope: FunctionScope): Selection | null {
  return value.kind === 'expression' ? selectFunction(value.parsed, name, scope) : null
}

/**
 * The call with each function the caller wrote carried as a mark in the place
 * it was written. A template is given data, never a function (callback props
 * are dropped from the call), so this is how the runtime learns the caller
 * passed one. It is done for every call, marked or not: whether the call
 * crosses a unit can depend on the callee's root, which only the callee's own
 * template settles (an imported component whose root opens a unit), and the
 * runtime refuses the function then. The mark sits in the ordered fold of the
 * props like any prop, so a later spread that supplies the prop replaces it and
 * an earlier one does not, as in JSX: one decision, made by the same fold.
 * A prop that only may be a function, chosen by a test (`ok ? setN : undefined`),
 * carries the test's outcome: the runtime reads a mark that selected no function
 * as the prop being absent.
 */
export function markCallbackProps(comp: IRComponent, scope: FunctionScope): IRComponent {
  if (!comp.props.some(p => selectedFunction(p, scope))) return comp
  return {
    ...comp,
    props: comp.props.map(p => {
      const selection = selectedFunction(p, scope)
      if (!selection) return p
      const value: AttrValue = { kind: 'literal', value: '' }
      CALLBACK_VALUES.set(value, selection)
      return { ...p, value }
    }),
  }
}

/**
 * What a call passes for a prop that may be a function. A branch that picks one
 * passes the mark; a branch that picks none passes the value the prop has there:
 * a callback prop (`onPick`) is never passed to a template, so that is a mark
 * that picked none (`bf.callback_mark(false)`, absent), and any other prop is its
 * expression's value (`value={ok ? setN : 'Ready'}`).
 */
function selectedPebble(selection: Selection | null, expr: ParsedExpr, isEvent: boolean, spell: SelectionPebble): string {
  if (!selection) return isEvent ? 'bf.callback_mark(false)' : spell.value(expr)
  if (selection.kind === 'always') return 'bf.callback_mark()'
  const branch = (b: Branch) => selectedPebble(b.picks, b.expr, isEvent, spell)
  return `(${spell.condition(selection.test)} ? ${branch(selection.then)} : ${branch(selection.otherwise)})`
}

/** The spelling of a mark's entry (`'onPick': bf.callback_mark()`), or null for any other value. */
export function callbackMarkEntry(name: string, value: AttrValue, spell: SelectionPebble): string | null {
  const selection = CALLBACK_VALUES.get(value)
  if (!selection) return null
  return `${pebbleHashKey(name)}: ${selectedPebble(selection, { kind: 'identifier', name }, isEventProp(name), spell)}`
}

export interface PlacementContext {
  /** The units of the elements and calls the call is written inside, innermost first (see `callUnitPebble`). */
  enclosing: readonly EnclosingUnit[]
  /** Spell a computed permanent key. */
  attr: AttrValuePebble
}

/**
 * The reserved entries of the call's props hash, after the props the template
 * passes:
 *
 * - `_bf_slot`: the slot of the caller the call is mounted at. The plan
 *   (`planComponentProps`) writes it for a call that derives its scope from the
 *   slot; the root of a loop row gets it here too, with `_bf_own`, since it
 *   still names its host (`bf-h` / `bf-m`) and mints below the slot scope;
 * - `_bf_unit`: the unit the call opens or is written in, when it shows one
 *   (`callUnitPebble`);
 * - `_bf_unsendable`: the props the compiler found cannot reach an independent
 *   root, on a call that may cross a unit.
 *
 * The functions the caller wrote are marks among the props, not entries here
 * (`markCallbackProps`).
 *
 * The row path of the loops around the call is not here: `bf.row_push` /
 * `bf.row_pop` keep it on the instance whose template renders the loops.
 */
export function placementEntries(comp: IRComponent, ctx: PlacementContext): string[] {
  const entries: string[] = []
  if (comp.slotId && !derivesScopeFromSlot(comp)) {
    entries.push(`${pebbleHashKey('_bf_slot')}: ${pebbleStringLiteral(comp.slotId)}`, `${pebbleHashKey('_bf_own')}: true`)
  }
  const unit = callUnitPebble(comp, ctx.enclosing, ctx.attr)
  if (unit) entries.push(`${pebbleHashKey('_bf_unit')}: ${unit}`)
  if (comp.unsendableProps && comp.unsendableProps.length > 0) {
    const marks = comp.unsendableProps.map(p => `${pebbleStringLiteral(p.name)}: ${pebbleStringLiteral(p.why)}`)
    entries.push(`${pebbleHashKey('_bf_unsendable')}: {${marks.join(', ')}}`)
  }
  return entries
}

/**
 * The statement a component's template starts with: it names the instance
 * (`client_root` for a `"use client"` component, `server_root` for one
 * without; the runtime's `Bf.client_root`), in the unit its own root
 * element opens when that is fixed (`own`). An expression, not a `{% set %}`: a
 * binding would shadow a prop of the same name. Both return '', so nothing is
 * written.
 */
export function scopeHead(componentName: string, interactive: boolean, own: string | null): string {
  const call = interactive ? 'client_root' : 'server_root'
  const args = own ? `${pebbleStringLiteral(componentName)}, ${own}` : pebbleStringLiteral(componentName)
  return `{{ bf.${call}(${args}) }}`
}
