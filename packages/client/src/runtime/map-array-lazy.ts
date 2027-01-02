/**
 * BarefootJS - Lazy Row Graph List Rendering (slot unification §9, L2)
 *
 * `mapArrayLazy` renders a keyed reactive array WITHOUT any per-row reactive
 * resources: no `createRoot`, no per-item signal, no per-row effect, no
 * hydration-time query/claim/DOM-write per row. See
 * `spec/slot-unification.md` §9 for the design and the measurement spike
 * that motivated it (branch `claude/lazy-effect-spike`).
 *
 * A plain loop row has exactly two update paths, both already known without
 * per-row reactivity (§9.1):
 *
 *  1. **Item-driven changes** — the keyed reconciler detects them itself
 *     (`!sameLoopItem(oldItem, newItem)` per key) and calls the row plan's
 *     `applyItem` directly. The row's DOM refs are claimed lazily on that
 *     row's FIRST item-driven write (a scan inside that one row, cached on
 *     `entry.refs`); a row that never updates never pays.
 *  2. **Outer-signal reads** — applied by ONE loop-level `createEffect`
 *     (`applyOuter`) iterating all entries with per-entry dedup, created
 *     only when the loop has such bindings.
 *
 * ## Row-plan contract (PINNED — L3's compiler emission targets exactly this)
 *
 * The compiler emits a {@link LazyRowPlan} per eligible loop
 * (§9.4 eligibility: plain single-root keyed rows whose data source is
 * hydration-consistent; everything else keeps the eager `mapArray`
 * emission). Obligations, split by side:
 *
 * **Runtime (this module) guarantees:**
 * - Hydration first run adopts SSR rows with ZERO per-row DOM mutations:
 *   `entry.key` is READ from the SSR-rendered `data-key` attribute (never
 *   written on adopted rows; `getKey(items[i], i)` is the fallback when the
 *   attribute is absent), `entry.item = items[i]` positionally (sound by
 *   the §9.3(2) compile-time eligibility gate), `refs`/`last` start `null`.
 * - `plan.createRow` / `plan.applyItem` are invoked inside the reconciler
 *   effect but wrapped in `untrack()`, so outer-signal reads during row
 *   creation or item application never subscribe the reconciler — it re-runs
 *   only when `accessor()`'s dependencies change. (`applyItem` is untracked
 *   for the same reason `createRow` is: mixed item+outer bindings read outer
 *   signals non-reactively there; the `applyOuter` effect owns the reactive
 *   side.)
 * - The runtime assigns `createRow`'s returned element to `entry.primaryEl`
 *   and stamps `data-key` on CSR-created rows if `createRow` didn't (same
 *   semantics as `mapArray`'s create path).
 * - When `plan.applyOuter` exists, ONE loop-level effect is created (after
 *   the reconciler effect, so its first run happens after adoption) whose
 *   body calls `applyOuter(entryList, seed)` with `seed === true` exactly
 *   once, on the very first run. `entryList` is a closure variable holding
 *   the entries in current order, REBUILT (reassigned) by the reconciler
 *   after every reconcile — chosen over a live/mutable view so a run of the
 *   effect can never observe a half-reconciled list, and read
 *   non-reactively so the effect re-runs ONLY on the outer signals
 *   `applyOuter` itself reads, never because the list was reconciled.
 * - **Re-subscribe seam**: the previous bullet's "reconciles never re-run
 *   this effect" contract holds only when every outer read subscribes
 *   independently of the entries. That is true for a plain signal/memo
 *   getter and FALSE for a per-key subscription (e.g. a `createMemo`-backed
 *   selector), whose accessor subscribes the caller only to the specific
 *   keys it was called with — so a reconcile can leave the effect
 *   subscribed to keys that no longer matter and NOT subscribed to keys
 *   that now do. Every loop with an `applyOuter` therefore re-runs it
 *   after any reconcile that created a row or changed an item (removals
 *   strand nothing). Applied unconditionally rather than gated on a
 *   compiler judgement about which reads are per-key: see the seam's
 *   comment inside `mapArrayLazy` for why
 *   (a misclassification must be harmless, not silently wrong) and for the
 *   three stranding sequences it prevents, each reproduced before it existed.
 *
 * **Index-driven bindings (#2859 follow-up).** A row's position is tracked
 * on `entry.index`, updated on every reconcile whether or not any binding
 * reads it. A plan that sets `indexDriven: true` (emitted when
 * `LazyRowPlanData.readsIndex`) is telling the runtime that some binding of
 * `applyItem` reads `entry.index` — so the reconciler also calls
 * `applyItem` on a pure reorder (item unchanged, position changed), not only
 * on an item change. This mirrors the eager `mapArray` runtime's per-row
 * index SIGNAL (`ItemScope.setIndex`) with no per-row reactive resource: the
 * reconciler already knows a row's position changed the same way it already
 * knows its item changed, so re-delivering that fact through a signal would
 * be exactly the redundant machinery this design exists to avoid.
 *
 * **Plan (compiler-emitted) obligations:**
 * - `createRow` MUST write ALL bindings — item-driven AND outer-involving —
 *   with current values (it is CSR creation; it computes everything anyway)
 *   and MUST seed `entry.refs`/`entry.last` from known clone paths (no
 *   scan). Freshly-created rows are therefore consistent immediately; the
 *   `applyOuter` effect's per-entry dedup (seeded via `entry.last`) keeps
 *   them consistent on later outer-signal changes.
 * - `applyOuter`'s FIRST run (`seed === true`) must READ current DOM state
 *   (`getAttribute` / `nodeValue`) to initialize each entry's dedup value
 *   and write only where the computed value differs — read-compare-write
 *   seeding (§9.3(1)), sound even when outer state is client-only and
 *   diverges from SSR. No trust-first-run regression (§6).
 * - `applyItem` claims refs lazily (scan within `entry.primaryEl`) when
 *   `entry.refs` is null, and writes through per-binding dedup held on
 *   `entry.last` / `entry.refs`.
 *
 * ## Reconciliation
 *
 * The keyed diff, duplicate-key once-per-reconcile warning, clear-all fast
 * path, and LIS minimal-move reorder mirror `mapArray`'s exactly — minus
 * every per-row reactive resource. Removal is plain DOM detach: entries
 * hold no reactive resources (CSR rows created by `plan.createRow` hold
 * none either), so there is nothing to dispose.
 *
 * Single-root rows only (v1): the §9.4 eligibility gate guarantees the
 * compiler never targets this entry point for multi-root (Fragment) rows,
 * so there is no `startMarker`/`extras`/`bf-loop-i` bookkeeping here.
 *
 * Rows are NOT added to `hydratedScopes`: that mark exists for element
 * scopes the hydration walker must skip, and lazy-eligible rows are plain
 * markup (no nested component/host scopes — the eligibility gate excludes
 * them), so the mark would only spend per-row memory this design exists to
 * eliminate.
 *
 * Shared helpers: `findLoopMarkers`, `loopItems` and
 * `longestIncreasingSubsequenceIndices` are imported from `./map-array.ts` (now exported for internal reuse)
 * rather than duplicated or extracted into a third module — they are pure,
 * behavior-identical for both reconcilers, and importing keeps exactly one
 * copy without churning `map-array.ts`'s structure. The loop-shaped logic
 * around them (partition, diff, clear fast path) is intentionally
 * re-written here rather than shared: it differs in what it carries per row
 * (plain entries vs reactive scopes) and forcing one parameterized body
 * would obscure both.
 *
 * `bfId` is forwarded to the reconciler effect only (same attribution point
 * as `mapArray`); profile mode never emits lazy loops (§9.4), so the outer
 * effect carries no id.
 */

