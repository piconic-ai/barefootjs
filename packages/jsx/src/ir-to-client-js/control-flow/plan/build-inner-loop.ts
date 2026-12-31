/**
 * Build `InnerLoopPlan[]` from the legacy `DepthLevel[]` walk.
 *
 * Mirrors the legacy `emitInnerLoopSetup` recursion exactly:
 *   - Skip levels with `insideConditional` (those are emitted by
 *     `stringifyBranchInnerLoops` inside an arm body).
 *   - Sibling levels at the same depth are flattened into the top-level
 *     list; deeper levels become `childLevels` of the immediately-preceding
 *     ancestor.
 *   - Every level gets the full reactive `mapArray` emission (#2865 —
 *     the former "static forEach, setup-only" shortcut for a nested
 *     `.map()` whose array didn't textually mention the outer loop's item
 *     silently froze any OTHER reactivity the inner array or its rows
 *     depended on: a signal, a memo, a prop, an imported function call, a
 *     preamble local, a destructured outer param, an outer-index-derived
 *     array — none of those are "the outer item", so `refsParent` missed
 *     all of them, and the static emitter never wired a single
 *     `createEffect` for the row's own reactiveTexts/reactiveAttrs/
 *     conditionals either. A `mapArray` over a genuinely non-reactive
 *     array just subscribes to nothing and runs once — a strict superset
 *     of what the deleted static path did).
 *   - Recurse with `inner.param` as the new outerLoopParam so deeper
 *     levels see their immediate parent.
 */

import type {
  LoopChildConditional,
  LoopChildEvent,
  NestedLoop,
} from '../../types.ts'
import type {
  AttrValue,
  IRLoopChildComponent,
  IRNode,
  LoopParamBinding,
} from '../../../types.ts'
import { AttrValueOf, pickAttrMeta } from '../../../types.ts'
import {
  wrapLoopParamAsAccessor,
  rowBoundNames,
  unionNames,
  type ShadowableWrap,
  attrValueToString,
} from '../../utils.ts'
import { buildChildRefBindings } from '../shared.ts'
import { buildLoopChainExpr } from '../../../loop-chain.ts'
import { applyObjectIterationWrap } from '../../utils.ts'
import { renderPreamble, irToHtmlTemplate } from '../../html-template.ts'
import { buildLoopChildConditionalsPlan } from './build-loop-child-arm.ts'
import type { LoopChildConditionalPlan } from './loop-child-arm.ts'

/**
 * Mirror of the helper in `build-loop-child-arm.ts` — kept local to avoid
 * a cross-file import for what is structurally a two-line switch.
 */
function wrapAttrValueExpression(value: AttrValue, wrap: (s: string) => string): AttrValue {
  switch (value.kind) {
    case 'literal':
    case 'boolean-attr':
    case 'boolean-shorthand':
    case 'jsx-children':
      return value
    case 'expression':
      return AttrValueOf.expression(wrap(value.expr), {
        ...(value.templateExpr !== undefined && { templateExpr: wrap(value.templateExpr) }),
        ...(value.presenceOrUndefined !== undefined && { presenceOrUndefined: value.presenceOrUndefined }),
      })
    case 'template': {
      const flat = attrValueToString(value)
      return AttrValueOf.expression(wrap(flat ?? 'undefined'))
    }
    case 'spread':
      // Keep the Phase-1 caller-bag markers: the props object merges this
      // spread in source order (#3713), and any other spread of an object
      // merges its own keys (#3861).
      return {
        ...AttrValueOf.spread(wrap(value.expr), value.templateExpr ? wrap(value.templateExpr) : undefined),
        ...(value.propsObject && { propsObject: true as const }),
        ...(value.callerBag !== undefined && { callerBag: value.callerBag }),
        ...(value.restOmittedKeys !== undefined && { restOmittedKeys: value.restOmittedKeys }),
      }
  }
}
import type { DepthLevel } from '../shared.ts'
import type { LoopRowEventBinding } from './loop.ts'
import {
  buildDepthLevels,
  destructureLoopParam,
  loopKeyFn,
  nestedLoopIndexAlias,
} from '../shared.ts'
import type {
  InnerLoopPlan,
  InnerLoopReactiveAttr,
  InnerLoopReactiveEmit,
  InnerLoopText,
  InnerLoopsPlan,
} from './inner-loop.ts'

