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

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRProp, type IRScopeUnit, type ObjectLiteralProperty, type ParsedExpr, freeIdentifiers } from '@barefootjs/jsx'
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

/** The names of the local constants that are object literals, to read a function out of (`callbacks.pick`). */
export type ConstantObjects = ReadonlyMap<string, Extract<ParsedExpr, { kind: 'object-literal' }>>

/** Spells the tests and values of a selection as Pebble. */
export interface SelectionPebble {
  /** A test, as a JS truthiness test. */
  condition: (test: ParsedExpr) => string
  /** A value a branch that picks no function leaves the prop with. */
  value: (expr: ParsedExpr) => string
  /** Whether an object the template reads holds `key` (a key set to `null` is held). */
  holds: (object: ParsedExpr, key: string) => string
}

/**
 * The values `markCallbackProps` put in the place of the props that may hold a
 * function, with the expression the caller wrote. A mark keeps the prop's
 * authored name, so the prop planner folds it with the same-named props before
 * and after it like any other; its identity is this map, not a name.
 */
const CALLBACK_VALUES = new WeakMap<AttrValue, ParsedExpr>()

export interface FunctionScope {
  /** The names the component declares as functions (declarations, function-valued constants, signal setters). */
  functionNames: ReadonlySet<string>
  isBound: (name: string) => boolean
  constants: ConstantObjects
}

/** A callback prop (`onPick`, `ref`): the template is never given its value. */
function isEventProp(name: string): boolean {
  return /^on[A-Z]/.test(name) || name === 'ref'
}

/** The test a spread of an object the template cannot read holds a key: `bf.has_key(object, key)` (see `entryFor`). */
const HAS_KEY = '$has_key'
const UNDEFINED: ParsedExpr = { kind: 'identifier', name: 'undefined' }
const NULLISH: ParsedExpr = { kind: 'literal', value: null, literalType: 'null' }

/**
 * The one decision: which value a prop the caller wrote selects, and whether it
 * is a function. A template is given data, never a function, so it is decided
 * from the written expression and the value of its tests at render, as the
 * value is in JS. A function the caller wrote is an arrow, a function the
 * component declares, a function-valued entry of a local object, or a
 * conditional / logical expression that selects one; a handler read by name
 * that may hold `undefined` (`onLike={props.onLike}`) is not, since nothing the
 * template receives says it is a function. Every test and value below is
 * spelled from this one reading, each operand once.
 */
/** An entry of an object literal after its spreads of literals are expanded. */
type Flat = Extract<ObjectLiteralProperty, { kind: 'prop' }> | { kind: 'unreadable'; expr: ParsedExpr }

class CallbackReader {
  private readonly isEvent: boolean

  constructor(
    private readonly name: string,
    private readonly scope: FunctionScope,
  ) {
    this.isEvent = isEventProp(name)
  }

  /** Whether `node` is itself a function the caller wrote. */
  private isFunction(node: ParsedExpr): boolean {
    switch (node.kind) {
      case 'arrow':
        return true
      // A function the template cannot lower (a block body, a destructured parameter) is `unsupported`, marked `callable`.
      case 'unsupported':
        return node.callable === true
      case 'identifier':
        return this.scope.functionNames.has(node.name) && !this.scope.isBound(node.name)
      default:
        return false
    }
  }

  /**
   * `callbacks.pick`, where `callbacks` is a local object literal: what the
   * object holds there (the last entry, as JS reads it) when it carries a
   * function and the call reads it with the bindings of the object's
   * declaration. A test inside the initializer can use a name the call rebinds
   * (`rows.map(props => <X value={callbacks.pick} />)`); then it is not read.
   */
  private follow(node: ParsedExpr): ParsedExpr | null {
    if (node.kind !== 'member' || node.computed || node.object.kind !== 'identifier' || this.scope.isBound(node.object.name)) return null
    const object = this.scope.constants.get(node.object.name)
    const entry = object ? this.entryFor(object.properties, node.property) : null
    return entry && this.carries(entry) && this.evaluates(entry, true) ? entry : null
  }

  /** `node`, or what a member read of a local object holds. */
  private through(node: ParsedExpr): ParsedExpr {
    return this.follow(node) ?? node
  }

