/**
 * The unified Plan type for every loop emission shape (#1253).
 *
 * `LoopPlan` is a single discriminated union keyed by `kind`. The four
 * legacy interfaces (`PlainLoopPlan`, `ComponentLoopPlan`,
 * `CompositeLoopPlan`, `StaticLoopPlan`) have been collapsed into the
 * `'plain'` / `'component'` / `'composite'` / `'static'` variants below.
 *
 * Per-item reactive concepts (attrs, texts, conditionals, multi-root
 * cloning, `qsa` vs `qsaItem` slot lookup) live in shared fields on the
 * dynamic-loop base. Variant-specific fields stay under the discriminator
 * so dispatch in stringifiers narrows correctly.
 *
 * Classification semantics are documented in spec/compiler.md
 * "Loop emission shapes" and validated by the decision-tree fixtures in
 * `__tests__/loop-plan-classification.test.ts`.
 */

import type {
  LoopChildEvent,
  LoopChildReactiveAttr,
  LoopChildReactiveText,
  TopLevelLoop,
} from '../../types.ts'
import type { IRLoopChildComponent, JsSourceText } from '../../../types.ts'
import type { SafeHtml } from '../../safe-html.ts'
import type { SkeletonSlotPaths } from '../../html-template.ts'
import type { ReactiveEffectsPlan } from './reactive-effects.ts'
import type { InnerLoopsPlan } from './inner-loop.ts'
import type { LazyRowPlanData } from './build-lazy-row.ts'

/** Fields shared by every `LoopPlan` variant. */
interface LoopPlanCommon {
  /** Container element variable (e.g. `_s1` for top-level, `__loop_<cv>` for branch). */
  containerVar: string
  /** Array expression to drive iteration. Pre-chained (filter/sort) for top-level dynamic loops. */
  arrayExpr: string
  /** Index parameter identifier, e.g. `__idx` or user-supplied. */
  indexParam: string
  /**
   * Imperative ref callbacks on elements inside the loop body (#1244).
   * Required on every variant so refs cannot be silently dropped when a
   * new loop shape lands. Each `wrappedCallback` is already wrapped with
   * the loop-param accessor; the stringifier looks up the target via
   * `qsa(__el, '[bf="<slot>"]')` (or `qsaItem` for multi-root bodies)
   * and invokes the callback on every renderItem / forEach invocation
   * — initial mount, SSR hydration, and same-key remount after unmount.
   */
  childRefs: readonly LoopChildRefBinding[]
  /**
   * How this variant constructs each row's DOM (Stage 3 root cure,
   * spec/callback-fidelity.md). `'string-template'` = rows are built from
   * interpolated innerHTML template literals, so a `.map()` preamble carrying
   * lowered JSX leaves can be spliced via `renderPreamble()`. `'dom-ops'` =
   * rows are built imperatively (createElement/reconcile paths) and CANNOT
   * host a string-lowered preamble — the plan dispatcher refuses a JSX-bearing
   * preamble on such a variant instead of letting it drop silently. Required
   * on every variant (like `childRefs`) so a new loop shape must declare its
   * capability — the compile error is the point.
   */
  rowConstruction: 'string-template' | 'dom-ops'
}

/** Fields shared by every dynamic (`mapArray`-driven) loop variant. */
interface DynamicLoopCommon extends LoopPlanCommon {
  /** Loop marker id — passed to mapArray so sibling loops disambiguate (#1087). */
  markerId: string
  /** The marker argument of the runtime calls, as source (`loopMarkerArg`). */
  markerArg: string
  /**
   * Profile mode (#1690, SR4): the loop's binding id
   * (`<Component>#binding:<slotId>`), passed to `mapArray` as the `bfId` so its
   * internal reconcile effect — typically the costliest subscriber in a list —
   * is attributed to source. Undefined when profiling is off.
   */
  profileLoopId?: string
  /** Key function source — `null` when the loop has no explicit key. */
  keyFn: string
  /** renderItem param identifier (after destructure unwrap rename). */
  paramHead: string
  /** Statement to unwrap a destructured param at body entry. Empty when not needed. */
  paramUnwrap: string
  /** Pre-render preamble line (already wrapped with loop param accessor). Empty when none. */
  mapPreambleWrapped: string
}

