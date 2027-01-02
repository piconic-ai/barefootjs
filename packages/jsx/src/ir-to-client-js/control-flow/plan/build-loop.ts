/**
 * Build `LoopPlan` from a `TopLevelLoop` IR node (#1253).
 *
 * `buildLoopPlan` is the single entry point. It dispatches to a private
 * per-variant builder via the decision tree documented inline. Per-variant
 * builders are exported with `@internal` JSDoc — only the unified entry
 * should be consumed by emit code.
 *
 * Classification predicates (in evaluation order):
 *
 *   1. `isStaticArray` → `'static'`
 *   2. dynamic + (`nestedComponents` or `innerLoops`) under
 *      `useElementReconciliation` → `'composite'`
 *   3. dynamic + `childComponent` → `'component'`
 *   4. fallthrough → `'plain'`
 *
 * The branch composite plan (built by `buildBranchCompositePlan`) intentionally
 * lives in `build-composite-loop.ts` — it takes `BranchLoop`, not
 * `TopLevelLoop`, and is reused by the branch-loop wrapper plan.
 */

import type {
  TopLevelLoop,
  LoopChildReactiveAttr,
} from '../../types.ts'
import { buildChainedArrayExpr, buildLoopChildIndexExpr, setIntersects, varSlotId, loopContainerVar, loopRowsExpr, loopEndMarker, loopMarkerArg } from '../../utils.ts'
import {
  loopKeyFn,
  buildChildRefBindings,
  buildStaticChildRefBindings,
  hasReactiveLoopBindings,
} from '../shared.ts'
import { buildLoopReactiveEffectsPlan } from './build-reactive-effects.ts'
import { buildPlainRowCore } from './build-plain-row.ts'
import type { LazyRowScopeInfo } from './lazy-row-eligibility.ts'
import { buildComponentLoopPlan } from './build-component-loop.ts'
import { buildTopLevelCompositePlan } from './build-composite-loop.ts'
import { renderPreamble, irToHtmlTemplate } from '../../html-template.ts'
import type {
  LoopPlan,
  PlainLoopPlan,
  StaticLoopMaterializePlan,
  StaticLoopPlan,
} from './types.ts'

/** Inputs only the static-array variant consumes. */
export interface BuildLoopPlanOptions {
  /** Local names whose CSR-time substitution forces the static-array self-heal path (#1247). */
  unsafeLocalNames: Set<string>
  /** Owning component name when compiling in profile mode (#1690) — else undefined. */
  profileComponentName?: string
  /**
   * Component-scope name facts for the lazy row graph gate
   * (`spec/slot-unification.md` §9.4, `buildLazyRowScopeInfo`). Omitted →
   * no loop is lazy-eligible, i.e. today's emission everywhere. Optional so
   * hand-built plan fixtures keep type-checking.
   */
  lazyScope?: LazyRowScopeInfo
}

/** Which `LoopPlan` variant `buildLoopPlan` would build for a given loop. */
export type LoopVariantKind = 'plain' | 'static' | 'composite' | 'component'

/**
 * Classify which variant `buildLoopPlan` would build for `elem`, without
 * building it. Mirrors the decision tree below exactly — pulled out so a
 * caller that only needs the classification (e.g. the event-delegation
 * eligibility precompute, #2930) doesn't have to duplicate these predicates
 * or pay for building the full `LoopPlan`.
 */
export function classifyLoopKind(elem: TopLevelLoop): LoopVariantKind {
  // Whole-item conditional bodies (#1665) render 0-or-1 element per item, so
  // they need anchored `mapArrayAnchored` emission regardless of whether the
  // array is static or dynamic. Routing both through the plain (anchored)
  // path keeps `const arr` and `signal()` behaviour identical — a static
  // array's per-item conditional still toggles reactively instead of freezing
  // in the SSR-time `forEach` (which has no conditional handling at all).
  if (elem.bodyIsItemConditional) return 'plain'
  if (elem.isStaticArray) return 'static'
  const hasInnerStructure = (elem.nestedComponents?.length ?? 0) > 0
    || (elem.innerLoops?.length ?? 0) > 0
  if (elem.useElementReconciliation && hasInnerStructure) return 'composite'
  if (elem.childComponent) return 'component'
  return 'plain'
}

/**
 * The single public builder. Dispatches via `classifyLoopKind` and returns
 * the discriminated `LoopPlan`.
 */
export function buildLoopPlan(elem: TopLevelLoop, opts: BuildLoopPlanOptions): LoopPlan {
  const kind = classifyLoopKind(elem)
  if (kind === 'static') {
    return buildStaticLoopPlan(elem, opts.unsafeLocalNames, opts.profileComponentName)
  }
  if (kind === 'composite') {
    return buildTopLevelCompositePlan(elem, opts.profileComponentName)
  }
  if (kind === 'component') {
    return buildComponentLoopPlan(elem, opts.profileComponentName)
  }
  return buildPlainLoopPlan(elem, opts.profileComponentName, opts.lazyScope)
}