import { createEffect, createSignal, untrack } from '@barefootjs/client/reactive'
import { BF_KEY } from '@barefootjs/shared'
import { findLoopMarkers } from './loop-markers.ts'
import { longestIncreasingSubsequenceIndices, loopItems } from './map-array.ts'
import { sameLoopItem } from './loop-item.ts'
import { backfillRowPortalKeys } from './row-portal.ts'

/**
 * One row of a lazy loop: plain data, no reactive resources.
 * Built at adoption (hydration) or by the reconciler via `plan.createRow`.
 */
export interface LazyRowEntry<T> {
  key: string
  primaryEl: HTMLElement
  item: T
  /**
   * The row's current position in the reconciled list (#2859 follow-up).
   * Kept current on EVERY reconcile, whether or not the plan reads it —
   * cheap bookkeeping, and it is what makes a bare reorder (no item change)
   * detectable for `plan.indexDriven` loops.
   */
  index: number
  /** plan-owned: claimed DOM refs, null until the row's first item-driven write */
  refs: unknown | null
  /** plan-owned: per-binding last-value dedup state */
  last: unknown | null
}

/**
 * The compiler-emitted row plan for a lazy-eligible loop.
 * See the module docstring for the pinned contract and each side's
 * obligations.
 */
export interface LazyRowPlan<T> {
  /** CSR create: clone/build a fully-written row element for item; record refs
   *  and dedup state directly on the entry (no scan). Returns the element. */
  createRow(entry: LazyRowEntry<T>, index: number): HTMLElement
  /** Item-driven (and mixed) bindings: called by the reconciler AFTER
   *  entry.item has been updated to the new item; prevItem is the old value.
   *  Claims refs lazily (scan within entry.primaryEl) when entry.refs is null.
   *  Writes through per-binding dedup held on entry.last / entry.refs. */
  applyItem(entry: LazyRowEntry<T>, prevItem: T): void
  /** Outer-involving bindings (present only when the loop has bindings that
   *  read signals from outside the row). Runtime wraps this in ONE
   *  createEffect for the whole loop. Reads its outer signals inside the
   *  callback (so the effect subscribes), then applies those bindings to
   *  every entry with per-entry dedup. `seed` is true on the effect's FIRST
   *  run only: the binding must READ current DOM state (getAttribute /
   *  nodeValue) to initialize its dedup value and write only where the
   *  computed value differs (read-compare-write, spec §9.3(1)). */
  applyOuter?(entries: ReadonlyArray<LazyRowEntry<T>>, seed: boolean): void
  /**
   * True when some binding, condition, or preamble-substituted dependency of
   * this row reads the loop's INDEX (#2859 follow-up,
   * `LazyRowPlanData.readsIndex`). Such a binding is always `readsItem`
   * (compiler-side), so the runtime must also call `applyItem` when a row's
   * POSITION changes with no item change — a plain reorder — not only when
   * `!sameLoopItem(oldItem, newItem)`. Absent/false for every other loop, which
   * keeps a bare reorder exactly as cheap as before this widening.
   */
  indexDriven?: boolean
}

