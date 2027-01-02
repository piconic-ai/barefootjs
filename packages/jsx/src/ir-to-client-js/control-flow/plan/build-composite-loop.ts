/**
 * Build `CompositeLoopPlan` for top-level (`emitCompositeElementReconciliation`)
 * and branch-scoped (`emitCompositeBranchLoop`) composite loops.
 *
 * The two contexts share the same renderItem body shape — only the container
 * variable, the array expression chaining, and indentation differ. Both
 * variants are produced by the same builder so the stringifier sees one
 * consistent Plan.
 */

import type { TopLevelLoop, BranchLoop, LoopChildConditional } from '../../types.ts'
import type { IRLoopChildComponent } from '../../../types.ts'
import { buildChainedArrayExpr, varSlotId, wrapLoopParamAsAccessor, loopContainerVar, loopMarkerArg } from '../../utils.ts'
import {
  loopKeyFn,
  destructureLoopParam,
  buildDepthLevels,
  buildChildRefBindings,
  hasReactiveLoopBindings,
} from '../shared.ts'
import { buildReactiveEffectsPlan } from './build-reactive-effects.ts'
import { buildInnerLoopsPlan } from './build-inner-loop.ts'
import { renderPreamble, irToHtmlTemplate } from '../../html-template.ts'
import type { CompositeLoopPlan } from './types.ts'

/** @internal — prefer `buildLoopPlan`. */
export function buildTopLevelCompositePlan(elem: TopLevelLoop, profileComponentName?: string): CompositeLoopPlan {
  const nestedComps = elem.nestedComponents!
  const depthLevels = buildDepthLevels(elem.innerLoops ?? [], nestedComps, elem.bindings.events)
  const { head: paramHead, unwrap: paramUnwrap } = destructureLoopParam(elem.param, elem.paramBindings)
  const wrap = (expr: string) => wrapLoopParamAsAccessor(expr, elem.param, elem.paramBindings, elem.index)

  const outerCompsByDepth = nestedComps.filter(c => !c.loopDepth || c.loopDepth === 0)

  return {
    kind: 'composite',
    rowConstruction: 'string-template',
    containerVar: loopContainerVar(elem),
    markerId: elem.markerId,
    markerArg: loopMarkerArg(elem),
    arrayExpr: buildChainedArrayExpr(elem),
    keyFn: loopKeyFn(elem),
    paramHead,
    paramUnwrap,
    indexParam: elem.index || '__idx',
    mapPreambleWrapped: elem.preamble
      ? renderPreamble(elem.preamble, {
          transformJs: wrap,
          renderLeaf: (ir) => irToHtmlTemplate(ir, undefined, 1, [{ param: elem.param, bindings: elem.paramBindings, index: elem.index }], undefined),
        })
      : '',
    template: elem.template,
    outerComps: filterCondCompsOut(outerCompsByDepth, elem.bindings.conditionals),
    outerEvents: elem.bindings.events.filter(ev => ev.nestedLoops.length === 0),
    childRefs: buildChildRefBindings(elem.bindings.refs, elem.param, elem.paramBindings, elem.index),
    innerLoops: buildInnerLoopsPlan({
      levels: depthLevels,
      parentElVar: '__el',
      outerLoopParam: elem.param,
      outerLoopParamBindings: elem.paramBindings,
      outerLoopIndex: elem.index,
      rowHasPortal: elem.bindings.refs.some(r => r.ssrPortalOwner),
    }),
    loopParam: elem.param,
    loopParamBindings: elem.paramBindings,
    loopIndex: elem.index,
    reactiveEffects: hasReactive(elem)
      ? buildReactiveEffectsPlan({
          attrs: elem.bindings.reactiveAttrs,
          texts: elem.bindings.reactiveTexts,
          conditionals: elem.bindings.conditionals,
          loopParam: elem.param,
          loopParamBindings: elem.paramBindings,
          loopIndex: elem.index,
          profileComponentName,
        })
      : null,
    branchClearChildren: false,
    topIndent: '  ',
    bodyIndent: '    ',
    bodyIsMultiRoot: elem.bodyIsMultiRoot ?? false,
    rowElementCount: elem.rowElementCount,
    profileLoopId: profileComponentName ? `${profileComponentName}#binding:${elem.slotId}` : undefined,
    profileComponentName,
  }
}