export interface BuildInnerLoopsArgs {
  levels: readonly DepthLevel[]
  parentElVar: string
  outerLoopParam: string | undefined
  outerLoopParamBindings?: readonly LoopParamBinding[]
  /** Outer loop's index param name, when present (#2861). */
  outerLoopIndex?: string | null
  /**
   * The outer row portals an element out of itself (#3318), so a container
   * inside it is looked up through the row's registered roots (`qsaItem`).
   */
  rowHasPortal?: boolean
  /**
   * Every enclosing loop's accessor rewrite, composed (#3397). A recursion
   * for a deeper level passes it so a row two or more loops deep still
   * rewrites its grandparent's bindings; the top call builds it from
   * `outerLoopParam`.
   */
  wrapOuter?: ShadowableWrap
}

/**
 * Walk `levels` (DFS-ordered), grouping each level's child levels and
 * recursing with a narrowed `outerLoopParam`. Inner loops that are inside a
 * conditional branch are skipped (they're emitted by `stringifyBranchInnerLoops`).
 */
export function buildInnerLoopsPlan(args: BuildInnerLoopsArgs): InnerLoopsPlan {
  const { levels, parentElVar, outerLoopParam, outerLoopParamBindings, outerLoopIndex, rowHasPortal } = args
  const wrapOuter: ShadowableWrap = args.wrapOuter ?? (outerLoopParam
    ? (expr, shadowed) => wrapLoopParamAsAccessor(expr, outerLoopParam, outerLoopParamBindings, outerLoopIndex, shadowed)
    : expr => expr)

  const plan: InnerLoopPlan[] = []
  let i = 0
  while (i < levels.length) {
    const level = levels[i]
    const inner = level.loopInfo
    if (!inner) { i++; continue }
    if (inner.insideConditional) { i++; continue }

    // Collect child levels (immediately following with depth > current).
    const childLevels: DepthLevel[] = []
    let j = i + 1
    while (j < levels.length && levels[j].loopInfo && levels[j].loopInfo!.depth > inner.depth) {
      childLevels.push(levels[j])
      j++
    }

    const uidSuffix = `${inner.depth}_${i}`
    const containerExpr = inner.containerSlotId
      ? `${rowHasPortal ? 'qsaItem' : 'qsa'}(${parentElVar}, '[bf="${inner.containerSlotId}"]')`
      : parentElVar

    // #2865: every nested loop gets the full reactive `mapArray` emission,
    // regardless of whether its array references the outer loop's item —
    // see the module docstring for why the old `refsParent`-gated static
    // shortcut was unsound.
    const emit: InnerLoopReactiveEmit = buildReactiveEmit(inner, level, wrapOuter, uidSuffix, outerLoopParam, outerLoopParamBindings, outerLoopIndex)

    // The inner `.filter()` / `.toSorted()` chain (#3694), so the rows
    // reconciled are the rows the template rendered.
    // Wrapped like a top-level loop's array, or `Object.entries(o)` rows
    // reconcile against the object itself.
    const arrayExpr = applyObjectIterationWrap(inner, wrapOuter(buildLoopChainExpr({
      base: inner.array,
      filterPredicate: inner.filterPredicate,
      sortComparator: inner.sortComparator,
      chainOrder: inner.chainOrder,
    })))

    const childLevelsPlan = childLevels.length > 0
      ? buildInnerLoopsPlan({
          levels: childLevels,
          parentElVar: `__innerEl${uidSuffix}`,
          outerLoopParam: inner.param,
          outerLoopParamBindings: inner.paramBindings,
          outerLoopIndex: inner.index,
          // This row's accessor over every enclosing one, so a deeper row
          // still rewrites the outer rows' bindings (#3397).
          wrapOuter: (expr, shadowed) => wrapLoopParamAsAccessor(
            wrapOuter(expr, unionNames(rowBoundNames(inner), shadowed)),
            inner.param, inner.paramBindings, inner.index, shadowed,
          ),
        })
      : []

    plan.push({
      uidSuffix,
      markerId: inner.markerId,
      // The loop node shares its container element's slot (#1795 Phase 3).
      slotId: inner.containerSlotId ?? '?',
      containerExpr,
      arrayExpr,
      arraySrc: inner.array,
      param: inner.param,
      keyDepth: inner.depth,
      emit,
      childLevels: childLevelsPlan,
      outerLoopParam,
      outerLoopParamBindings,
      outerLoopIndex,
    })

    i = j
  }
  return plan
}