/**
 * Lazy-row-graph keyed list rendering (spec/slot-unification.md §9).
 *
 * @param accessor - Function returning the reactive array (signal/memo read)
 * @param container - DOM container element
 * @param getKey - Key extractor (null = use index). Receives plain item value.
 * @param plan - Compiler-emitted row plan (see {@link LazyRowPlan})
 * @param markerId - Scoped loop marker id (`<!--bf-loop:<id>-->`), see #1087
 * @param bfId - Profiler attribution id for the reconciler effect
 * @param keyAttrName - The row-key attribute NAME this loop resolved at
 *                     compile time (`IRElement.keyAttr`/`keyAttrName(loop.depth)`,
 *                     jsx-to-ir.ts). Defaults to `BF_KEY` (plain `'data-key'`),
 *                     correct at the outermost loop; only a nested loop's
 *                     compiled call passes a depth-suffixed name (#2753).
 */
export function mapArrayLazy<T>(
  accessor: () => T[],
  container: HTMLElement | null,
  getKey: ((item: T, index: number) => string) | null,
  plan: LazyRowPlan<T>,
  markerId?: string,
  bfId?: string,
  keyAttrName: string = BF_KEY,
): void {
  if (!container) return

  const entries = new Map<string, LazyRowEntry<T>>()
  /**
   * Entries in current item order — the closure variable the reconciler
   * reassigns after every reconcile and the `applyOuter` effect reads
   * non-reactively (so reconciles never re-run that effect).
   */
  let entryList: LazyRowEntry<T>[] = []
  let hydrated = false

  /**
   * Re-subscribe seam. `applyOuter` subscribes to whatever its body reads,
   * and for a NON-primable outer read that set depends on the entries it
   * iterated — so a reconcile can strand it. Three sequences, all
   * reproduced against a per-key subscription accessor before this existed:
   *
   *  1. the entry list is EMPTY on the effect's first run, so the per-entry
   *     reads never execute, nothing is subscribed, and the loop is dead
   *     forever;
   *  2. a row is CREATED (under `untrack`, so its key is never registered)
   *     and then becomes the selected one — only that key flips, nobody
   *     listens, and the row stays stale. Note the list is never empty here,
   *     which is why an empty -> non-empty trigger is not enough;
   *  3. an ITEM changes the value a binding keys on (loop key derived from a
   *     different field), stranding the old key the same way.
   *
   * So the trigger is "the reconcile created a row or changed an item", not
   * "the list became non-empty". Removals strand nothing — the surviving
   * entries keep their subscriptions — so they do not bump.
   *
   * Unconditional for every loop that has an `applyOuter`, deliberately.
   * Gating it on "the compiler believes this loop's outer reads are not
   * primable" would make a MISCLASSIFICATION silently wrong — a read the
   * compiler thought was a plain signal but that subscribes per key would
   * strand exactly as above, with no test able to see it. Unconditional
   * makes the same mistake harmless. The price is one extra dedup-guarded
   * `applyOuter` pass per row-creating or item-changing reconcile, measured
   * as below this repo's benchmark floor: forcing it on for a loop that does
   * not need it moved post-hydration heap 1815.5KB -> 1809.1KB and hydration
   * 44.15ms -> 24.55ms, i.e. it measured FASTER, which is noise, not signal.
   */
  const needsResubscribe = plan.applyOuter !== undefined
  const [generation, bumpGeneration] = needsResubscribe ? createSignal(0) : [null, null]
  let stranded = false
  const markStranded = (): void => {
    if (needsResubscribe) stranded = true
  }
  const flushStranded = (): void => {
    if (stranded && bumpGeneration) {
      stranded = false
      bumpGeneration((n) => n + 1)
    }
  }

  // Loop boundary markers are structural — never removed or re-inserted by
  // this module — so cache them across effect runs, same as `mapArray`.
  let cachedStart: Comment | null = null
  let cachedEnd: Comment | null = null
  const resolveMarkers = (): { start: Comment | null; end: Comment | null } => {
    if (cachedStart && cachedEnd && cachedStart.isConnected && cachedEnd.isConnected) {
      return { start: cachedStart, end: cachedEnd }
    }
    const found = findLoopMarkers(container, markerId)
    cachedStart = found.start
    cachedEnd = found.end
    return found
  }

  /**
   * CSR row creation. `plan.createRow` runs inside the reconciler effect,
   * so it is wrapped in `untrack()`: it writes outer-involving bindings
   * with current values (contract), and those signal reads must not
   * subscribe the reconciler. The returned element is assigned to
   * `entry.primaryEl`; the row's key attribute is stamped if `createRow`
   * didn't (mirrors `mapArray`'s create path) — only for a KEYED loop
   * (#2753 Shape A: an unkeyed loop's rows carry no key attribute at all),
   * using `keyAttrName` (Shape B: a nested loop's name is depth-suffixed,
   * never the plain default `BF_KEY`).
   */
  const createEntry = (item: T, index: number, key: string): LazyRowEntry<T> => {
    const entry: LazyRowEntry<T> = {
      key,
      // Assigned from createRow's return value below; createRow builds the
      // element and must not read primaryEl.
      primaryEl: undefined as unknown as HTMLElement,
      item,
      index,
      refs: null,
      last: null,
    }
    entry.primaryEl = untrack(() => plan.createRow(entry, index))
    if (getKey && !entry.primaryEl.getAttribute(keyAttrName)) entry.primaryEl.setAttribute(keyAttrName, key)
    if (getKey) backfillRowPortalKeys(entry.primaryEl, keyAttrName, key)
    markStranded()
    return entry
  }

  createEffect(() => {
    const items = loopItems(accessor(), hydrated)
    if (!items) return

    const { start: startMarker, end: endMarker } = resolveMarkers()
    const anchor: Node | null = endMarker ?? null

    // --- First run: adopt SSR-rendered rows (zero per-row DOM mutations) ---
    if (!hydrated) {
      hydrated = true
      // Single-root rows: each ELEMENT_NODE child in the loop range is one row.
      const doms: HTMLElement[] = []
      for (
        let node: Node | null = startMarker ? startMarker.nextSibling : container.firstChild;
        node && node !== anchor;
        node = node.nextSibling
      ) {
        if (node.nodeType === Node.ELEMENT_NODE) doms.push(node as HTMLElement)
      }
      if (doms.length > 0 && entries.size === 0) {
        const list: LazyRowEntry<T>[] = []
        const shared = Math.min(doms.length, items.length)
        for (let i = 0; i < shared; i++) {
          const el = doms[i]
          // READ the SSR-rendered key (never write it on adopted rows);
          // positional item pairing is sound by the §9.3(2) eligibility gate.
          // `keyAttrName`, not the plain `BF_KEY` default — a nested loop's
          // rows carry a depth-suffixed name (#2753 Shape B).
          const ssrKey = el.getAttribute(keyAttrName)
          const key = ssrKey !== null ? ssrKey : getKey ? getKey(items[i], i) : String(i)
          const entry: LazyRowEntry<T> = { key, primaryEl: el, item: items[i], index: i, refs: null, last: null }
          entries.set(key, entry)
          list.push(entry)
        }
        // SSR rendered fewer rows than the current array — create the rest (CSR).
        for (let i = doms.length; i < items.length; i++) {
          const item = items[i]
          const key = getKey ? getKey(item, i) : String(i)
          const entry = createEntry(item, i, key)
          entries.set(key, entry)
          list.push(entry)
          container.insertBefore(entry.primaryEl, anchor)
        }
        // SSR rendered more rows than the current array — drop the orphans.
        for (let i = items.length; i < doms.length; i++) doms[i].remove()
        entryList = list
        flushStranded()
        return // Adoption complete — later accessor changes reconcile below.
      }
      // No SSR rows (CSR mount): fall through to the keyed path.
    }

    // --- Fast path: clearing the whole list ---
    // Mirrors `mapArray`: one ranged delete between markers, or a bulk
    // `textContent = ''` when the list owns the container's children
    // outright (verified by a node count so foreign siblings survive).
    if (items.length === 0) {
      if (entries.size > 0) {
        if (startMarker && endMarker) {
          const range = document.createRange()
          range.setStartAfter(startMarker)
          range.setEndBefore(endMarker)
          range.deleteContents()
        } else {
          let actualNodeCount = 0
          for (let node = container.firstChild; node; node = node.nextSibling) actualNodeCount++
          if (actualNodeCount === entries.size) {
            container.textContent = ''
          } else {
            for (const entry of entries.values()) entry.primaryEl.remove()
          }
        }
        entries.clear()
        entryList = []
      }
      // No flush: clearing strands nothing (there is nothing left to keep
      // subscribed), and `markStranded` is never set by a removal.
      return
    }

    // --- Key-based diff ---
    const newKeys = new Set<string>()
    // Distinct from `newKeys`: tracks which keys have ALREADY emitted a
    // duplicate warning in this reconcile, so a 1000-item list where every
    // item shares one key emits ONE warning, not 999 (same as `mapArray`).
    const warnedKeys = new Set<string>()
    const desiredOrder: LazyRowEntry<T>[] = []

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const key = getKey ? getKey(item, i) : String(i)
      if (newKeys.has(key) && !warnedKeys.has(key)) {
        warnedKeys.add(key)
        console.warn(
          `[BarefootJS] mapArrayLazy: duplicate key "${key}" — items with this key collapse to a single DOM row, ` +
            `so only the last one renders. Use a per-item identifier (e.g. \`key={item.id}\`) for correct reconciliation.`,
        )
      }
      newKeys.add(key)

      const existing = entries.get(key)
      if (existing) {
        // Same key: item-driven update is a DIRECT call — no signal, no
        // setItem. `applyItem` runs after `entry.item` is updated, receives
        // the previous item, and is untracked (mixed bindings may read
        // outer signals; the applyOuter effect owns the reactive side).
        // An item equal to the row's current one (`sameLoopItem`) is no
        // change: the row takes the new reference but runs nothing.
        const itemChanged = !sameLoopItem(existing.item, item)
        // A pure reorder (#2859 follow-up): the item is unchanged but the
        // row's POSITION is, and `plan.indexDriven` says some binding reads
        // it. `entry.index` is bookkept below regardless — only the
        // `applyItem` call (and the stranding it implies) is conditional.
        const indexChanged = plan.indexDriven === true && existing.index !== i
        if (itemChanged) {
          const prevItem = existing.item
          existing.item = item
          existing.index = i
          untrack(() => plan.applyItem(existing, prevItem))
          markStranded()
        } else if (indexChanged) {
          // An equal item still replaces the old one, so the row holds the
          // array's own object; nothing but the position moved.
          const prevItem = existing.item
          existing.item = item
          existing.index = i
          untrack(() => plan.applyItem(existing, prevItem))
        } else {
          existing.item = item
          existing.index = i
        }
        desiredOrder.push(existing)
      } else {
        const entry = createEntry(item, i, key)
        entries.set(key, entry)
        desiredOrder.push(entry)
      }
    }

    // Remove rows no longer in the array. Plain DOM detach — entries hold
    // no reactive resources (adopted and CSR-created alike), nothing to
    // dispose.
    for (const [key, entry] of entries) {
      if (!newKeys.has(key)) {
        if (entry.primaryEl.parentNode) entry.primaryEl.remove()
        entries.delete(key)
      }
    }

    // --- Reconcile DOM order: minimal-move, LIS-based (same as mapArray) ---
    // Rows kept stationary by the LIS are provably never detached; every
    // other row (moves + brand-new rows) is grouped into contiguous runs
    // inserted with ONE insertBefore per run.
    const primaryElToDesiredIndex = new Map<HTMLElement, number>()
    for (let i = 0; i < desiredOrder.length; i++) {
      primaryElToDesiredIndex.set(desiredOrder[i].primaryEl, i)
    }

    const domOrderIndices: number[] = []
    for (
      let node: Node | null = startMarker ? startMarker.nextSibling : container.firstChild;
      node && node !== anchor;
      node = node.nextSibling
    ) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const idx = primaryElToDesiredIndex.get(node as HTMLElement)
      if (idx !== undefined) domOrderIndices.push(idx)
    }

    const stationary = new Array<boolean>(desiredOrder.length).fill(false)
    for (const pos of longestIncreasingSubsequenceIndices(domOrderIndices)) {
      stationary[domOrderIndices[pos]] = true
    }

    let i = 0
    while (i < desiredOrder.length) {
      if (stationary[i]) { i++; continue }
      let j = i
      while (j < desiredOrder.length && !stationary[j]) j++
      const before = j < desiredOrder.length ? desiredOrder[j].primaryEl : anchor
      if (j - i === 1) {
        container.insertBefore(desiredOrder[i].primaryEl, before)
      } else {
        const runFragment = document.createDocumentFragment()
        for (let k = i; k < j; k++) runFragment.appendChild(desiredOrder[k].primaryEl)
        container.insertBefore(runFragment, before)
      }
      i = j
    }

    entryList = desiredOrder
    // ONE bump per reconcile, after `entryList` is current so the re-run
    // iterates the new entries.
    flushStranded()
  }, bfId)

  // --- ONE loop-level effect for outer-involving bindings ---
  // Created AFTER the reconciler effect (createEffect runs its body
  // synchronously, so adoption has already happened when this first runs).
  // `seed` is true exactly once, on the very first run — set false before
  // calling so a throwing applyOuter can never seed twice. The effect reads
  // `entryList` from the closure (non-reactive), so it re-runs only when
  // the outer signals `applyOuter` reads inside its body change — never
  // because the list was reconciled.
  if (plan.applyOuter) {
    const applyOuter = plan.applyOuter.bind(plan)
    let seed = true
    createEffect(() => {
      // Subscribe to the seam so a stranding reconcile re-runs this effect
      // and its per-entry reads re-subscribe against the CURRENT entries.
      // Read unconditionally (not inside the `needsResubscribe` branch) is
      // impossible — `generation` only exists for loops that opted in — so
      // loops that did not opt in keep a subscription set built purely from
      // what `applyOuter` itself reads.
      if (generation) generation()
      const isSeed = seed
      seed = false
      applyOuter(entryList, isSeed)
    })
  }
}