/**
 * A resolved preamble-patched region (#2389), ready to emit: `valueExpr` is
 * already wrapped with the loop-param accessor and already went through the
 * child-splice door (`safe-html.ts`) — the exact value `irToHtmlTemplate`
 * computes for the same node in the row template, so a same-key update's
 * re-patch stays byte-identical to what a fresh mount would render. Typed
 * `SafeHtml` because the region writer is an `innerHTML` write: only a
 * value the door (or a named producer) vouched for may reach it.
 */
export interface PreambleRegionPlan {
  slotId: string
  valueExpr: SafeHtml
}

/** Per-item ref callback resolved against a child slot for emission (#1244). */
export interface LoopChildRefBinding {
  /** bf slot ID of the target element (root or descendant of the body). */
  childSlotId: string
  /**
   * Callback expression as emitted into the renderItem / forEach body.
   *
   * For dynamic loops (`mapArray`-driven) the callback is wrapped via
   * `wrapLoopParamAsAccessor` so bare loop-param references resolve
   * through the per-item signal accessor. For static loops (forEach over
   * a raw array) the callback is passed through unwrapped — the forEach
   * binds the param as the raw value, so wrapping would rewrite `item.x`
   * to `item().x` and throw at runtime. Mirrors how `reactiveTexts` /
   * `reactiveAttrs` are already handled on the static path.
   */
  callback: string
  /** The callback portals the element out of the row (#3318); see `LoopChildRef.ssrPortalOwner`. */
  ssrPortalOwner?: boolean
}

/**
 * A loop-row child event resolved for a direct per-row listener (#3607):
 * `handler` is already in the form the row binds its item in (wrapped with
 * the loop-param accessor for a `mapArray` row, plain for a static
 * `forEach` row), so the stringifier only spells the `qsa` lookup +
 * `addEventListener` line.
 */
export interface LoopRowEventBinding {
  /** bf slot ID of the element bearing the handler. */
  childSlotId: string
  /** JSX event name (`click`, `input`, …); normalised to the DOM name at emit. */
  eventName: string
  /** Handler expression, as the row's binding of the item reads it. */
  handler: JsSourceText
  /** See `LoopChildEvent.receiverSlotIds` (#3695). */
  receiverSlotIds?: readonly string[]
}

/**
 * Plain element body, no child components, no inner loops. Covers the
 * single-line and multi-line renderItem shapes — the stringifier picks
 * the layout based on `reactiveEffects` and `bodyIsMultiRoot`.
 */
interface PlainLoopVariant extends DynamicLoopCommon {
  kind: 'plain'
  /** HTML template string for one item. */
  template: string
  /**
   * Shared once-per-loop skeleton template (perf) — see
   * `buildLoopSkeletonTemplate` (html-template.ts). When present, the
   * stringifier declares it once (before the `mapArray` call) and clones
   * from it instead of re-parsing `template`'s interpolated innerHTML per
   * row. `undefined` means the loop body wasn't proven safe to hoist; the
   * stringifier falls back to the legacy per-row `emitTemplateCloneInline`.
   */
  skeletonTemplate?: string
  /**
   * Compile-time child-index paths for `skeletonTemplate`'s dynamic slots
   * (perf, #2143). When present, the stringifier resolves attr/text/ref
   * slots via direct `.firstChild`/`.nextSibling` property chains on a
   * fresh clone instead of `qsa`/`$t`, falling back to the runtime lookup
   * only for hydration (`__existing`) or any slot missing from the map.
   */
  skeletonPaths?: SkeletonSlotPaths
  /** Resolved reactive-effects plan — null forces the single-line renderItem shape. */
  reactiveEffects: ReactiveEffectsPlan | null
  /**
   * True when the loop body is a multi-root JSX Fragment. Forces the
   * multi-line renderItem layout, multi-root template clone, per-item
   * `<!--bf-loop-i-->` marker emission, and `qsaItem` slot lookups (#1212).
   */
  bodyIsMultiRoot: boolean
  /** See `TopLevelLoop.rowElementCount`. */
  rowElementCount?: number
  /**
   * True when the loop body is a whole-item conditional (#1665). Switches
   * emission to `mapArrayAnchored`: the renderItem returns a fragment headed
   * by a `<!--bf-loop-i:KEY-->` anchor and seeded with the conditional's
   * markers, and `insert(anchor, …)` (not `insert(__el, …)`) owns the
   * possibly-empty content.
   */
  anchored: boolean
  /**
   * Key expression wrapped as a loop-param accessor (`t().id`), used to bake
   * the per-item `bf-loop-i:KEY` anchor value inside the anchored renderItem.
   * Empty when the loop has no key (only meaningful when `anchored`).
   */
  anchorKeyExpr: string
  /**
   * flatMap descriptor mode (`LoopCore.flatMapClient`): `arrayExpr` already
   * includes the `.flatMap(params => descriptorBody)` projection — the
   * runtime reconciles the FLATTENED `({ k, h })` leaves — and `keyFn` keys
   * on `d.k` (index fallback). The stringifier emits the build-or-patch
   * renderItem (`patchLeaf`) instead of the template-clone shape; `template`
   * is empty and `mapPreambleWrapped` unused in this mode.
   */
  flatMapLeafItem?: boolean
  /**
   * Preamble-patched regions (#2389) — non-empty forces the multi-line
   * renderItem layout (mirrors `childRefs`) so the region-patch effects have
   * `__el` to query against.
   */
  preambleRegions: readonly PreambleRegionPlan[]
  /**
   * Lazy row graph plan (`spec/slot-unification.md` §9, L3). Non-null when
   * `lazyRowEligibility` accepted this loop: the stringifier emits
   * `mapArrayLazy(...)` with this row plan instead of `mapArray(...)` +
   * renderItem, and the row carries NO per-row reactive resources.
   * Undefined for every ineligible loop — those keep today's emission
   * byte-for-byte (sound-or-loud, `plan/lazy-row-eligibility.ts`).
   */
  lazyRow?: LazyRowPlanData
}

