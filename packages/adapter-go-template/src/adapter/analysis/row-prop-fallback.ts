/**
 * `prop={row.x || undefined}` on a child inside a loop row.
 *
 * The IR keeps the fallback on a component prop, and outside a row the
 * constructor evaluates it. Two row paths can't: a rows-field loop builds
 * each child from a row ACCESSOR, and a template-side override of a child
 * with its own default for the prop would pass an explicit undefined that
 * the Go child never defaults. Both read the operand, with
 * `presenceOrUndefined` set. A falsy operand then reaches the child as its
 * zero value.
 */

import { BindingScope, freeIdentifiers, stringifyParsedExpr } from '@barefootjs/jsx'
import type { ComponentIR, IRLoop, IRProp } from '@barefootjs/jsx'

import { isRowsFieldLoop } from '../lib/nested-rows-field.ts'

type HasDefault = (childName: string, propName: string) => boolean
type PeelRule = (childName: string, prop: IRProp) => boolean

/** `prop` without its `|| undefined`, or `prop` itself when it has none or reads no row name. */
function peeledProp(prop: IRProp, rowScope: BindingScope): IRProp {
  const value = prop.value
  if (value.kind !== 'expression') return prop
  const parsed = value.parsed
  if (parsed?.kind !== 'logical' || parsed.op !== '||') return prop
  if (parsed.right.kind !== 'identifier' || parsed.right.name !== 'undefined') return prop
  if (![...(freeIdentifiers(parsed.left) ?? [])].some(name => rowScope.isBound(name))) return prop
  return {
    ...prop,
    value: { kind: 'expression', expr: stringifyParsedExpr(parsed.left), parsed: parsed.left, presenceOrUndefined: true },
  }
}

/** `items` mapped by `map`, keeping the same array when no item changed. */
function mapShared<T>(items: T[], map: (item: T) => T): T[] {
  const mapped = items.map(map)
  return mapped.every((item, i) => item === items[i]) ? items : mapped
}

/**
 * Copy-on-write walk of an IR subtree. `rowScope` is null outside every loop;
 * `rowsBody` marks the component a rows-field loop builds its rows from.
 */
function visit(node: unknown, rowScope: BindingScope | null, hasDefault: HasDefault, rowsBody = false): unknown {
  if (Array.isArray(node)) return mapShared(node, item => visit(item, rowScope, hasDefault, rowsBody))
  if (node === null || typeof node !== 'object' || Object.getPrototypeOf(node) !== Object.prototype) return node
  const source = node as Record<string, unknown>

  let scope = rowScope
  let bodyIsRowsField = false
  if (source.type === 'loop') {
    const loop = node as IRLoop
    bodyIsRowsField = !!loop.childComponent && isRowsFieldLoop(loop, rowScope ?? BindingScope.EMPTY)
    scope = (rowScope ?? BindingScope.EMPTY).enterLoopRow(loop)
  }

  let changed = false
  const copy: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(source)) {
    // A loop names its rows-field child twice: `childComponent` and `children`.
    const isBody = source.type === 'loop' ? bodyIsRowsField && (key === 'childComponent' || key === 'children') : false
    copy[key] = visit(child, scope, hasDefault, isBody)
    changed ||= copy[key] !== child
  }

  // A component node, or a loop's `childComponent` summary of one.
  if (scope && typeof source.name === 'string' && Array.isArray(source.props)) {
    const name = source.name
    const peels: PeelRule = (childName, prop) => rowsBody || hasDefault(childName, prop.name)
    const props = mapShared(copy.props as IRProp[], prop => (peels(name, prop) ? peeledProp(prop, scope) : prop))
    changed ||= props !== copy.props
    copy.props = props
  }
  return changed ? copy : node
}

/** `ir` with the row-reading `|| undefined` props above peeled; `ir` itself when there are none. */
export function peelRowPropFallbacks(ir: ComponentIR, hasDefault: HasDefault): ComponentIR {
  const root = visit(ir.root, null, hasDefault) as ComponentIR['root']
  return root === ir.root ? ir : { ...ir, root }
}