  /**
   * What an object literal holds for `key`, as JS reads it: a later entry wins
   * and a spread of another object literal (written in place, or a local
   * constant that is one) is read through. A spread of anything else may hold
   * the key, which only the caller's object says at render: the value is then
   * its own where it holds the key and what comes before the spread otherwise.
   * `null` is a key nothing holds.
   */
  private entryFor(properties: readonly ObjectLiteralProperty[], key: string): ParsedExpr | null {
    const items = this.flatten(properties, 0)
    return this.lookup(items, items.length, key)
  }

  /** The entries of an object literal in the order JS applies them, the spreads of literals expanded in place. */
  private flatten(properties: readonly ObjectLiteralProperty[], depth: number): Flat[] {
    return properties.flatMap((entry): Flat[] => {
      if (entry.kind === 'prop') return [entry]
      const literal = entry.expr.kind === 'object-literal' ? entry.expr : this.constantObject(entry.expr)
      return literal && depth < 8 ? this.flatten(literal.properties, depth + 1) : [{ kind: 'unreadable', expr: entry.expr }]
    })
  }

  private lookup(items: readonly Flat[], end: number, key: string): ParsedExpr | null {
    for (let i = end - 1; i >= 0; i--) {
      const item = items[i]!
      if (item.kind === 'prop') {
        if (item.key === key) return item.value
        continue
      }
      const holds: ParsedExpr = { kind: 'call', optional: false, callee: { kind: 'identifier', name: HAS_KEY }, args: [item.expr, { kind: 'literal', value: key, literalType: 'string' }] }
      const own: ParsedExpr = { kind: 'member', object: item.expr, property: key, computed: false, optional: false }
      return { kind: 'conditional', test: holds, consequent: own, alternate: this.lookup(items, i, key) ?? UNDEFINED }
    }
    return null
  }

  private constantObject(expr: ParsedExpr): Extract<ParsedExpr, { kind: 'object-literal' }> | null {
    return expr.kind === 'identifier' && !this.scope.isBound(expr.name) ? (this.scope.constants.get(expr.name) ?? null) : null
  }

  /** Whether `node`, or a branch it may select, is a function the caller wrote. */
  carries(node: ParsedExpr): boolean {
    const read = this.through(node)
    if (this.isFunction(read)) return true
    if (read.kind === 'conditional') return this.carries(read.consequent) || this.carries(read.alternate)
    return read.kind === 'logical' && (this.carries(read.left) || this.carries(read.right))
  }

  private bound(node: ParsedExpr): boolean {
    const free = freeIdentifiers(node)
    return free === null || [...free].some(id => this.scope.isBound(id))
  }

  /**
   * Whether every expression the template evaluates for `node` reads names the
   * call does not rebind. A function is not evaluated, and a callback prop's
   * values that are not tests are only absent.
   */
  private evaluates(node: ParsedExpr, asValue: boolean): boolean {
    const read = this.through(node)
    if (this.isFunction(read)) return true
    if (!this.carries(read)) return (asValue && this.isEvent) || !this.bound(read)
    if (read.kind === 'conditional') {
      return this.evaluates(read.test, false) && this.evaluates(read.consequent, asValue) && this.evaluates(read.alternate, asValue)
    }
    return read.kind === 'logical' && this.evaluates(read.left, false) && this.evaluates(read.right, asValue)
  }

  /** Whether `node` is `void 0`, the one value the parse leaves `unsupported` that a test can read. */
  private isVoid(node: ParsedExpr): boolean {
    return node.kind === 'unsupported' && node.reason === 'Unsupported syntax: VoidExpression'
  }

