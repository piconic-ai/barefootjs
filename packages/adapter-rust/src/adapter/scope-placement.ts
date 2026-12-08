/**
 * Where a component call sits, spelled for the Rust runtime (spec/scope-ids.md).
 *
 * The compiler decides, once, which unit each call is written in or opens, the
 * loops around it and the props that cannot cross a unit (`IRComponent.opens`,
 * `inUnit`, `passedVia`, `rowPath`, `unsendableProps`; spec/compiler.md "Scope
 * units"). This module spells those facts as the reserved keys of the
 * `render_child` dict and as the first statement of a component's template; the
 * runtime (`packages/adapter-rust/runtime/src/runtime.rs`, `client_root` /
 * `server_root` / `render_child_as`) mints the ids from them. Nothing here
 * hashes or mints: one decision, in `packages/shared/src/scope-id.ts` and its
 * Rust port (`runtime/src/scope_id.rs`).
 *
 * The placement keys are `slot`, `own`, `unit` and `unsendable`. They travel in
 * their own argument, never among the props, so a component whose author names
 * a prop `own` or `unit` is unaffected.
 */

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRProp, type IRScopeUnit, type ParsedExpr } from '@barefootjs/jsx'
import { escapeMinijinjaSingleQuoted, minijinjaHashKey } from './lib/minijinja-naming.ts'

/** How the adapter spells an attribute value (a permanent key that is computed at render) as a MiniJinja expression. */
export type AttrValueMj = (value: AttrValue) => string

const literal = (text: string): string => `'${escapeMinijinjaSingleQuoted(text)}'`

/**
 * Every identifier the component's IR spells (bindings, props, member names,
 * expression text): the names a generated local must not take.
 */
export function identifiersOf(value: unknown, into: Set<string> = new Set(), seen: WeakSet<object> = new WeakSet()): Set<string> {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/[A-Za-z_$][\w$]*/g)) into.add(match[0])
  } else if (value !== null && typeof value === 'object' && !seen.has(value)) {
    seen.add(value)
    for (const entry of Object.values(value)) identifiersOf(entry, into, seen)
  }
  return into
}

/** The MiniJinja expression for the runtime unit `unit` stands for. A computed key is evaluated where the node is written. */
export function unitMj(unit: IRScopeUnit, attr: AttrValueMj): string {
  if (unit.kind === 'region') return `bf.region_unit(${literal(unit.id)})`
  const { key } = unit
  if (key.kind === 'literal') return `bf.permanent_unit(${literal(key.value)})`
  return `bf.permanent_unit(${attr(key.value)}, ${key.fallback ? attr(key.fallback) : 'none'})`
}

/**
 * Whether the runtime may resolve `unit` to no unit: a permanent node whose key
 * is computed (or empty) names none when the key comes out empty, and the
 * router reads the node as ordinary content (`permanent_unit` returns `none`).
 */
export function mayBeUnnamed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && (unit.key.kind !== 'literal' || unit.key.value === '')
}

/** A unit an enclosing element or call opens, with the MiniJinja that stands for it where a call below reads it. */
export interface EnclosingUnit {
  unit: IRScopeUnit
  mj: string
}

/**
 * The MiniJinja expression for the unit a call renders in, as far as the
 * caller shows it: the unit the call opens (`opened`), else the innermost unit written
 * around it (`enclosing`, innermost first: the units of the elements and calls
 * the call is written inside, outside the component's own root element; a
 * computed key is read where its element opens, since a loop below can bind the
 * name again). A permanent node whose key comes out empty opens nothing, so
 * the next enclosing unit applies, as in the reference; the chain ends at the
 * first unit that always names itself, and a chain that ends open falls back to
 * the host's own unit. A call that is the argument of another call
 * (`passedVia`) lands where that callee places it, which only the callee's own
 * source shows (a layout that renders its children inside a `<Region>`): a
 * template renders what it passes before the callee does, so the unit the
 * callee adds cannot reach the instance (`children-placed-in-callee-unit`).
 * The units written around the call are still in `enclosing`. `null` when no
 * unit is written around the call. MiniJinja's `or` yields the first operand
 * that is present (a unit is always present, the absent one is `none`).
 */