function buildReactiveEmit(
  inner: NestedLoop,
  level: DepthLevel,
  wrapOuter: ShadowableWrap,
  uidSuffix: string,
  outerLoopParam?: string,
  outerLoopParamBindings?: readonly LoopParamBinding[],
  outerLoopIndex?: string | null,
): InnerLoopReactiveEmit {
  const wrapInner = (expr: string) => wrapLoopParamAsAccessor(expr, inner.param, inner.paramBindings, inner.index)
  // Inside the inner row, a name it rebinds (item, index, destructure
  // binding, preamble local) is not the outer row's binding (#3394).
  const innerShadowed = rowBoundNames(inner)
  const wrapOuterRow: ShadowableWrap = (expr, shadowed) => wrapOuter(expr, unionNames(innerShadowed, shadowed))
  const wrapBoth: ShadowableWrap = (expr, shadowed) =>
    wrapLoopParamAsAccessor(wrapOuterRow(expr, shadowed), inner.param, inner.paramBindings, inner.index, shadowed)
  const { head: paramHead, unwrap: paramUnwrap } = destructureLoopParam(inner.param, inner.paramBindings)
  const wrappedKey = inner.key
    ? wrapLoopParamAsAccessor(inner.key, inner.param, inner.paramBindings, inner.index)
    : null

  // Wrap children IR recursively so nested component props (e.g.,
  // `<Select><SelectContent>{items.map(item => ...)}` deep) all see the
  // accessor form of the inner row AND every enclosing row (#3731: a handler
  // prop two loops deep reads the outermost row's item). Wrapping is
  // idempotent, so the immediate-parent rewrite `emitComponentAndEventSetup`
  // still applies leaves an already-wrapped read alone.
  const wrapRows = (expr: string) => wrapBoth(expr)
  const wrapIRNode = (node: IRNode): IRNode => {
    if (node.type === 'component') {
      return {
        ...node,
        props: node.props.map(p => ({ ...p, value: wrapAttrValueExpression(p.value, wrapRows) })),
        children: node.children?.map(wrapIRNode),
      }
    }
    if (node.type === 'expression' && node.expr) {
      return { ...node, expr: wrapRows(node.expr) }
    }
    if ('children' in node && Array.isArray((node as { children?: IRNode[] }).children)) {
      return {
        ...node,
        children: (node as { children: IRNode[] }).children.map(wrapIRNode),
      } as IRNode
    }
    return node
  }
  const components: IRLoopChildComponent[] = level.comps.map(comp => ({
    ...comp,
    props: comp.props.map(p => ({ ...p, value: wrapAttrValueExpression(p.value, wrapRows) })),
    children: comp.children?.map(wrapIRNode),
  }))
  // Resolved against every enclosing row, like the texts below (#3694): an
  // inner-wrap-only handler left a grandparent row's item two loops up
  // unwrapped (`o.id` on the accessor reads `undefined`).
  const events: LoopRowEventBinding[] = level.events.map(ev => ({
    childSlotId: ev.childSlotId,
    eventName: ev.eventName,
    handler: wrapBoth(ev.handler),
  }))

  const reactiveTexts: InnerLoopText[] = inner.bindings.reactiveTexts.map(text => ({
    slotId: text.slotId,
    wrappedExpression: wrapLoopParamAsAccessor(wrapOuterRow(text.expression), inner.param, inner.paramBindings, inner.index),
    insideConditional: !!text.insideConditional,
    ...(text.markup && { markup: true as const }),
  }))

  const reactiveAttrs: InnerLoopReactiveAttr[] = inner.bindings.reactiveAttrs.map(attr => {
    const wrapped = wrapLoopParamAsAccessor(wrapOuterRow(attr.expression), inner.param, inner.paramBindings, inner.index)
    return {
      slotId: attr.childSlotId,
      attrName: attr.attrName,
      wrappedExpression: wrapped,
      meta: pickAttrMeta(attr),
    }
  })

  // The inner `.map()` callback's block-body locals (e.g.
  // `const derivedClass = cell.flag ? 'on' : 'off'`) are baked into
  // `inner.template` at the outer-loop SSR level, but the `mapArray`
  // renderItem closure does not declare them — references inside the
  // cloned-template IIFE would throw `ReferenceError`. Re-emit the
  // preamble at the top of the renderItem with both inner and outer
  // loop param references rewritten to signal-accessor form (#1052).
  // The destructure unwrap (when `inner.param` is a binding pattern)
  // has to land before the preamble so the preamble's bare-binding
  // references resolve.
  //
  // The index alias (#2218) lands first — before both the unwrap and the
  // preamble — since either may reference the user's index name (e.g. a
  // `const rowTag = \`row-${i}\`` preamble line), and both run before the
  // cloned-template IIFE that may also reference it.
  const preludeStatements: string[] = []
  const indexAlias = nestedLoopIndexAlias(inner, `__innerIdx${uidSuffix}`, paramHead, level.comps, level.events)
  if (indexAlias) preludeStatements.push(indexAlias)
  if (paramUnwrap) preludeStatements.push(paramUnwrap)
  if (inner.preamble) {
    // Leaf JSX renders under both param contexts, mirroring the
    // wrapInner(wrapOuterRow(...)) applied to the js text.
    const leafLoopParams = outerLoopParam
      ? [
          { param: outerLoopParam, bindings: outerLoopParamBindings, index: outerLoopIndex, shadowed: innerShadowed },
          { param: inner.param, bindings: inner.paramBindings, index: inner.index },
        ]
      : [{ param: inner.param, bindings: inner.paramBindings, index: inner.index }]
    preludeStatements.push(renderPreamble(inner.preamble, {
      transformJs: (t) => wrapInner(wrapOuterRow(t)),
      renderLeaf: (ir) => irToHtmlTemplate(ir, undefined, 1, leafLoopParams, undefined),
    }))
  }

  const childRefs = buildChildRefBindings(inner.bindings.refs, inner.param, inner.paramBindings, inner.index)

  // Per-item conditionals inside THIS loop's own row (#2706) — same
  // insert()-parity treatment the top-level loop's row conditionals
  // already get (`buildLoopReactiveEffectsPlan`), now extended to a
  // NESTED loop's row too. `scopeVar` is the row's own element
  // (`__innerEl<uidSuffix>`, matching `stringifyInnerLoops`'s emission),
  // and `wrapBoth` matches every other per-item expression in this emit
  // (outer accessor, then inner accessor).
  const conditionals: LoopChildConditionalPlan[] = buildLoopChildConditionalsPlan({
    conditionals: inner.bindings.conditionals,
    scopeVar: `__innerEl${uidSuffix}`,
    wrap: wrapBoth,
    loopParam: inner.param,
    loopParamBindings: inner.paramBindings,
    loopIndex: inner.index,
  })

  return {
    mode: 'reactive',
    keyFn: loopKeyFn(inner),
    paramHead,
    preludeStatements,
    wrappedTemplate: inner.template!,
    bodyIsMultiRoot: inner.bodyIsMultiRoot ?? false,
    rowElementCount: inner.rowElementCount,
    wrappedKey,
    components,
    events,
    reactiveTexts,
    reactiveAttrs,
    conditionals,
    childRefs,
  }
}

