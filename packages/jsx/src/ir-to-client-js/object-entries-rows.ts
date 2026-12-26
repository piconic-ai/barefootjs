/**
 * `Object.entries(o).map(([k, v]) => …)`: Phase 1 splits the tuple into
 * `IRLoop.index` + `IRLoop.param` for the template adapters, which range over
 * a map natively. The client iterates the real `Object.entries(o)` array, so
 * each row item IS the `[key, value]` tuple and there is no index binding.
 * Restate such a loop as the ordinary array destructure it is in JS, so every
 * client loop path reads `k` / `v` off the row item (#951's machinery).
 */

import type { ComponentIR, IRLoop, LoopParamBinding } from '../types.ts'

function tupleBinding(name: string, index: number): LoopParamBinding {
  return { name, path: `[${index}]`, segments: [{ kind: 'index', index }] }
}

function asDestructuredRow(loop: IRLoop): IRLoop {
  if (loop.objectIteration !== 'entries' || loop.index === null) return loop
  return {
    ...loop,
    param: `[${loop.index}, ${loop.param}]`,
    index: null,
    indexType: undefined,
    paramType: undefined,
    paramBindings: [tupleBinding(loop.index, 0), tupleBinding(loop.param, 1)],
  }
}

/**
 * Apply `asDestructuredRow` to every loop in the tree, wherever it sits
 * (branches, component children, preamble segments). Copy-on-write: the IR is
 * shared with the adapters and is never mutated, and a tree without such a
 * loop is returned as is.
 */
function rewrite(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next = value.map(rewrite)
    return next.some((v, i) => v !== value[i]) ? next : value
  }
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  let copy: Record<string, unknown> | null = null
  for (const [key, child] of Object.entries(value)) {
    const next = rewrite(child)
    if (next !== child) (copy ??= { ...(value as Record<string, unknown>) })[key] = next
  }
  const node = (copy ?? value) as Record<string, unknown>
  return node.type === 'loop' ? asDestructuredRow(node as unknown as IRLoop) : node
}

export function withObjectEntriesRows(ir: ComponentIR): ComponentIR {
  const root = rewrite(ir.root) as ComponentIR['root']
  return root === ir.root ? ir : { ...ir, root }
}
