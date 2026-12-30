/**
 * `Object.entries(o).map(([k, v]) => …)`: Phase 1 splits the tuple into
 * `IRLoop.index` + `IRLoop.param` for the template adapters, which range over
 * a map natively. The client iterates the real `Object.entries(o)` array, so
 * each row item IS the `[key, value]` tuple and there is no index binding.
 * Restate such a loop as the ordinary array destructure it is in JS, so every
 * client loop path reads `k` / `v` off the row item (#951's machinery). Array
 * `.entries()` loops with a left-out slot are restated the same way.
 */

import type { ComponentIR, IRLoop, LoopParamBinding } from '../types.ts'
import { copyAuthoredArray, isGuardedInClientJs, withEmptyFallback } from '../optional-loop-source.ts'

function tupleBinding(name: string, index: number): LoopParamBinding {
  return { name, path: `[${index}]`, segments: [{ kind: 'index', index }] }
}

/** The name Phase 1 gives a slot the callback left out. */
function isOmittedSlot(name: string): boolean {
  return name === '__bf_k' || name === '__bf_v'
}

/**
 * Array `.entries()` loops need this only when a slot was left out (`([i])`,
 * `([, v])`): the client then keeps the authored pattern's shape, which the
 * delegated row lookups destructure off the row item.
 */
function asDestructuredRow(loop: IRLoop): IRLoop {
  if (loop.index === null) return loop
  const slots = [loop.index, loop.param]
  const restates = loop.objectIteration === 'entries'
    || (loop.iterationShape === 'entries' && slots.some(isOmittedSlot))
  if (!restates) return loop
  const names = slots.map(name => (isOmittedSlot(name) ? '' : name))
  return {
    ...loop,
    param: `[${names.join(', ')}]`,
    index: null,
    keyReadsIndex: undefined,
    indexType: undefined,
    paramType: undefined,
    paramBindings: names.flatMap((name, i) => (name ? [tupleBinding(name, i)] : [])),
  }
}

/**
 * Apply the client-only loop restatements (`asDestructuredRow`, and the empty
 * fallback of `optional-loop-source.ts`) to every loop in the tree, wherever it
 * sits (branches, component children, preamble segments). Copy-on-write: the IR is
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
  if (node.type !== 'loop') return node
  const loop = node as unknown as IRLoop
  // Asked of `value`, the node Phase 1 built: `node` may be a copy of it.
  // A template-language compile restates here; a JS-runtime one already did in Phase 1.
  const restated = isGuardedInClientJs(value as IRLoop) ? withEmptyFallback(loop) : loop
  if (restated === loop) copyAuthoredArray(value as IRLoop, loop)
  const row = asDestructuredRow(restated)
  copyAuthoredArray(restated, row)
  return row
}

export function withObjectEntriesRows(ir: ComponentIR): ComponentIR {
  const root = rewrite(ir.root) as ComponentIR['root']
  return root === ir.root ? ir : { ...ir, root }
}