export function callUnitMj(enclosing: readonly EnclosingUnit[], opened: EnclosingUnit | null): string | null {
  const chain: string[] = []
  const units: EnclosingUnit[] = [...(opened ? [opened] : []), ...enclosing]
  for (const { unit, mj } of units) {
    chain.push(mj)
    if (!mayBeUnnamed(unit)) break
  }
  if (chain.length === 0) return null
  return chain.length === 1 ? chain[0]! : `(${chain.join(' or ')})`
}

/**
 * The values `markCallbackProps` put in the place of the functions the caller
 * wrote. A mark keeps the prop's authored name, so the prop planner folds it
 * with the same-named props before and after it like any other; its identity
 * is this map, not a name. The value is the parsed expression the caller wrote:
 * a function written in place, or a conditional that selects one
 * (`onPick={enabled ? handler : undefined}`), which is a function only where
 * the selected branch is.
 */
const CALLBACK_VALUES = new WeakMap<AttrValue, ParsedExpr>()

type IsFunctionRead = (parsed: ParsedExpr) => boolean

/**
 * Whether the caller certainly wrote `parsed` as a function: an arrow written
 * in place, a block-bodied arrow written as an event handler (the parse leaves
 * it `unsupported`), or a bare read of a function the component declares. A
 * handler read by name that may hold `undefined` (`onLike={props.onLike}`) is
 * not: nothing the template receives says it is a function.
 */
function functionReader(name: string, functionNames: ReadonlySet<string>, isBound: (name: string) => boolean): IsFunctionRead {
  return (parsed) =>
    parsed.kind === 'arrow' ||
    // A block-bodied arrow parses as `unsupported`; written as a handler it is a function.
    (parsed.kind === 'unsupported' && /^on[A-Z]/.test(name)) ||
    (parsed.kind === 'identifier' && functionNames.has(parsed.name) && !isBound(parsed.name))
}

