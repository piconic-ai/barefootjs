/**
 * `EventDelegationPlan` and `ItemLookup` Plan types.
 *
 * Covers three legacy emitters with one shape — they only differ in the
 * container variable and the per-event item-lookup strategy.
 */

import type { LoopChildEvent, LoopOffset, TopLevelLoop } from '../../types.ts'
import type { ContainerOwnHandler } from './event-collision.ts'

/**
 * Plan for a loop's event-delegation block. Covers three legacy emitters:
 *   - `emitDynamicLoopEventDelegation` (top-level dynamic loop)
 *   - `emitBranchLoopEventDelegation`  (branch-scoped dynamic loop)
 *   - the inline delegation block at the end of `emitStaticArrayUpdates`
 *
 * The differences between the three contexts collapse onto two Plan fields:
 *   - `containerVar`: `_sN` (top), `__loop_cv` (branch), or `_sN` (static)
 *   - `itemLookup`: how to recover the loop item for an event target
 *
 * The delegation envelope itself (event grouping by name, deepest-first
 * sorting, capture vs bubble selection) is identical across contexts and
 * lives in the stringifier.
 */
export interface EventDelegationPlan {
  kind: 'event-delegation'
  containerVar: string
  /**
   * For a list passed as `children`: every element it sits in. Each gets its
   * own listeners, with `containerVar` naming that element.
   */
  hostsExpr?: string
  /** Set when the rows are not the container's children (`IRLoop.passedAsChildren`). */
  rowsExpr?: string
  /** With `rowsExpr`: every node between the list's markers. */
  rowNodesExpr?: string
  events: LoopChildEvent[]
  itemLookup: ItemLookup
  /**
   * Profile mode (#1690, SR3): the owning component name. When set, the
   * stringifier brackets each delegated handler call with `beginTurn`/`endTurn`
   * (id `<Component>#handler:<childSlotId>:<eventName>`). Undefined when
   * profiling is off, so the emitted dispatcher is unchanged (SR8).
   */
  profileComponentName?: string
  /**
   * The container's own directly-authored handler(s) to invoke after this
   * plan's delegated dispatch(es) run — and only if none of them called
   * `stopPropagation()`/`stopImmediatePropagation()` (#2930). Keyed by DOM
   * event name (the `eventsByName` grouping key the stringifier already
   * builds). Populated only on the ONE delegation plan chosen as "last" for
   * a given (container slot, DOM event) pair — see `LoopDelegationIndex`
   * (`plan/loop-delegation-index.ts`) — so every other plan sharing that
   * pair keeps emitting its listener byte-identical to before. `undefined`
   * (the common case: no collision) keeps the emitted listener unchanged.
   */
  ownHandlers?: Map<string, ContainerOwnHandler>
  /**
   * A row of this loop portals an element out of the container (#3318).
   * The stringifier then also relays each listener to the adopted elements
   * (`relayRowPortalEvents`) and accepts slot matches inside them
   * (`isRowPortalOf`). `undefined` keeps the emitted listener unchanged.
   */
  relayRowPortals?: boolean
  /**
   * The loop's marker id, set only when its rows are several sibling roots.
   * A row is then found from any of them by the range markers, since only its
   * first root carries the row key and its position is not an element index.
   * `undefined` keeps the single-root lookups unchanged.
   */
  multiRootMarkerId?: string
}

/**
 * How to look up the loop item from an event target. Each variant is the
 * deterministic result of (loop kind, has-key, has-bindings, has-nested-loops)
 * — flattening the matrix into discriminated cases.
 */
export type ItemLookup =
  | KeyedItemLookup
  | DynamicIndexItemLookup
  | StaticIndexItemLookup

export interface KeyedItemLookup {
  kind: 'keyed'
  /** Source array expression. */
  arrayExpr: string
  /** Loop param identifier (or destructure pattern text — used as receiver name only). */
  param: string
  /**
   * Loop index param name (e.g. `i` from `.map((item, i) => ...)`), or `null`.
   * When a delegated handler closes over it, the stringifier re-derives the
   * index at dispatch time and binds it so the reference resolves (#2189).
   */
  indexParam: string | null
  /** Destructured-binding metadata. Determines TDZ-safe `__bfLoopItem` shape (#951). */
  paramBindings: TopLevelLoop['paramBindings']
  /**
   * Key expression as authored, to be evaluated under `param` (and
   * `indexParam`) to match a row against its `data-key`.
   */
  key: string
  /** Optional preamble line — emitted before the handler call, inside the item guard. */
  mapPreamble: string | null
  /**
   * `const`/`let`/function names `mapPreamble` declares (from
   * `MapCallbackPreamble.declaredNames`). The stringifier only splices
   * `mapPreamble` for an event whose handler text actually references one of
   * these — a preamble that only feeds unused local state (e.g. a `cells`
   * array builder never read by the click handler) is dead weight the
   * delegated handler shouldn't pay for, and emitting it unconditionally is
   * what let BUG-3's stale-context leaf render go unnoticed. Empty when
   * `mapPreamble` is `null`.
   */
  mapPreambleDeclaredNames: readonly string[]
  /** True when `paramBindings` is non-empty — drives TDZ-safe lookup shape. */
  hasBindings: boolean
  /**
   * The key reads `indexParam`: the single-level lookup then matches by
   * position (`findIndex`).
   */
  keyReadsIndex?: boolean
}

export interface DynamicIndexItemLookup {
  kind: 'dynamic-index'
  arrayExpr: string
  param: string
  mapPreamble: string | null
  /** See `KeyedItemLookup.mapPreambleDeclaredNames`. */
  mapPreambleDeclaredNames: readonly string[]
  hasBindings: boolean
  /** Loop index param name — see `KeyedItemLookup.indexParam` (#2189). */
  indexParam: string | null
}

export interface StaticIndexItemLookup {
  kind: 'static-index'
  arrayExpr: string
  param: string
  mapPreamble: string | null
  /** See `KeyedItemLookup.mapPreambleDeclaredNames`. */
  mapPreambleDeclaredNames: readonly string[]
  /** Loop index param name — see `KeyedItemLookup.indexParam` (#2189). */
  indexParam: string | null
  /**
   * Offset of the loop's items past its preceding container siblings. Its
   * terms are subtracted from the DOM child index to recover the array index,
   * so later `static + .map()` groups resolve the correct item (#1693).
   * `null` when nothing precedes the loop.
   */
  offset: LoopOffset | null
}