/**
 * Loop body is a single child component (with or without nested child
 * components inside it).
 *
 * `nestedComps.length === 0 && reactiveEffects === null` → simple two-line
 *                               renderItem.
 * otherwise                   → SSR/CSR split that initialises the outer
 *                               component, each nested child, and any
 *                               reactive effect on the outer component's
 *                               own forwarded children / conditionals.
 *
 * `reactiveEffects` is non-null when the row has a reactive attr/text on an
 * element forwarded as the ROOT component's own `children` (#3143) or a
 * reactive conditional in the body; same plan shape as plain/composite
 * `reactiveEffects`.
 */
interface ComponentLoopVariant extends DynamicLoopCommon {
  kind: 'component'
  /** The outer (loop body) component's name. */
  componentName: string
  /** Pre-built props object expression for the outer component. */
  componentPropsExpr: string
  /** Wrapped key argument passed to `createComponent(name, props, KEY)`. */
  keyExpr: string
  /** Nested child component initialisers; empty for the simple case. */
  nestedComps: NestedComponentInit[]
  /**
   * Event handlers on elements forwarded as the ROOT component's own
   * `children` (`<Chip><button onClick={...}/></Chip>`, #3607), outside any
   * inner loop. Attached directly to each row (hydrated and client-built)
   * the same way the composite row attaches `outerEvents`. Non-empty forces
   * the SSR/CSR split shape (the simple shape has no row handle).
   */
  rowEvents: readonly LoopRowEventBinding[]
  /**
   * Inner loops of the ROOT component's forwarded `children` that carry an
   * event handler (#3694), planned once per row element: `hydrated` over
   * `__existing`, `created` over `__csrEl`. Each row runs them after its own
   * `rowEvents`, so the handlers reach the inner rows. Empty when no inner
   * loop carries an event; non-empty forces the SSR/CSR split shape.
   */
  innerLoops: { hydrated: InnerLoopsPlan; created: InnerLoopsPlan }
  /**
   * Reactive-effects plan for the loop ROOT component's own reactive attrs /
   * texts / conditionals — i.e. bindings on elements forwarded as the root
   * component's `children` (`<Chip><a href={...}>...</a></Chip>`, #3143),
   * plus any reactive conditional in the row. Named to match
   * `PlainLoopVariant.reactiveEffects` (not just `childConditionalEffects` —
   * it used to carry only conditionals, before #3143 widened it).
   */
  reactiveEffects: ReactiveEffectsPlan | null
  /**
   * Profile-mode loop id (#1690, #1795 Phase 3) for the component loop's
   * `mapArray`. Undefined off → byte-identical (SR8).
   */
  profileLoopId?: string
  /** Owning component name in profile mode, threaded to `stringifyInnerLoops`. */
  profileComponentName?: string
}

