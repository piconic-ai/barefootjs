/**
 * Build a `BranchLoopPlan` from a `BranchLoop` IR node.
 *
 * Mirrors the legacy `emitBranchLoopBody` dispatch:
 *
 *   - composite path: `buildBranchCompositePlan(loop, cv)` for branches whose
 *     items contain child components or inner loops.
 *   - plain path: build a `BranchPlainLoopPlan` carrying the renderItem
 *     skeleton + a fully-resolved `ReactiveEffectsPlan` + the existing
 *     event-delegation plan.
 */

import type { BranchLoop } from '../../types.ts'
import { buildChainedArrayExpr, varSlotId } from '../../utils.ts'
import { buildComponentLoopPlan } from './build-component-loop.ts'
import { buildBranchCompositePlan } from './build-composite-loop.ts'
import { buildBranchLoopDelegationPlan } from './build-event-delegation.ts'
import { buildReactiveEffectsPlan } from './build-reactive-effects.ts'
import { buildPlainRowCore } from './build-plain-row.ts'
import type { LazyRowScopeInfo } from './lazy-row-eligibility.ts'
import { loopKeyFn, buildChildRefBindings, hasReactiveLoopBindings } from '../shared.ts'
import type {
  BranchCompositeLoopPlan,
  BranchLoopPlan,
  BranchPlainLoopPlan,
} from './branch-loop.ts'

export function buildBranchLoopPlan(
  loop: BranchLoop,
  profileComponentName?: string,
  lazyScope?: LazyRowScopeInfo,
): BranchLoopPlan {
  const containerSlotId = loop.containerSlotId
  const cv = varSlotId(containerSlotId)
  const containerVar = `__loop_${cv}`

  // A row that is a component has to be started by the loop (#4369); the
  // string-template row below only prints its HTML.
  if (loop.childComponent) {
    return {
      kind: 'component',
      component: buildComponentLoopPlan(loop, profileComponentName),
      containerSlotId,
      containerVar,
    }
  }

  if (loop.useElementReconciliation && (loop.nestedComponents?.length || loop.innerLoops?.length)) {
    const composite: BranchCompositeLoopPlan = {
      kind: 'composite',
      composite: buildBranchCompositePlan(loop, cv, profileComponentName),
      containerSlotId,
      containerVar,
    }
    return composite
  }

  const hasReactiveEffects = hasReactiveLoopBindings(loop.bindings)

  // flatMap descriptor mode — see buildPlainLoopPlan (build-loop.ts).
  const fm = loop.flatMapClient
  const arrayExpr = fm
    ? `(${buildChainedArrayExpr(loop)}).flatMap(${fm.params} => ${fm.body})`
    : buildChainedArrayExpr(loop)

  // Shared "wrap item → decide lazy → wrap index" core (#2859 follow-up) —
  // see `build-plain-row.ts`'s module docstring for the full rationale.
  const core = buildPlainRowCore({
    loop,
    arrayExpr,
    callSite: 'branch-plain',
    flatMapLeafItem: Boolean(fm),
    anchored: false,
    scope: lazyScope,
  })
  const { paramHead, paramUnwrap, indexParam, preambleRegions, lazyRow } = core
  const plan: BranchPlainLoopPlan = {
    kind: 'plain',
    rowConstruction: 'string-template',
    containerSlotId,
    containerVar,
    markerId: loop.markerId,
    flatMapLeafItem: fm ? true : undefined,
    arrayExpr,
    keyFn: fm
      ? (fm.keyed ? '(__bfD, __bfI) => String(__bfD.k ?? __bfI)' : 'null')
      : loopKeyFn(loop),
    paramHead,
    paramUnwrap,
    indexParam,
    // Wrap loop-param references to signal-accessor form so the preamble
    // matches the template literal's already-wrapped reads (#1065).
    mapPreambleWrapped: core.mapPreambleWrapped,
    // Lazy row graph (§9, L3) — undefined for every ineligible loop.
    lazyRow,
    template: core.template,
    reactiveEffects: hasReactiveEffects
      ? buildReactiveEffectsPlan({
          attrs: loop.bindings.reactiveAttrs,
          texts: loop.bindings.reactiveTexts,
          conditionals: loop.bindings.conditionals,
          loopParam: loop.param,
          loopParamBindings: loop.paramBindings,
          loopIndex: loop.index,
          profileComponentName,
        })
      : null,
    eventDelegation: buildBranchLoopDelegationPlan(loop, cv, profileComponentName),
    childRefs: buildChildRefBindings(loop.bindings.refs, loop.param, loop.paramBindings, loop.index),
    preambleRegions,
    bodyIsMultiRoot: loop.bodyIsMultiRoot ?? false,
    rowElementCount: loop.rowElementCount,
    profileLoopId: profileComponentName ? `${profileComponentName}#binding:${containerSlotId}` : undefined,
  }
  return plan
}
