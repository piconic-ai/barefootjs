/**
 * Where a component call sits, spelled for the ERB runtime (spec/scope-ids.md).
 *
 * The compiler decides, once, which unit each call is written in or opens, the
 * loops around it and the props that cannot cross a unit (`IRComponent.opens`,
 * `inUnit`, `passedVia`, `rowPath`, `unsendableProps`; spec/compiler.md "Scope
 * units"). This module spells those facts as the reserved keys of the
 * `render_child` hash and as the first statement of a component's template; the
 * runtime (`lib/barefoot_js.rb`, `Context#client_root` / `#server_scope`) mints
 * the ids from them. Nothing here hashes or mints: one decision, in
 * `packages/shared/src/scope-id.ts` and its Ruby port.
 *
 * The reserved keys are the runtime's `CALL_KEYS`; the runtime strips them
 * before a renderer or a template sees the props.
 */

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRScopeUnit, type IRProp } from '@barefootjs/jsx'
import { rubyStringLiteral, rubySymbolKey } from './lib/ruby-naming.ts'

/**
 * The block parameter (and the template-level local) holding the row path of
 * the loops around the code that reads it. The template starts with the path
 * the instance received; each loop that has a component call in its row
 * rebinds the name to the path extended by its row key (`Context#row_scope`),
 * so an inner loop extends the row it is in and no name a callback binds can
 * hide a key.
 */
export const ROW_LOCAL = '__bf_row'

/** The block parameter holding the row index of an unkeyed loop over `Object.keys()` / `Object.values()`, which binds none. */
export const ROW_INDEX_LOCAL = '__bf_i'

/** How the adapter spells an attribute value (a permanent key that is computed at render) as a Ruby expression. */
export type AttrValueRuby = (value: AttrValue) => string

/** The Ruby expression for the runtime unit `unit` stands for. A computed key is evaluated where the node is written. */
export function unitRuby(unit: IRScopeUnit, attr: AttrValueRuby): string {
  if (unit.kind === 'region') return `bf.unit_region(${rubyStringLiteral(unit.id)})`
  const { key } = unit
  if (key.kind === 'literal') return `bf.unit_permanent(${rubyStringLiteral(key.value)})`
  return `bf.unit_permanent(${attr(key.value)}, ${key.fallback ? attr(key.fallback) : 'nil'})`
}

/**
 * Whether the runtime may resolve `unit` to no unit: a permanent node whose key
 * is computed (or empty) names none when the key comes out empty, and the
 * router reads the node as ordinary content (`Context#unit_permanent`).
 */
export function mayBeUnnamed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && (unit.key.kind !== 'literal' || unit.key.value === '')
}

/** A unit an enclosing element opens, with the Ruby that stands for it where a call below reads it (see `ErbAdapter#renderElement`). */
export interface EnclosingUnit {
  unit: IRScopeUnit
  ruby: string
}

/**
 * The Ruby expression for the unit a call renders in, as far as the caller
 * shows it: the unit the call opens, else the innermost unit written around it
 * (`enclosing`, innermost first, the units of the elements the call is written
 * inside, outside the component's own root element; a computed key is read
 * where its element opens, since a loop below can bind the name again). A permanent node whose key
 * comes out empty opens nothing, so the next enclosing unit applies, as in the
 * reference; the chain ends at the first unit that always names itself, and a
 * chain that ends open falls back to the host's own unit. A call that is the
 * argument of another call (`passedVia`) lands where that callee places it,
 * which only the callee's own source shows (a layout that renders its children
 * inside a `<Region>`): a template renders what it passes before the callee
 * does, so the unit the callee adds cannot reach the instance
 * (`children-placed-in-callee-unit`). The units written around the call are
 * still in `enclosing`. `null` when no unit is written around the call.
 */
export function callUnitRuby(
  comp: Pick<IRComponent, 'opens'>,
  enclosing: readonly EnclosingUnit[],
  attr: AttrValueRuby,
): string | null {
  const chain: string[] = []
  const units: EnclosingUnit[] = [...(comp.opens ? [{ unit: comp.opens, ruby: unitRuby(comp.opens, attr) }] : []), ...enclosing]
  for (const { unit, ruby } of units) {
    chain.push(ruby)
    if (!mayBeUnnamed(unit)) break
  }
  if (chain.length === 0) return null
  return chain.length === 1 ? chain[0]! : `(${chain.join(' || ')})`
}

