/**
 * Where a component call sits, spelled for the Twig runtime (spec/scope-ids.md).
 *
 * The compiler decides, once, which unit each call is written in or opens, the
 * loops around it and the props that cannot cross a unit (`IRComponent.opens`,
 * `inUnit`, `passedVia`, `rowPath`, `unsendableProps`; spec/compiler.md "Scope
 * units"). This module spells those facts as the reserved keys of the
 * `render_child` hash and as the first statement of a component's template; the
 * runtime (`packages/adapter-php/src/BarefootJS.php`, `client_root` /
 * `server_root` / `child_of`) mints the ids from them. Nothing here hashes or
 * mints: one decision, in `packages/shared/src/scope-id.ts` and its PHP port.
 *
 * The reserved keys are the runtime's `RESERVED_CALL_KEYS`; the runtime strips
 * them before a renderer or a template sees the props.
 */

import { derivesScopeFromSlot, type AttrValue, type IRComponent, type IRProp, type IRScopeUnit } from '@barefootjs/jsx'
import { twigHashKey, twigStringLiteral } from './lib/twig-naming.ts'

/** How the adapter spells an attribute value (a permanent key that is computed at render) as a Twig expression. */
export type AttrValueTwig = (value: AttrValue) => string

/** The Twig expression for the runtime unit `unit` stands for. A computed key is evaluated where the node is written. */
export function unitTwig(unit: IRScopeUnit, attr: AttrValueTwig): string {
  if (unit.kind === 'region') return `bf.region_unit(${twigStringLiteral(unit.id)})`
  const { key } = unit
  if (key.kind === 'literal') return `bf.permanent_unit(${twigStringLiteral(key.value)})`
  return `bf.permanent_unit(${attr(key.value)}, ${key.fallback ? attr(key.fallback) : 'null'})`
}

/**
 * Whether the runtime may resolve `unit` to no unit: a permanent node whose key
 * is computed (or empty) names none when the key comes out empty, and the
 * router reads the node as ordinary content (`BarefootJS::permanent_unit`).
 */
export function mayBeUnnamed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && (unit.key.kind !== 'literal' || unit.key.value === '')
}

/** A unit an enclosing element or call opens, with the Twig that stands for it where a call below reads it. */
export interface EnclosingUnit {
  unit: IRScopeUnit
  twig: string
}

/**
 * The Twig expression for the unit a call renders in, as far as the caller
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
 * around the call. Twig's `or` yields a boolean, so the chain is `?:`.
 */
export function callUnitTwig(
  comp: Pick<IRComponent, 'opens'>,
  enclosing: readonly EnclosingUnit[],
  attr: AttrValueTwig,
): string | null {
  const chain: string[] = []
  const units: EnclosingUnit[] = [...(comp.opens ? [{ unit: comp.opens, twig: unitTwig(comp.opens, attr) }] : []), ...enclosing]
  for (const { unit, twig } of units) {
    chain.push(twig)
    if (!mayBeUnnamed(unit)) break
  }
  if (chain.length === 0) return null
  return chain.length === 1 ? chain[0]! : `(${chain.join(' ?: ')})`
}

/**
 * The names of the props the caller certainly wrote as a function: an arrow
 * written in place, a block-bodied arrow written as an event handler (the
 * parse leaves it `unsupported`), or a bare read of a function the component
 * declares. A template is given data, never a function (callback props are
 * dropped from the call), so this is how the runtime knows the caller passed
 * one. It is sent for every call, marked or not: whether the call crosses a
 * unit can depend on the callee's root, which only the callee's own template
 * settles (an imported component whose root opens a unit), and the runtime
 * refuses the function then. A handler read by name that may hold `undefined`
 * (`onLike={props.onLike}`) is not here: nothing the template receives says it
 * is a function.
 *
 * Props apply left to right, so a spread after the prop may replace it: such a
 * name is `open`, refused only when no spread gave the prop a value.
 */
function functionValuedNames(
  props: readonly IRProp[],
  functionNames: ReadonlySet<string>,
  isBound: (name: string) => boolean,
): { fixed: string[]; open: string[] } {
  const fixed: string[] = []
  const open: string[] = []
  props.forEach(({ name, value }, i) => {
    if (value.kind !== 'expression') return
    const parsed = value.parsed
    const isFunction =
      parsed?.kind === 'arrow' ||
      // A block-bodied arrow parses as `unsupported`; written as a handler it is a function.
      (parsed?.kind === 'unsupported' && /^on[A-Z]/.test(name)) ||
      (parsed?.kind === 'identifier' && functionNames.has(parsed.name) && !isBound(parsed.name))
    if (!isFunction) return
    ;(props.slice(i + 1).some(p => p.value.kind === 'spread') ? open : fixed).push(name)
  })
  return { fixed, open }
}

export interface PlacementContext {
  /** The units of the elements and calls the call is written inside, innermost first (see `callUnitTwig`). */
  enclosing: readonly EnclosingUnit[]
  /** Spell a computed permanent key. */
  attr: AttrValueTwig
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
 *   slot; the root of a loop row gets it here too, with `_bf_own`, since it
 *   still names its host (`bf-h` / `bf-m`) and mints below the slot scope;
 * - `_bf_unit`: the unit the call opens or is written in, when it shows one
 *   (`callUnitTwig`);
 * - `_bf_unsendable`: the props the compiler found cannot reach an independent
 *   root, on a call that may cross a unit; `_bf_fn` / `_bf_fn_open`: the props
 *   written as a function, on any call (see `functionValuedNames`).
 *
 * The row path of the loops around the call is not here: `bf.row_push` /
 * `bf.row_pop` keep it on the instance whose template renders the loops.
 */
export function placementEntries(comp: IRComponent, ctx: PlacementContext): string[] {
  const entries: string[] = []
  if (comp.slotId && !derivesScopeFromSlot(comp)) {
    entries.push(`${twigHashKey('_bf_slot')}: ${twigStringLiteral(comp.slotId)}`, `${twigHashKey('_bf_own')}: true`)
  }
  const unit = callUnitTwig(comp, ctx.enclosing, ctx.attr)
  if (unit) entries.push(`${twigHashKey('_bf_unit')}: ${unit}`)
  if (comp.unsendableProps && comp.unsendableProps.length > 0) {
    const marks = comp.unsendableProps.map(p => `${twigStringLiteral(p.name)}: ${twigStringLiteral(p.why)}`)
    entries.push(`${twigHashKey('_bf_unsendable')}: {${marks.join(', ')}}`)
  }
  const { fixed, open } = functionValuedNames(comp.props, ctx.functionNames, ctx.isBound)
  if (fixed.length > 0) entries.push(`${twigHashKey('_bf_fn')}: [${fixed.map(twigStringLiteral).join(', ')}]`)
  if (open.length > 0) entries.push(`${twigHashKey('_bf_fn_open')}: [${open.map(twigStringLiteral).join(', ')}]`)
  return entries
}

/**
 * The statement a component's template starts with: it names the instance
 * (`client_root` for a `"use client"` component, `server_root` for one
 * without; the runtime's `BarefootJS::client_root`), in the unit its own root
 * element opens when that is fixed (`own`). An expression, not a `{% set %}`: a
 * binding would shadow a prop of the same name. Both return '', so nothing is
 * written.
 */
export function scopeHead(componentName: string, interactive: boolean, own: string | null): string {
  const call = interactive ? 'client_root' : 'server_root'
  const args = own ? `${twigStringLiteral(componentName)}, ${own}` : twigStringLiteral(componentName)
  return `{{ bf.${call}(${args}) }}`
}
