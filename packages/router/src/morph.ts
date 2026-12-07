/**
 * Permanent-node preservation during a region swap (spec/router.md **v1**,
 * "persistence within a region": `data-bf-permanent` + idiomorph-style
 * morphing).
 *
 * A plain swap (`replaceChildren`) tears the whole region down and rebuilds it,
 * so anything with live state inside the region — a playing `<video>`, a
 * scrolled list, an open `<details>`, an input's value — is lost across a
 * navigation. An element marked `data-bf-permanent` is instead **preserved**:
 * its *live* DOM node (with its state, media playback, scroll, and already-
 * hydrated reactive scope) is moved into the incoming tree at the matching
 * position, rather than disposed and recreated. (Focus is not preserved when
 * the router's default `manageFocus` moves it to the region heading post-swap.)
 *
 * The match is keyed by the `data-bf-permanent` value (falling back to `id`),
 * so the same logical element is recognised across the two page documents —
 * idiomorph's id-keyed node reuse, scoped to the nodes the author marked. It
 * is computed once per navigation across the whole live document, so each key
 * has at most one live node after the swaps, whichever region it moves to.
 */

import { BF_PERMANENT, permanentKeyOf } from '@barefootjs/shared'

/** Stable key for a permanent element: its `data-bf-permanent` value, else `id`. */
export function permanentKey(el: Element): string | null {
  // Marked but unkeyed → null: cannot be matched across documents, treated as ordinary content.
  return permanentKeyOf(el.getAttribute(BF_PERMANENT), el.id)
}

const PERMANENT_SELECTOR = '[data-bf-permanent]'

/** One region swap, as `matchPermanents` reads it: the live region and its incoming counterpart. */
export interface PermanentSwap {
  current: Element
  incoming: Element
}

/**
 * Assemble the incoming region nodes (`nodes`, the imported copies of
 * `incoming`'s children), moving the **live** node that `pairs` gives each
 * incoming `[data-bf-permanent]` placeholder into the new tree at that
 * placeholder's position. Returns the fragment to insert.
 *
 * `pairs` is the navigation's one placeholder → live map (`matchPermanents`),
 * so the live node may come from anywhere in the document: this region, another
 * swapped region, or inside another kept permanent node.
 *
 * Call this **before** disposing the outgoing content: moving the live nodes
 * out first is exactly what spares them from the dispose walk, and re-inserting
 * them keeps their hydrated scope marks so the subsequent re-hydration walk
 * skips them (`hydrateElementScope` is a no-op on an already-hydrated node).
 */
export function buildMorphedContent(
  incoming: Element,
  nodes: Node[],
  pairs: ReadonlyMap<Element, Element>,
): DocumentFragment {
  const fragment = document.createDocumentFragment()
  for (const node of nodes) fragment.appendChild(node)
  if (pairs.size === 0) return fragment
  // `nodes` are deep copies of `incoming`'s children, so both trees list their
  // placeholders in the same document order: the i-th imported placeholder is
  // the copy of the i-th parsed one, which is what `pairs` is keyed by.
  const parsed = incoming.querySelectorAll(PERMANENT_SELECTOR)
  const imported = fragment.querySelectorAll(PERMANENT_SELECTOR)
  const moves: [Element, Element][] = []
  parsed.forEach((placeholder, i) => {
    const live = pairs.get(placeholder)
    if (live) moves.push([imported[i], live])
  })
  // The freshly-parsed placeholder is discarded; the live node takes its place.
  for (const [placeholder, live] of moves) placeholder.replaceWith(live)
  return fragment
}