export interface BuildForwardedInnerLoopsArgs {
  /** The row's inner loops, DFS-ordered (`TopLevelLoop.innerLoops`). */
  innerLoops: readonly NestedLoop[] | undefined
  /** The row's collected events (`TopLevelLoop.bindings.events`). */
  events: readonly LoopChildEvent[]
  /** The row element the inner loop containers are looked up in. */
  parentElVar: string
  /** The outer row's param, or `undefined` when the row binds it as a plain value (a static array). */
  outerLoopParam?: string
  outerLoopParamBindings?: readonly LoopParamBinding[]
  outerLoopIndex?: string | null
  /**
   * The row's nested child components (`TopLevelLoop.nestedComponents`), when
   * this row is the one that initialises the components inside its inner
   * loops (#3731). Omit it when another pass already does (a static array's
   * `ComponentRootedInnerLoopInitPlan`), so none is initialised twice.
   */
  components?: readonly IRLoopChildComponent[]
}

/**
 * The inner-loop plan for the inner loops of a component-root row's
 * forwarded children (`<Chip key={o.id}><ul>{o.tags.map(tag => <li><button
 * onClick={…}/></li>)}</ul></Chip>`, #3694). The child component renders its
 * `children` once, so nothing else reaches an element inside such an inner
 * loop: a handler there was dropped. Each row now runs the composite row's
 * inner-loop emission (`buildInnerLoopsPlan`) over its own element, which
 * claims the rendered inner rows and attaches the handlers with the inner
 * and the outer bindings resolved the same way as on a composite row.
 *
 * Only inner loops that carry an event or a child component, and the
 * enclosing loops they need, are planned; the others keep their output
 * unchanged. Child components inside an inner loop are initialised here only
 * when the caller passes `components` (#3731: the signal-array row owns
 * them); otherwise `comps` stays empty and the caller's own pass does it, so
 * none is initialised twice.
 */