/** @internal — prefer `buildLoopPlan`. Exported for the branch-loop wrapper only. */
export function buildPlainLoopPlan(
  elem: TopLevelLoop,
  profileComponentName?: string,
  lazyScope?: LazyRowScopeInfo,
): PlainLoopPlan {
  const hasReactive = hasReactiveLoopBindings(elem.bindings)

  // flatMap descriptor mode: reconcile the FLATTENED leaves. The source
  // accessor runs the flatMap body (plain items — per-item signals don't
  // exist yet) producing `({ k, h })` descriptors; the keyFn reads the
  // leaf-declared key with an index fallback. Everything row-template-
  // related is bypassed — the stringifier emits the build-or-patch
  // renderItem instead. Pre-fix this fell into the generic plain shape
  // with the UN-flattened source, a null keyFn, and an EMPTY template
  // (leaf loss at hydration; cloneNode(null) crash on adds).
  if (elem.flatMapClient) {
    return {
      kind: 'plain',
      rowConstruction: 'string-template',
      containerVar: loopContainerVar(elem),
      markerId: elem.markerId,
      markerArg: loopMarkerArg(elem),
      profileLoopId: profileComponentName ? `${profileComponentName}#binding:${elem.slotId}` : undefined,
      arrayExpr: `(${buildChainedArrayExpr(elem)}).flatMap(${elem.flatMapClient.params} => ${elem.flatMapClient.body})`,
      keyFn: elem.flatMapClient.keyed ? '(__bfD, __bfI) => String(__bfD.k ?? __bfI)' : 'null',
      paramHead: '__bfD',
      paramUnwrap: '',
      indexParam: '__idx',
      mapPreambleWrapped: '',
      template: '',
      reactiveEffects: null,
      childRefs: [],
      bodyIsMultiRoot: false,
      anchored: false,
      anchorKeyExpr: '__idx',
      flatMapLeafItem: true,
      // flatMap loops carry no `MapCallbackPreamble` (jsx-to-ir.ts drops it
      // for flatMapCallback), so there is nothing to patch here.
      preambleRegions: [],
    }
  }

  const arrayExpr = buildChainedArrayExpr(elem)

  // Shared "wrap item → decide lazy → wrap index" core (#2859 follow-up) —
  // see `build-plain-row.ts`'s module docstring for why this single
  // implementation matters: a lazy-eligible loop's `LazyRowPlanData` embeds
  // `mapPreambleWrapped` and clones from `elem.template` verbatim, and
  // `mapArrayLazy`'s `createRow(entry, index)` hands the row a plain index
  // NUMBER, never an accessor — wrapping unconditionally would call a number
  // there. Lazy-row eligibility only refuses a REACTIVE binding that
  // references the index; a non-reactive use (e.g. a `data-key` built from
  // the index) is not gated the same way, so "lazy-eligible" does not imply
  // "no index in the template" either.
  const core = buildPlainRowCore({
    loop: elem,
    arrayExpr,
    callSite: 'plain',
    flatMapLeafItem: false,
    anchored: elem.bodyIsItemConditional ?? false,
    scope: lazyScope,
  })
  const { paramHead, paramUnwrap, indexParam, preambleRegions, lazyRow, wrapItem: wrap } = core

  return {
    kind: 'plain',
    rowConstruction: 'string-template',
    containerVar: loopContainerVar(elem),
    markerId: elem.markerId,
    markerArg: loopMarkerArg(elem),
    profileLoopId: profileComponentName ? `${profileComponentName}#binding:${elem.slotId}` : undefined,
    arrayExpr,
    keyFn: loopKeyFn(elem),
    paramHead,
    paramUnwrap,
    indexParam,
    lazyRow,
    // Stage 3 / D4 — js segments get the loop-param accessor wrap; jsx leaves
    // render as HTML-string templates under this loop's param context so a
    // leaf that reads the item (`r`) becomes `r()`.
    mapPreambleWrapped: core.mapPreambleWrapped,
    template: core.template,
    skeletonTemplate: elem.skeletonTemplate,
    skeletonPaths: elem.skeletonPaths,
    reactiveEffects: hasReactive ? buildLoopReactiveEffectsPlan(elem, profileComponentName) : null,
    // `elem.index` (#2859 follow-up): a ref callback closing over the loop
    // index (`ref={el => refs[i] = el}`) must see it wrapped the same way
    // every other reference in this row is — a row with any ref is always
    // lazy-ineligible (`lazy-row-eligibility.ts`'s `childRefCount` gate), so
    // there is no shared-string hazard here, unlike `mapPreambleWrapped`.
    childRefs: buildChildRefBindings(elem.bindings.refs, elem.param, elem.paramBindings, elem.index),
    preambleRegions,
    bodyIsMultiRoot: elem.bodyIsMultiRoot ?? false,
    rowElementCount: elem.rowElementCount,
    anchored: elem.bodyIsItemConditional ?? false,
    // Fall back to the iteration index when the loop has no key. A whole-item
    // conditional without a key is a BF023 error, but the emitted client JS
    // must still parse — an empty `anchorKeyExpr` would produce
    // `createComment(`bf-loop-i:${}`)` (a SyntaxError that breaks the whole
    // bundle). `indexParam` matches the renderItem head built above, and
    // (#2859) is bound to an INDEX ACCESSOR at runtime, not a plain number —
    // call it, same as every other reference to it in this row's body.
    anchorKeyExpr: elem.key ? wrap(elem.key) : `${indexParam}()`,
  }
}