/**
 * Pair each incoming `[data-bf-permanent]` placeholder of a navigation's swaps
 * with the live node morph puts in its place. One map per navigation, read by
 * every swap, so the match is **document-wide**: a placeholder takes the live
 * node with its key from anywhere under `live` (another swapped region, or
 * inside another kept permanent node), and one live node never serves two
 * placeholders.
 *
 * Rules, in order of the swaps and of each swap's placeholders: one live node
 * per key (the first under `live` in document order); no placeholder inside an
 * already matched one within the same incoming region (it is discarded with its
 * ancestor, whose live node brings its own nested permanents); never a live
 * node that encloses the region it would move into; and no set of moves that
 * together would put a live node inside itself (`dropCycles`). Reads only, so the region
 * diff can tell which live nodes a navigation keeps by the same rules
 * `buildMorphedContent` applies.
 */
export function matchPermanents(live: ParentNode, swaps: readonly PermanentSwap[]): Map<Element, Element> {
  const pairs = new Map<Element, Element>()
  const liveByKey = indexLivePermanents(live)
  if (liveByKey.size === 0) return pairs
  const destination = new Map<Element, Element>() // live node → the region it moves into
  for (const swap of swaps) matchSwap(swap, liveByKey, pairs, destination)
  dropCycles(pairs, destination)
  return pairs
}

/**
 * Drop the pairs whose moves, taken together, would put a live node inside
 * itself, so the placeholder renders fresh instead and no swap throws midway.
 * Each pair alone is checked when matched (a node never moves into a region it
 * encloses), but two can form a cycle: live P wraps region A and Q wraps B, and
 * the incoming page puts Q's placeholder in A and P's in B. Of each cycle, the
 * pair matched last is dropped, so the result is deterministic.
 */
function dropCycles(pairs: Map<Element, Element>, destination: Map<Element, Element>): void {
  for (let node = findCycleMember(destination); node; node = findCycleMember(destination)) {
    destination.delete(node)
    for (const [placeholder, live] of pairs) if (live === node) pairs.delete(placeholder)
  }
}

/**
 * A live node on a cycle of planned moves (the one matched last on it), or
 * null. After the moves, a node's nearest moving ancestor is the nearest moving
 * node around its destination region, so following that link from a node and
 * arriving back at it is a cycle.
 */
function findCycleMember(destination: ReadonlyMap<Element, Element>): Element | null {
  const order = Array.from(destination.keys())
  const parentOf = (node: Element): Element | null => {
    for (let p: Element | null = destination.get(node) ?? null; p; p = p.parentElement) {
      if (destination.has(p)) return p
    }
    return null
  }
  for (const start of order) {
    const path: Element[] = []
    let node: Element | null = start
    while (node && !path.includes(node)) {
      path.push(node)
      node = parentOf(node)
    }
    if (node) {
      const cycle = path.slice(path.indexOf(node))
      return cycle.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a))
    }
  }
  return null
}

/** The first live permanent node per key under `root`, in document order. */
function indexLivePermanents(root: ParentNode): Map<string, Element> {
  const liveByKey = new Map<string, Element>()
  for (const el of root.querySelectorAll(PERMANENT_SELECTOR)) {
    const key = permanentKey(el)
    if (key && !liveByKey.has(key)) liveByKey.set(key, el)
  }
  return liveByKey
}

/** Match one swap's placeholders against the still-unclaimed live nodes, claiming each match. */
function matchSwap(
  swap: PermanentSwap,
  liveByKey: Map<string, Element>,
  pairs: Map<Element, Element>,
  destination: Map<Element, Element>,
): void {
  for (const placeholder of swap.incoming.querySelectorAll(PERMANENT_SELECTOR)) {
    if (pairs.has(placeholder) || insideMatched(placeholder, swap.incoming, pairs)) continue
    const key = permanentKey(placeholder)
    const node = key ? liveByKey.get(key) : undefined
    if (!key || !node || node.contains(swap.current)) continue
    pairs.set(placeholder, node)
    destination.set(node, swap.current)
    liveByKey.delete(key) // one live node per key
  }
}

/** Whether a matched placeholder encloses `el` below `root` (the swap's incoming region). */
function insideMatched(el: Element, root: Element, pairs: ReadonlyMap<Element, Element>): boolean {
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (pairs.has(p)) return true
  return false
}