/**
 * The names among `unsendable` whose written value is certainly a function:
 * an arrow written in place, or a bare read of a function the component
 * declares. A template is given data, never a function (callback props are
 * dropped from the call), so this is how the runtime knows the caller passed
 * one. A handler read by name that may hold `undefined` (`onLike={props.onLike}`)
 * is not here: nothing the template receives says it is a function.
 */
function functionValuedNames(
  props: readonly IRProp[],
  unsendable: NonNullable<IRComponent['unsendableProps']>,
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
): string[] {
  const names: string[] = []
  for (const { name, why } of unsendable) {
    if (why !== 'function') continue
    const prop = props.find(p => p.name === name)
    const parsed = prop?.value.kind === 'expression' ? prop.value.parsed : undefined
    if (parsed?.kind === 'arrow') names.push(name)
    else if (parsed?.kind === 'identifier' && functionNames.has(parsed.name) && !isBound(parsed.name)) names.push(name)
  }
  return names
}

export interface PlacementContext {
  /** The units of the elements the call is written inside, innermost first (see `callUnitRuby`). */
  enclosing: readonly EnclosingUnit[]
  /** Spell a computed permanent key. */
  attr: AttrValueRuby
  /** Names the component declares as functions (local functions, function-valued consts, signal setters). */
  functionNames: ReadonlySet<string>
  /** Whether a name is bound by a loop row or callback at the call (it hides a component-level name). */
  isBound: (name: string) => boolean
}

/**
 * The reserved entries of the call's props hash, after the props the template
 * passes:
 *
 * - `_bf_slot`: the slot of the caller the call is mounted at. The plan
 *   (`planComponentProps`) writes it for a call that derives its scope from the
 *   slot; the root of a loop row gets it here too, with `_bf_row_root`, since it
 *   still names its host (`bf-h` / `bf-m`) and mints below the slot scope;
 * - `_bf_row`: the row path of the loops around the call, when there are some;
 * - `_bf_in`: the unit the call opens or is written in, when it shows one (`callUnitRuby`);
 * - `_bf_unsendable` / `_bf_fn`: the props the compiler found cannot reach an
 *   independent root, on a call that may cross a unit.
 */
export function placementEntries(comp: IRComponent, ctx: PlacementContext): string[] {
  const entries: string[] = []
  if (comp.slotId && !derivesScopeFromSlot(comp)) {
    entries.push(`${rubySymbolKey('_bf_slot')} ${rubyStringLiteral(comp.slotId)}`, `${rubySymbolKey('_bf_row_root')} true`)
  }
  if (comp.rowPath && comp.rowPath.length > 0) entries.push(`${rubySymbolKey('_bf_row')} ${ROW_LOCAL}`)
  const unit = callUnitRuby(comp, ctx.enclosing, ctx.attr)
  if (unit) entries.push(`${rubySymbolKey('_bf_in')} ${unit}`)
  if (comp.unsendableProps && comp.unsendableProps.length > 0) {
    const marks = comp.unsendableProps.map(p => `${rubyStringLiteral(p.name)} => ${rubyStringLiteral(p.why)}`)
    entries.push(`${rubySymbolKey('_bf_unsendable')} { ${marks.join(', ')} }`)
    const fn = functionValuedNames(comp.props, comp.unsendableProps, ctx.functionNames, ctx.isBound)
    if (fn.length > 0) entries.push(`${rubySymbolKey('_bf_fn')} [${fn.map(rubyStringLiteral).join(', ')}]`)
  }
  return entries
}

/**
 * The statement a component's template starts with: it names the instance
 * (`client_root` for a `"use client"` component, `server_scope` for one
 * without; the runtime's `Context#client_root`), in the unit its own root
 * element opens when that is fixed (`own`), and binds the row path the
 * instance passes on to the calls in its body. Emits no output.
 */
export function scopeHead(componentName: string, interactive: boolean, own: string | null): string {
  const call = interactive ? 'client_root' : 'server_scope'
  const args = own ? `${rubyStringLiteral(componentName)}, ${own}` : rubyStringLiteral(componentName)
  return `<%- bf.${call}(${args}) -%>\n<%- ${ROW_LOCAL} = bf._row -%>\n`
}