/** Whether `parsed`, or a branch it may select, is a function the caller wrote. */
function carriesFunction(parsed: ParsedExpr, isFunction: IsFunctionRead): boolean {
  if (isFunction(parsed)) return true
  if (parsed.kind === 'conditional') return carriesFunction(parsed.consequent, isFunction) || carriesFunction(parsed.alternate, isFunction)
  if (parsed.kind === 'logical') return carriesFunction(parsed.left, isFunction) || carriesFunction(parsed.right, isFunction)
  return false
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
 * an earlier one does not, as in JSX: one decision, made by the same fold. A
 * prop that selects a function only in some branch is that mark in the
 * branches that do (`callbackMarkEntry`).
 */
export function markCallbackProps(
  comp: IRComponent,
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
): IRComponent {
  const written = (p: IRProp): ParsedExpr | null =>
    p.value.kind === 'expression' && p.value.parsed && carriesFunction(p.value.parsed, functionReader(p.name, functionNames, isBound))
      ? p.value.parsed
      : null
  if (!comp.props.some((p) => written(p))) return comp
  return {
    ...comp,
    props: comp.props.map((p) => {
      const parsed = written(p)
      if (!parsed) return p
      const value: AttrValue = { kind: 'literal', value: '' }
      CALLBACK_VALUES.set(value, parsed)
      return { ...p, value }
    }),
  }
}

/** How a prop that selects a function is spelled: the branch tests and the other values go through the adapter. */
export interface MarkedValueSpelling {
  test(parsed: ParsedExpr): string
  value(parsed: ParsedExpr): string
}

/**
 * The spelling of a mark's entry (`'onPick': bf.callback_mark()`), or null for
 * any other value. A prop that selects a function in some branch is the mark
 * where the branch is a function and its own value elsewhere, so the runtime
 * refuses the function only when the call selects it.
 */
export function callbackMarkEntry(
  name: string,
  value: AttrValue,
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
  spelling: MarkedValueSpelling,
): string | null {
  const parsed = CALLBACK_VALUES.get(value)
  if (!parsed) return null
  const isFunction = functionReader(name, functionNames, isBound)
  const nullish: ParsedExpr = { kind: 'literal', value: null, literalType: 'null' }
  // Whether the value `node` selects holds (`truthy`) or is present (not
  // `null`/`undefined`): a function the caller wrote always is, which the
  // template cannot read off a value it never receives; any other operand is
  // read as the adapter reads it.
  const truthy = (node: ParsedExpr): string => selected(node, 'truthy')
  const present = (node: ParsedExpr): string => selected(node, 'present')
  const selected = (node: ParsedExpr, as: 'truthy' | 'present'): string => {
    if (isFunction(node)) return 'true'
    if (!carriesFunction(node, isFunction)) {
      return spelling.test(as === 'truthy' ? node : { kind: 'binary', op: '!=', left: node, right: nullish })
    }
    const of = as === 'truthy' ? truthy : present
    if (node.kind === 'conditional') return `(${of(node.consequent)} if ${truthy(node.test)} else ${of(node.alternate)})`
    if (node.kind !== 'logical') return spelling.test(node)
    // The value of `l op r`: `r` where `l` holds for `&&`, `l` otherwise (and the mirror for `||`, `??`).
    // Whether `l && r` / `l || r` holds is a plain boolean of its operands, so the
    // two tests are joined, not nested (each operand is spelled once).
    if (as === 'truthy' && node.op !== '??') return `(${truthy(node.left)} ${node.op === '&&' ? 'and' : 'or'} ${truthy(node.right)})`
    if (node.op === '&&') return `(${of(node.right)} if ${truthy(node.left)} else ${of(node.left)})`
    if (node.op === '||') return `(${of(node.left)} if ${truthy(node.left)} else ${of(node.right)})`
    return `(${of(node.left)} if ${present(node.left)} else ${of(node.right)})`
  }
  const spell = (node: ParsedExpr): string => {
    if (isFunction(node)) return 'bf.callback_mark()'
    if (!carriesFunction(node, isFunction)) return spelling.value(node)
    if (node.kind === 'conditional') return `(${spell(node.consequent)} if ${truthy(node.test)} else ${spell(node.alternate)})`
    if (node.kind !== 'logical') return spelling.value(node)
    // `a && f` is `f` where `a` holds and `a` otherwise; `a || f` the other way round; `a ?? f` is `a` where it is present.
    if (node.op === '&&') return `(${spell(node.right)} if ${truthy(node.left)} else ${spell(node.left)})`
    if (node.op === '||') return `(${spell(node.left)} if ${truthy(node.left)} else ${spell(node.right)})`
    return `(${spell(node.left)} if ${present(node.left)} else ${spell(node.right)})`
  }
  return `${minijinjaHashKey(name)}: ${spell(parsed)}`
}

export interface PlacementContext {
  /** The units of the elements and calls the call is written inside, innermost first (see `callUnitMj`). */
  enclosing: readonly EnclosingUnit[]
  /** The unit the call opens, with the local that holds a computed key (see `renderComponent`). */
  opened: EnclosingUnit | null
}

/**
 * The entries of the placement argument of `render_child`, next to the props
 * (so no prop, spread or not, can override them):
 *
 * - `slot`: the slot of the caller the call is mounted at. A call that derives
 *   its scope from the slot has it; the root of a loop row gets it here too,
 *   with `own`, since it still names its host (`bf-h` / `bf-m`) and mints
 *   below the slot scope;
 * - `unit`: the unit the call opens or is written in, when it shows one
 *   (`callUnitMj`);
 * - `unsendable`: the props the compiler found cannot reach an independent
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
  if (comp.slotId) {
    entries.push(`'slot': ${literal(comp.slotId)}`)
    if (!derivesScopeFromSlot(comp)) entries.push(`'own': true`)
  }
  const unit = callUnitMj(ctx.enclosing, ctx.opened)
  if (unit) entries.push(`'unit': ${unit}`)
  if (comp.unsendableProps && comp.unsendableProps.length > 0) {
    const marks = comp.unsendableProps.map((p) => `${minijinjaHashKey(p.name)}: ${literal(p.why)}`)
    entries.push(`'unsendable': {${marks.join(', ')}}`)
  }
  return entries
}

/**
 * The statement a component's template starts its body with: it names the
 * instance (`client_root` for a `"use client"` component, `server_root` for one
 * without), in the unit its own root element opens when that is fixed (`own`).
 * The runtime returns the instance the rest of the template renders with, so
 * the template rebinds `bf` to it; a `{% set %}` writes nothing.
 */
export function scopeHead(componentName: string, interactive: boolean, own: string | null): string {
  const call = interactive ? 'client_root' : 'server_root'
  const args = own ? `${literal(componentName)}, ${own}` : literal(componentName)
  return `{% set bf = bf.${call}(${args}) %}\n`
}