  /** The test that the value `node` selects holds (`truthy`) or is present (neither `null` nor `undefined`). */
  private test(node: ParsedExpr, as: 'truthy' | 'present', spell: SelectionPebble): string {
    const read = this.through(node)
    if (this.isFunction(read)) return 'true'
    if (this.isVoid(read)) return 'false'
    if (read.kind === 'call' && read.callee.kind === 'identifier' && read.callee.name === HAS_KEY) {
      return spell.holds(read.args[0]!, (read.args[1] as { value: string }).value)
    }
    if (!this.carries(read)) return spell.condition(as === 'truthy' ? read : { kind: 'binary', op: '!=', left: read, right: NULLISH })
    const of = (n: ParsedExpr, how: 'truthy' | 'present' = as) => this.test(n, how, spell)
    if (read.kind === 'conditional') return `(${of(read.test, 'truthy')} ? ${of(read.consequent)} : ${of(read.alternate)})`
    if (read.kind !== 'logical') return spell.condition(read)
    // Whether `l && r` / `l || r` holds is a boolean of its operands, so the two tests are joined, not nested.
    if (as === 'truthy' && read.op !== '??') return `(${of(read.left)} ${read.op === '&&' ? 'and' : 'or'} ${of(read.right)})`
    if (read.op === '&&') return `(${of(read.left, 'truthy')} ? ${of(read.right)} : ${of(read.left)})`
    if (read.op === '||') return `(${of(read.left, 'truthy')} ? ${of(read.left)} : ${of(read.right)})`
    return `(${of(read.left, 'present')} ? ${of(read.left)} : ${of(read.right)})`
  }

  /** The prop's value: the mark where `node` selects a function, the value it has elsewhere (absent, for a callback prop). */
  spell(node: ParsedExpr, spell: SelectionPebble): string {
    const read = this.through(node)
    if (this.isFunction(read)) return 'bf.callback_mark()'
    if (!this.carries(read)) return this.isEvent ? 'bf.callback_mark(false)' : spell.value(this.isVoid(read) ? UNDEFINED : read)
    const test = (n: ParsedExpr, how: 'truthy' | 'present') => this.test(n, how, spell)
    const value = (n: ParsedExpr) => this.spell(n, spell)
    if (read.kind === 'conditional') return `(${test(read.test, 'truthy')} ? ${value(read.consequent)} : ${value(read.alternate)})`
    if (read.kind !== 'logical') return spell.value(read)
    // `a && f` is `f` where `a` holds and `a` otherwise; `a || f` the other way round; `a ?? f` is `a` where it is present.
    if (read.op === '&&') return `(${test(read.left, 'truthy')} ? ${value(read.right)} : ${value(read.left)})`
    if (read.op === '||') return `(${test(read.left, 'truthy')} ? ${value(read.left)} : ${value(read.right)})`
    return `(${test(read.left, 'present')} ? ${value(read.left)} : ${value(read.right)})`
  }
}

/**
 * The call with each prop that may hold a function carried as a mark in the
 * place it was written. A template is given data, never a function (callback
 * props are dropped from the call), so this is how the runtime learns the
 * caller passed one. It is done for every call, marked or not: whether the call
 * crosses a unit can depend on the callee's root, which only the callee's own
 * template settles (an imported component whose root opens a unit), and the
 * runtime refuses the function then. The mark sits in the ordered fold of the
 * props like any prop, so a later spread that supplies the prop replaces it and
 * an earlier one does not, as in JSX: one decision, made by the same fold. A
 * prop that selects a function only in some branch is that mark in the branches
 * that do and its own value elsewhere (`callbackMarkEntry`), so the runtime
 * refuses the function only when the call selects it.
 */
export function markCallbackProps(comp: IRComponent, scope: FunctionScope): IRComponent {
  const written = (p: IRProp): ParsedExpr | null =>
    p.value.kind === 'expression' && p.value.parsed && new CallbackReader(p.name, scope).carries(p.value.parsed) ? p.value.parsed : null
  if (!comp.props.some(written)) return comp
  return {
    ...comp,
    props: comp.props.map(p => {
      const parsed = written(p)
      if (!parsed) return p
      const value: AttrValue = { kind: 'literal', value: '' }
      CALLBACK_VALUES.set(value, parsed)
      return { ...p, value }
    }),
  }
}

/** The spelling of a mark's entry (`'onPick': bf.callback_mark()`), or null for any other value. */
export function callbackMarkEntry(name: string, value: AttrValue, scope: FunctionScope, spell: SelectionPebble): string | null {
  const parsed = CALLBACK_VALUES.get(value)
  return parsed ? `${pebbleHashKey(name)}: ${new CallbackReader(name, scope).spell(parsed, spell)}` : null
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