/**
 * Composite — body is a plain element that contains nested child components
 * (`outerComps`) and/or inner loops (`innerLoops`). Used for both top-level
 * emission and branch-scoped emission. The two contexts differ only in
 * container variable name, array expression chaining, indentation, and
 * whether `branchClearChildren` is set.
 */
interface CompositeLoopVariant extends DynamicLoopCommon {
  kind: 'composite'
  /** Inner template HTML for the loop body (single item). */
  template: string
  /** Outer-level child components (depth 0), with `insideConditional` ones already filtered out. */
  outerComps: readonly IRLoopChildComponent[]
  /** Outer-level child events (no nested-loop scope). */
  outerEvents: readonly LoopChildEvent[]
  /** Per-inner-loop plans (one per top-level depth, recursive via childLevels). */
  innerLoops: InnerLoopsPlan
  /** Loop param identifier — needed for legacy passthroughs. */
  loopParam: string
  /** Destructured-binding metadata for the loop param. */
  loopParamBindings: TopLevelLoop['paramBindings']
  /** This loop's index param name, when it declares one (#2859). */
  loopIndex: TopLevelLoop['index']
  /** Reactive effects rendered after the SSR/CSR split. */
  reactiveEffects: ReactiveEffectsPlan | null
  /**
   * When true, the stringifier prepends a `getLoopChildren(...).forEach(__el
   * => __el.remove())` line — branch composite loops need this so mapArray
   * starts from a clean container after a branch swap. Top-level loops do not.
   */
  branchClearChildren: boolean
  /** Indent of the `mapArray(` line itself. */
  topIndent: string
  /** Indent of the lines inside the renderItem body. */
  bodyIndent: string
  /**
   * True when the loop body is a multi-root JSX Fragment — drives the
   * multi-root template clone, per-item marker emission, and
   * `qsa(__el, ...)` → `qsaItem(__el, ...)` for reactive lookups (#1212).
   */
  bodyIsMultiRoot: boolean
  /** See `TopLevelLoop.rowElementCount`. */
  rowElementCount?: number
  /**
   * Profile-mode loop id (#1690, #1795 Phase 3): `<Component>#binding:<slotId>`
   * for the composite `mapArray`. Undefined off → byte-identical (SR8).
   */
  profileLoopId?: string
  /**
   * Owning component name in profile mode — threaded to `stringifyInnerLoops`
   * so per-item inner-loop / text / attribute effects carry binding ids.
   */
  profileComponentName?: string
}

/**
 * Top-level static array. A single `forEach` pass handles both reactive
 * attrs and reactive texts — mirrors the legacy `emitStaticArrayUpdates`
 * shape after the O-4 merge.
 */
interface StaticLoopVariant extends LoopPlanCommon {
  kind: 'static'
  /** The row elements, indexed by `childIndexExpr` (`loopRowsExpr`). */
  rowsExpr: string
  /** For a list passed as `children`: the comment a materialized row goes before. */
  endMarker?: string
  /** Loop param name (the forEach callback's first arg). */
  param: string
  /** Children-index offset expression — index when no offset, `${idx} + N` otherwise. */
  childIndexExpr: string
  /** See `TopLevelLoop.rowElementCount`. */
  rowElementCount?: number
  /** Reactive attrs grouped by child slot id (preserves emission order). */
  attrsBySlot: ReadonlyArray<readonly [string, readonly LoopChildReactiveAttr[]]>
  /** Reactive texts in declaration order. */
  texts: readonly LoopChildReactiveText[]
  /**
   * CSR self-heal payload (#1247). Set when the loop's array expression
   * references an init-scope local that the CSR template substitutes with
   * `[]` — without these, the container is empty on a CSR-only mount.
   * Null for the SSR-then-hydrate-only common case.
   */
  csrMaterialize: StaticLoopMaterializePlan | null
  /**
   * Owning component name in profile mode (#1690, #1795 Phase 3). When set,
   * each static-loop child attribute / text `createEffect` carries a
   * `<Component>#binding:<slotId>` id. Undefined off → byte-identical (SR8).
   */
  profileComponentName?: string
}

