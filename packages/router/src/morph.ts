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
 * idiomorph's id-keyed node reuse, scoped to the nodes the author marked.
 */

/** Stable key for a permanent element: its `data-bf-permanent` value, else `id`. */
export function permanentKey(el: Element): string | null {
  const attr = el.getAttribute('data-bf-permanent')
  if (attr) return attr
  if (el.id) return el.id
  return null // marked but unkeyed → cannot be matched across documents; treated as ordinary content
}

/**
 * Assemble the incoming region nodes, moving any **live** `[data-bf-permanent]`
 * node from `current` into the matching position of the new tree. Returns the
 * fragment to insert.
 *
 * Call this **before** disposing `current`: moving the live nodes out first is
 * exactly what spares them from the dispose walk, and re-inserting them keeps
 * their hydrated scope marks so the subsequent re-hydration walk skips them
 * (`hydrateElementScope` is a no-op on an already-hydrated node).
 */
export function buildMorphedContent(current: Element, incoming: Node[]): DocumentFragment {
  const fragment = document.createDocumentFragment()
  for (const node of incoming) fragment.appendChild(node)
  // Moves each `live` node out of `current` and into the new tree at its
  // placeholder's position; the freshly-parsed placeholder is discarded.
  for (const [placeholder, live] of matchPermanents(current, fragment)) placeholder.replaceWith(live)
  return fragment
}

/**
 * Pair each incoming `[data-bf-permanent]` placeholder under `incoming` with
 * the live node under `current` that morph puts in its place, in document
 * order: one live node per key (the first), and no placeholder inside an
 * already matched one (it is discarded with its ancestor, whose live node
 * brings its own nested permanents). Reads only, so the region diff can tell
 * which live nodes a swap keeps by the same rules `buildMorphedContent` uses.
 */
export function matchPermanents(current: ParentNode, incoming: ParentNode): Map<Element, Element> {
  const pairs = new Map<Element, Element>()
  // Index the live permanent nodes currently mounted in the region.
  const liveByKey = new Map<string, Element>()
  for (const el of current.querySelectorAll('[data-bf-permanent]')) {
    const key = permanentKey(el)
    if (key && !liveByKey.has(key)) liveByKey.set(key, el)
  }
  if (liveByKey.size === 0) return pairs

  for (const placeholder of incoming.querySelectorAll('[data-bf-permanent]')) {
    if (insideMatched(placeholder, pairs)) continue
    const key = permanentKey(placeholder)
    if (!key) continue
    const live = liveByKey.get(key)
    if (!live) continue
    pairs.set(placeholder, live)
    liveByKey.delete(key) // one live node per key
  }
  return pairs
}

function insideMatched(el: Element, pairs: ReadonlyMap<Element, Element>): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) if (pairs.has(p)) return true
  return false
}
