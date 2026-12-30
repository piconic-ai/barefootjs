/**
 * Per-prop usage classifier.
 *
 * Pure function of `ClientJsContext` + the init-scope constants
 * classifier output. Returns a `Map<propName, PropUsage>` describing
 * the access kinds observed for each prop (bare / property / index)
 * and whether the prop is consumed as a loop's array expression.
 *
 * Detection runs through `collectPropAccesses` (an AST walk) so
 * optional-chaining (`<name>?.foo`) and computed access patterns are
 * caught — a regex `\\b<name>\\.[a-zA-Z_]` would silently miss the `?.`
 * case.
 */

import type { ConstantInfo, PropUsage } from '../types.ts'
import type { ClientJsContext } from './types.ts'
import { collectPropAccesses, type PropAccessKindMap } from './walk-prop-accesses.ts'

export function computePropUsage(
  ctx: ClientJsContext,
  /** Constants the emitter is going to ship (scope === 'init'). Mirrors
   *  the source set the pre-Stage C.2 `detectPropsWithPropertyAccess`
   *  scanned, so the `{}` default decision stays byte-identical for any
   *  source the regex did catch. */
  initScopeConstants: readonly ConstantInfo[],
): Map<string, PropUsage> {
  const propNames = new Set(ctx.propsParams.map(p => p.name))
  const accesses: PropAccessKindMap = new Map()

  // Same source set as the legacy scan: conditional branch HTML +
  // condition, loop template, dynamic text expression, and init-scope
  // constant initializers.
  for (const elem of ctx.conditionalElements) {
    collectPropAccesses(elem.whenTrueHtml, propNames, accesses)
    collectPropAccesses(elem.whenFalseHtml, propNames, accesses)
    collectPropAccesses(elem.condition, propNames, accesses)
  }
  for (const elem of ctx.loopElements) {
    collectPropAccesses(elem.template, propNames, accesses)
  }
  for (const elem of ctx.dynamicElements) {
    collectPropAccesses(elem.expression, propNames, accesses)
  }
  for (const c of initScopeConstants) {
    if (c.value) collectPropAccesses(c.value, propNames, accesses)
  }

  const usage = new Map<string, PropUsage>()
  for (const prop of ctx.propsParams) {
    const accessKinds = accesses.get(prop.name) ?? new Set()
    let usedAsLoopArray = false
    for (const loop of ctx.loopElements) {
      // `Object.keys/values(prop)` as the whole source is a kept call
      // (`keepsObjectCall`): the prop takes the same omitted-value guard.
      const array = (loop.authoredArray ?? loop.array).trim()
      // A filtered or sorted loop holds the same text as its source, unguarded.
      const keptCall = !loop.filterPredicate && !loop.sortComparator
        && (array === `Object.keys(${prop.name})` || array === `Object.values(${prop.name})`)
      if (array === prop.name || keptCall) {
        usedAsLoopArray = true
        break
      }
    }
    usage.set(prop.name, { propName: prop.name, accessKinds, usedAsLoopArray })
  }

  return usage
}

/** Convenience predicate: does this prop need a `{}` default in the
 *  destructure to guard against `undefined.xxx` at runtime? */
export function propHasPropertyAccess(u: PropUsage | undefined): boolean {
  if (!u) return false
  return u.accessKinds.has('property') || u.accessKinds.has('index')
}

/**
 * Which of `propNames` guard a conditional branch. A prop in this set must
 * NOT get a `{}` fallback even when it has property access — `{}` is truthy,
 * so the branch would always render when the caller omits the prop.
 */
export function computePropsUsedAsConditions(
  ctx: Pick<ClientJsContext, 'conditionalElements' | 'clientOnlyConditionals'>,
  propNames: ReadonlySet<string>,
): Set<string> {
  const result = new Set<string>()
  for (const cond of ctx.conditionalElements) {
    if (propNames.has(cond.condition)) result.add(cond.condition)
  }
  for (const cond of ctx.clientOnlyConditionals) {
    if (propNames.has(cond.condition)) result.add(cond.condition)
  }
  return result
}