/**
 * The unified Plan for every loop emission shape. Stringifiers narrow on
 * `kind`; builders return this type from a single entry point.
 */
export type LoopPlan =
  | PlainLoopVariant
  | ComponentLoopVariant
  | CompositeLoopVariant
  | StaticLoopVariant

/**
 * Helpers for callers that need a specific variant. Prefer these over
 * hand-rolled `Extract<LoopPlan, ...>` so the kind keys stay in one place.
 */
export type PlainLoopPlan = Extract<LoopPlan, { kind: 'plain' }>
export type ComponentLoopPlan = Extract<LoopPlan, { kind: 'component' }>
export type CompositeLoopPlan = Extract<LoopPlan, { kind: 'composite' }>
export type StaticLoopPlan = Extract<LoopPlan, { kind: 'static' }>

/**
 * How a loop-row nested/forwarded child component's text-only `children`
 * should be kept in sync with the loop's per-row signal (#3064).
 *
 * `'markers'` (preferred): one patch per `expression`-type child, each
 * writing through its own SSR-emitted `<!--bf:^sN-->…<!--/-->` marker pair
 * via the marker-aware `$t` primitive — the row's own text markers and
 * static text siblings (e.g. the `"$"` in a `${amount}` cell) are left
 * untouched, matching how a parent-owned text patches everywhere else.
 *
 * `'textContent'` (legacy fallback): the whole joined value is written with
 * a single `.textContent =` assignment, discarding any marker/text
 * structure in the child root. Used only when the children mix in a
 * text-only CONDITIONAL (`isTextOnlyConditional`) — which patches through
 * its own `insert()`, not a stable per-slot marker this scheme can target —
 * or, defensively, if some `expression` child was never granted a slot id.
 *
 * Built by `buildChildrenTextEffect` and stringified by
 * `stringifyChildrenTextEffect` (both `../shared.ts`) — defined here, not
 * there, so `shared.ts` (which the whole `plan`/`stringify` tree feeds data
 * through, per this file's one-way dependency note) doesn't need a type
 * import pointing back at `plan/loop.ts`, mirroring how `shared.ts` already
 * imports `LoopChildRefBinding`/`PreambleRegionPlan` FROM here.
 */
export type NestedChildrenTextEffect =
  | { readonly kind: 'markers'; readonly slotPatches: ReadonlyArray<{ readonly slotId: string; readonly wrappedExpr: string }> }
  | { readonly kind: 'textContent'; readonly wrappedChildren: string }

/**
 * One nested child component to initialise inside a renderItem body.
 * `childrenTextEffect` is non-null when the component's children are
 * text-equivalent AND reference the outer loop param — in that case the
 * stringifier emits a reactive effect (marker-scoped where possible, #3064)
 * that keeps the child's forwarded text in sync alongside `initChild`.
 */
export interface NestedComponentInit {
  componentName: string
  /** CSS selector used by `qsa(...)` to find the SSR-rendered placeholder. */
  selector: string
  /** Pre-built props object expression for the nested component. */
  propsExpr: string
  /** When non-null, emit a reactive children-text effect alongside `initChild` — see `NestedChildrenTextEffect` (../shared.ts). */
  childrenTextEffect: NestedChildrenTextEffect | null
}

/**
 * Inputs the stringifier needs to clone one per-iteration element on the
 * CSR fallback path. Stored as a sub-plan so the SSR-then-hydrate static
 * loop emission doesn't pay the bytes for it.
 */
export interface StaticLoopMaterializePlan {
  /** Per-iteration HTML template with raw param references (no `__bfItem()` wrap). */
  itemTemplate: string
  /**
   * Pre-template statements that must run inside the forEach body (e.g. the
   * `const reacted = ...` preamble from a `.map(item => { ... return <jsx/> })`
   * block form). Empty when the loop callback was an expression-bodied arrow.
   */
  mapPreamble: string
  /**
   * True when the loop body is a multi-root JSX Fragment; the stringifier
   * uses `emitMultiRootTemplateCloneLines` so every per-iteration sibling
   * lands in the right place.
   */
  bodyIsMultiRoot: boolean
  /** See `TopLevelLoop.rowElementCount`. */
  rowElementCount?: number
}
