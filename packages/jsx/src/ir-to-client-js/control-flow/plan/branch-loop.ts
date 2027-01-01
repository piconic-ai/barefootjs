/**
 * Plan types for branch-scoped loops — those declared inside a conditional
 * branch arm of a top-level `InsertPlan` and emitted by `emitArmBody` via
 * `body.loopsRaw`.
 *
 * The plan discriminates on `kind`:
 *
 *   - `composite`: body contains child components and/or inner loops →
 *     reuses the existing `CompositeLoopPlan` shape (built by
 *     `buildBranchCompositePlan`).
 *   - `plain`: body is a plain element with no nested components/loops.
 *     Emits a disposable-effect-wrapped `mapArray` over the branch scope.
 *
 * Replaces the legacy `emitBranchLoopBody` + `emitBranchLoopEventDelegation`
 * pair.
 */

import type { ComponentLoopPlan } from './types.ts'
import type { CompositeLoopPlan, LoopChildRefBinding, PreambleRegionPlan } from './loop.ts'
import type { EventDelegationPlan } from './event-delegation.ts'
import type { ReactiveEffectsPlan } from './reactive-effects.ts'
import type { LazyRowPlanData } from './build-lazy-row.ts'

export interface BranchPlainLoopPlan {
  /**
   * flatMap descriptor mode — see `PlainLoopVariant.flatMapLeafItem`
   * (plan/loop.ts): `arrayExpr` already flattens through the descriptor
   * body and the stringifier emits the build-or-patch renderItem.
   */
  flatMapLeafItem?: boolean
  kind: 'plain'
  /** See LoopPlanCommon.rowConstruction — required on every variant. */
  rowConstruction: 'string-template' | 'dom-ops'
  /**
   * Variable suffix for the container lookup — e.g. for slotId `s4` the
   * stringifier emits `__loop_s4` and queries via `$(__branchScope, 's4')`.
   */
  containerSlotId: string
  /** Container variable identifier — usually `__loop_<containerSlotId>`. */
  containerVar: string
  /** Loop marker id — passed to mapArray so sibling loops disambiguate (#1087). */
  markerId: string
  /** Loop array expression as written in source (no wrap). */
  arrayExpr: string
  /** keyFn source. */
  keyFn: string
  /** mapArray renderItem param head — `loop.param` or `__bfItem`. */
  paramHead: string
  /** Body-entry unwrap statement (empty when no destructured param). */
  paramUnwrap: string
  /** Index parameter identifier (e.g. `__idx`). */
  indexParam: string
  /**
   * Inner `.map()` callback's `mapPreamble` (block-body local
   * declarations), with loop-param references rewritten to
   * signal-accessor form. The renderItem's first arg is the per-item
   * signal accessor (`item: () => T`), so bare `item.x` would resolve to
   * `(function).x === undefined` — wrapping is required to keep the
   * preamble consistent with the template-literal references that already
   * use `${item().x}` (#1065). Empty when the source had no preamble.
   */
  mapPreambleWrapped: string
  /** HTML template string for one item. */
  template: string
  /**
   * Reactive-effects plan for the renderItem body. Null when no reactive
   * effects (single-line renderItem); non-null forces the multi-line shape.
   */
  reactiveEffects: ReactiveEffectsPlan | null
  /** Event-delegation plan for branch-scoped event listeners. */
  eventDelegation: EventDelegationPlan
  /**
   * Imperative ref callbacks on elements inside the loop body (#1244).
   * Non-empty forces the multi-line renderItem layout so each callback can
   * fire inside the `mapArray` per-item factory.
   */
  childRefs: readonly LoopChildRefBinding[]
  /**
   * True when the loop body is a multi-root JSX Fragment — forces the
   * multi-line renderItem with multi-root template clone (#1212).
   */
  bodyIsMultiRoot: boolean
  /** See `TopLevelLoop.rowElementCount`. */
  rowElementCount?: number
  /**
   * Profile-mode loop id (#1690, #1795 Phase 3): `<Component>#binding:<slotId>`
   * for the branch loop's `mapArray` (the loop node shares its container slot).
   * Undefined off → byte-identical (SR8).
   */
  profileLoopId?: string
  /**
   * Preamble-patched regions (#2389) — non-empty forces the multi-line
   * renderItem layout, mirroring the top-level plain plan.
   */
  preambleRegions: readonly PreambleRegionPlan[]
  /**
   * Lazy row graph plan (`spec/slot-unification.md` §9, L3) — see
   * `PlainLoopVariant.lazyRow`. Undefined ⇒ today's eager emission.
   */
  lazyRow?: LazyRowPlanData
}

export interface BranchCompositeLoopPlan {
  kind: 'composite'
  /** The composite plan reused from the existing pipeline. */
  composite: CompositeLoopPlan
  /** Variable suffix used for the container lookup line. */
  containerSlotId: string
  /** Container variable identifier — usually `__loop_<containerSlotId>`. */
  containerVar: string
}

/** Rows that are components: the top-level component-loop plan, run under the branch. */
export interface BranchComponentLoopPlan {
  kind: 'component'
  component: ComponentLoopPlan
  containerSlotId: string
  containerVar: string
}

export type BranchLoopPlan = BranchPlainLoopPlan | BranchCompositeLoopPlan | BranchComponentLoopPlan