export function buildForwardedInnerLoopsPlan(args: BuildForwardedInnerLoopsArgs): InnerLoopsPlan {
  const { innerLoops, events, parentElVar, outerLoopParam, outerLoopParamBindings, outerLoopIndex, components } = args
  if (!innerLoops || innerLoops.length === 0) return []
  const levels = buildDepthLevels([...innerLoops], [...(components ?? [])], [...events])
  const kept = levels.filter((_, i) => levelCarriesWiring(levels, i))
  if (kept.length === 0) return []
  return buildInnerLoopsPlan({ levels: kept, parentElVar, outerLoopParam, outerLoopParamBindings, outerLoopIndex })
}

/**
 * Whether `levels[i]` or a loop nested inside it (the deeper levels right
 * after it) carries an event or a child component to initialise, on its row
 * or (for an event) inside a conditional of its row.
 */
function levelCarriesWiring(levels: readonly DepthLevel[], i: number): boolean {
  const depth = levels[i].loopInfo?.depth ?? 0
  for (let j = i; j < levels.length; j++) {
    if (j > i && (levels[j].loopInfo?.depth ?? 0) <= depth) break
    if (levels[j].events.length > 0 || levels[j].comps.length > 0) return true
    if (conditionalsCarryEvent(levels[j].loopInfo?.bindings.conditionals ?? [])) return true
  }
  return false
}

function conditionalsCarryEvent(conditionals: readonly LoopChildConditional[]): boolean {
  return conditionals.some(c => [c.whenTrue, c.whenFalse].some(branch =>
    (branch.events?.length ?? 0) > 0
    || conditionalsCarryEvent(branch.conditionals ?? [])
    || (branch.innerLoops ?? []).some(l => l.bindings.events.length > 0 || conditionalsCarryEvent(l.bindings.conditionals)),
  ))
}
