/**
 * `items?.map(row)`: the loop IR keeps the array and the chain apart, and every
 * emitter rejoins them with a plain `.`, so a `?.` written between the two has
 * no place to live. A nullish array means no rows, so the source is restated as
 * `(items ?? [])`.
 *
 * Only JS can take that restatement as is. A template-language adapter reads
 * the source text to pick a loop's rows (a child component's row slice, for
 * one) and ranges over a nil value already, so its IR keeps the authored array
 * and only the client JS emitter restates it.
 */

import ts from 'typescript'
import type { IRLoop } from './types.ts'

/** Loops of a template-language compile whose client JS needs the restatement. */
const clientGuarded = new WeakSet<IRLoop>()

/** The `array` each restated loop had before the restatement. */
const authoredArrays = new WeakMap<IRLoop, IRLoop['array']>()

/**
 * Whether emitting `array` followed by plain member calls loses a short-circuit
 * of the source: the call on `array` is optional (`items?.map`,
 * `items?.filter`), or the loop re-reads an iterator off an optional chain
 * (`[...x?.items.entries()]` would spread `undefined`).
 */
export function losesOptionalLink(array: ts.Expression, rereadsIterator: boolean): boolean {
  const { parent } = array
  if (ts.isPropertyAccessExpression(parent) && parent.expression === array && parent.questionDotToken) return true
  return rereadsIterator && ts.isOptionalChain(array)
}

/** The loop with its source restated to yield no rows while it is nullish. */
export function withEmptyFallback(loop: IRLoop): IRLoop {
  const guard = (array: string): string => `(${array} ?? [])`
  const restated: IRLoop = {
    ...loop,
    array: guard(loop.array),
    templateArray: loop.templateArray === undefined ? undefined : guard(loop.templateArray),
  }
  authoredArrays.set(restated, loop.array)
  return restated
}

/**
 * The source as the author's chain reads it, restated or not. What asks which
 * prop a loop iterates reads this, so restating never changes the answer.
 */
export function authoredArray(loop: IRLoop): IRLoop['array'] {
  return authoredArrays.get(loop) ?? loop.array
}

/** Keep `authoredArray` answering for a copy made of `loop`. */
export function copyAuthoredArray(loop: IRLoop, copy: IRLoop): void {
  const array = authoredArrays.get(loop)
  if (array !== undefined) authoredArrays.set(copy, array)
}

export function guardInClientJs(loop: IRLoop): void {
  clientGuarded.add(loop)
}

export function isGuardedInClientJs(loop: IRLoop): boolean {
  return clientGuarded.has(loop)
}