/** @internal — prefer `buildLoopPlan`. */
export function buildStaticLoopPlan(elem: TopLevelLoop, unsafeLocalNames: Set<string>, profileComponentName?: string): StaticLoopPlan {
  // Group reactive attrs by their child slot id, preserving the legacy
  // declaration-order Map-iteration semantics.
  //
  // #3143: this used to skip the whole loop (`if (!elem.childComponent)`)
  // whenever the static array's row root is a child component
  // (`<Chip>...</Chip>`, e.g. `opts.map(opt => <Chip>...)` for a plain
  // array `opts`) — a migration-era artifact from when this builder was
  // mechanically split out of the legacy `emitStaticArrayUpdates` emitter
  // (#1253), not a deliberate exclusion: `texts` a few lines below has
  // never had the equivalent guard, and the stringifier
  // (`stringifyStaticLoop`) patches both through the exact same
  // `qsa(__iterEl, '[bf="<slot>"]')` lookup — a descendant CSS query that
  // reaches an attribute on an element forwarded as the child component's
  // OWN `children` (`^`-prefixed slot id) just as readily as one on
  // `__iterEl` itself. Dropping the guard lets the forwarded `<a>`'s
  // `href`/`data-current` (this fixture) get the same reactive-attribute
  // effect a plain-element static row's own attrs already get.
  const attrsBySlotMap = new Map<string, LoopChildReactiveAttr[]>()
  for (const attr of elem.bindings.reactiveAttrs) {
    let bucket = attrsBySlotMap.get(attr.childSlotId)
    if (!bucket) {
      bucket = []
      attrsBySlotMap.set(attr.childSlotId, bucket)
    }
    bucket.push(attr)
  }

  const indexParam = elem.index || '__idx'
  const childIndexExpr = buildLoopChildIndexExpr(indexParam, elem.offset, elem.rowElementCount)

  return {
    kind: 'static',
    rowConstruction: 'string-template',
    containerVar: loopContainerVar(elem),
    rowsExpr: loopRowsExpr(elem),
    ...(elem.passedAsChildren && { endMarker: loopEndMarker(elem.markerId) }),
    arrayExpr: elem.array,
    param: elem.param,
    indexParam,
    childIndexExpr,
    rowElementCount: elem.rowElementCount,
    profileComponentName,
    attrsBySlot: [...attrsBySlotMap].map(([slotId, attrs]) => [slotId, attrs] as const),
    texts: elem.bindings.reactiveTexts,
    // Static path: forEach binds `param` as the raw value. Passing through
    // the signal-accessor wrap would rewrite e.g. `it.id` → `it().id` and
    // throw at runtime. Mirrors how `texts` are already handled above.
    childRefs: buildStaticChildRefBindings(elem.bindings.refs),
    csrMaterialize: buildStaticLoopMaterialize(elem, unsafeLocalNames),
  }
}

/**
 * Decide whether the CSR template will substitute the loop's array with `[]`
 * (the unsafe-name fallback in `html-template.ts`) and, if so, package the
 * inputs the stringifier needs to clone per-iteration children into the
 * container at hydrate time (#1247, #1268).
 *
 * Skipped when:
 *   - there are no init-scope locals (the CSR template never substitutes),
 *   - the per-iteration template wasn't built (cannot reproduce content), or
 *   - the array is safe in template scope (the CSR template already emits
 *     items via `.map(...)`, no fallback needed).
 *
 * Body shape handling: the per-iteration template carries `${renderChild(...)}`
 * expressions for component bodies (plain element, single-child-component, and
 * composite-with-nested-components paths alike). The clone-and-insert branch
 * in `stringifyStaticLoop` evaluates them when constructing the template's
 * `innerHTML`, so the cloned children land with the SSR `bf-s` shape and
 * `static-array-child-inits` can wire them via `initChild` unchanged.
 *
 * Note: `useElementReconciliation` is forced to `false` for static arrays in
 * `decideLoopRendering`, so no explicit exclusion is needed for that flag —
 * the composite-with-nested-components case takes the plain-element template
 * path with renderChild expressions inlined.
 */
function buildStaticLoopMaterialize(
  elem: TopLevelLoop,
  unsafeLocalNames: Set<string>,
): StaticLoopMaterializePlan | null {
  if (unsafeLocalNames.size === 0) return null
  if (!elem.staticItemTemplate) return null
  if (!setIntersects(elem.arrayFreeIdentifiers, unsafeLocalNames)) return null
  return {
    itemTemplate: elem.staticItemTemplate,
    mapPreamble: elem.preamble
      ? renderPreamble(elem.preamble, {
          renderLeaf: (ir) => irToHtmlTemplate(ir, undefined, 1, [{ param: elem.param, bindings: elem.paramBindings, index: elem.index }], undefined),
        })
      : '',
    bodyIsMultiRoot: elem.bodyIsMultiRoot ?? false,
    rowElementCount: elem.rowElementCount,
  }
}
