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
 * The reserved keys are `_bf_slot`, `_bf_own`, `_bf_unit` and `_bf_unsendable`;
 * the runtime strips them (`take_call_keys`) before a renderer or a template
 * sees the props.
 */

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRProp, type IRScopeUnit } from '@barefootjs/jsx'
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
 * is this set, not a name.
 */
const CALLBACK_VALUES = new WeakSet<AttrValue>()

/**
 * Whether the caller certainly wrote `prop` as a function: an arrow written in
 * place, a block-bodied arrow written as an event handler (the parse leaves it
 * `unsupported`), or a bare read of a function the component declares. A
 * handler read by name that may hold `undefined` (`onLike={props.onLike}`) is
 * not: nothing the template receives says it is a function.
 */
function isWrittenFunction(
  { name, value }: IRProp,
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
): boolean {
  if (value.kind !== 'expression') return false
  const parsed = value.parsed
  return (
    parsed?.kind === 'arrow' ||
    // A block-bodied arrow parses as `unsupported`; written as a handler it is a function.
    (parsed?.kind === 'unsupported' && /^on[A-Z]/.test(name)) ||
    (parsed?.kind === 'identifier' && functionNames.has(parsed.name) && !isBound(parsed.name))
  )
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
 */
export function markCallbackProps(
  comp: IRComponent,
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
): IRComponent {
  if (!comp.props.some((p) => isWrittenFunction(p, functionNames, isBound))) return comp
  return {
    ...comp,
    props: comp.props.map((p) => {
      if (!isWrittenFunction(p, functionNames, isBound)) return p
      const value: AttrValue = { kind: 'literal', value: '' }
      CALLBACK_VALUES.add(value)
      return { ...p, value }
    }),
  }
}

/** The spelling of a mark's entry (`'onPick': bf.callback_mark()`), or null for any other value. */
export function callbackMarkEntry(name: string, value: AttrValue): string | null {
  return CALLBACK_VALUES.has(value) ? `${minijinjaHashKey(name)}: bf.callback_mark()` : null
}

export interface PlacementContext {
  /** The units of the elements and calls the call is written inside, innermost first (see `callUnitMj`). */
  enclosing: readonly EnclosingUnit[]
  /** The unit the call opens, with the local that holds a computed key (see `renderComponent`). */
  opened: EnclosingUnit | null
}

/**
 * The reserved entries of the call's props dict, after the props the template
 * passes (so no spread can override them):
 *
 * - `_bf_slot`: the slot of the caller the call is mounted at. The plan
 *   (`planComponentProps`) writes it for a call that derives its scope from the
 *   slot; the root of a loop row gets it here too, with `_bf_own`, since it
 *   still names its host (`bf-h` / `bf-m`) and mints below the slot scope;
 * - `_bf_unit`: the unit the call opens or is written in, when it shows one
 *   (`callUnitMj`);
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
    entries.push(`${minijinjaHashKey('_bf_slot')}: ${literal(comp.slotId)}`, `${minijinjaHashKey('_bf_own')}: true`)
  }
  const unit = callUnitMj(ctx.enclosing, ctx.opened)
  if (unit) entries.push(`${minijinjaHashKey('_bf_unit')}: ${unit}`)
  if (comp.unsendableProps && comp.unsendableProps.length > 0) {
    const marks = comp.unsendableProps.map((p) => `${minijinjaHashKey(p.name)}: ${literal(p.why)}`)
    entries.push(`${minijinjaHashKey('_bf_unsendable')}: {${marks.join(', ')}}`)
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