export function buildBranchCompositePlan(loop: BranchLoop, cv: string, profileComponentName?: string): CompositeLoopPlan {
  const nestedComps = loop.nestedComponents!
  const innerLoops = loop.innerLoops ?? []
  const childEvents = loop.bindings.events
  const depthLevels = buildDepthLevels(innerLoops, nestedComps, childEvents)
  const { head: paramHead, unwrap: paramUnwrap } = destructureLoopParam(loop.param, loop.paramBindings)
  const wrap = (expr: string) => wrapLoopParamAsAccessor(expr, loop.param, loop.paramBindings, loop.index)

  const outerCompsByDepth = nestedComps.filter(c => !c.loopDepth || c.loopDepth === 0)

  return {
    kind: 'composite',
    rowConstruction: 'string-template',
    containerVar: `__loop_${cv}`,
    markerId: loop.markerId,
    markerArg: loopMarkerArg(loop),
    // Chain `.filter()` / `.toSorted()` onto the source array so the mapArray
    // call emitted inside the branch tracks signals read by the predicate
    // / comparator (#1434).
    arrayExpr: buildChainedArrayExpr(loop),
    keyFn: loopKeyFn(loop),
    paramHead,
    paramUnwrap,
    indexParam: loop.index || '__idx',
    mapPreambleWrapped: loop.preamble
      ? renderPreamble(loop.preamble, {
          transformJs: wrap,
          renderLeaf: (ir) => irToHtmlTemplate(ir, undefined, 1, [{ param: loop.param, bindings: loop.paramBindings, index: loop.index }], undefined),
        })
      : '',
    template: loop.template,
    outerComps: filterCondCompsOut(outerCompsByDepth, loop.bindings.conditionals),
    outerEvents: childEvents.filter(ev => ev.nestedLoops.length === 0),
    childRefs: buildChildRefBindings(loop.bindings.refs, loop.param, loop.paramBindings, loop.index),
    innerLoops: buildInnerLoopsPlan({
      levels: depthLevels,
      parentElVar: '__el',
      outerLoopParam: loop.param,
      outerLoopParamBindings: loop.paramBindings,
      outerLoopIndex: loop.index,
      rowHasPortal: loop.bindings.refs.some(r => r.ssrPortalOwner),
    }),
    loopParam: loop.param,
    loopParamBindings: loop.paramBindings,
    loopIndex: loop.index,
    reactiveEffects: hasReactiveBranch(loop)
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
    branchClearChildren: true,
    topIndent: '      ',
    bodyIndent: '        ',
    bodyIsMultiRoot: loop.bodyIsMultiRoot ?? false,
    rowElementCount: loop.rowElementCount,
    profileLoopId: profileComponentName ? `${profileComponentName}#binding:${loop.containerSlotId}` : undefined,
    profileComponentName,
  }
}

/**
 * Drop outer-level child components whose `slotId` lives inside one of the
 * loop body's reactive conditional branches. Those components are managed by
 * the conditional's own `insert(...)` bindEvents — initialising them here
 * too would double-wire event handlers (#929).
 */
function filterCondCompsOut(
  outerComps: readonly IRLoopChildComponent[],
  conditionals: readonly LoopChildConditional[] | undefined,
): IRLoopChildComponent[] {
  if (!conditionals?.length) return [...outerComps]
  const condCompSlotIds = new Set<string>()
  for (const cond of conditionals) {
    for (const comp of [...cond.whenTrue.childComponents, ...cond.whenFalse.childComponents]) {
      if (comp.slotId) condCompSlotIds.add(comp.slotId)
    }
  }
  if (condCompSlotIds.size === 0) return [...outerComps]
  return outerComps.filter(c => !c.slotId || !condCompSlotIds.has(c.slotId))
}

function hasReactive(elem: TopLevelLoop): boolean {
  return hasReactiveLoopBindings(elem.bindings)
}

function hasReactiveBranch(loop: BranchLoop): boolean {
  return hasReactiveLoopBindings(loop.bindings)
}
