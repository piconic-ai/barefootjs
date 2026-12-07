/**
 * The router controller: event interception, programmatic navigation, prefetch.
 *
 * One router is active at a time (`active`). `startRouter` installs all the
 * seams itself (correct by default — no opt-in step), delegates events on
 * `document`/`window`, and returns a `Router` handle. A navigation swaps only
 * the `[bf-region]` children, disposing the outgoing islands and re-hydrating
 * the incoming ones, with last-wins semantics across overlapping navigations.
 */

import { BF_REGION, onInvalidate } from '@barefootjs/shared'
import { loadPage } from './cache.ts'
import { reconcileHead } from './head.ts'
import {
  captureRegionBaselines,
  collectModuleScripts,
  collectRegionModuleSrcs,
  importRegionChildren,
  isRootRegion,
  loadNewModules,
  parseDocument,
  planRegionSwaps,
  type RegionSwap,
} from './region.ts'
import { buildMorphedContent, matchPermanents } from './morph.ts'
import { swapPortals } from './portals.ts'
import {
  defaultDispose,
  defaultRehydrate,
  hardNavigate,
  pushSearchSeam,
} from './seams.ts'
import { announceNavigation, focusSwappedRegions } from './a11y.ts'
import type {
  NavigateOptions,
  PageSnapshot,
  Router,
  RouterOptions,
  RouterState,
} from './types.ts'

let active: RouterState | null = null

/**
 * Document-root attribute marking a region swap as in flight — see
 * {@link setNavigating}. Public: a page may style off it (a loading bar), and a
 * test may wait for its absence to know the swapped-in islands are live.
 */
export const NAVIGATING_ATTR = 'data-bf-navigating'

export function startRouter(options: RouterOptions = {}): Router {
  // SSR / non-DOM: a no-op handle, never throws.
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { stop() {}, navigate: async () => {}, prefetch() {} }
  }

  // Replacing the active router is idempotent — tear the old one down first.
  if (active) active.stop()

  const state: RouterState = {
    regionSelector: options.region ?? `[${BF_REGION}]`,
    rehydrate: options.rehydrate ?? defaultRehydrate,
    dispose: options.dispose ?? defaultDispose,
    loadModule: options.loadModule ?? ((src) => import(src)),
    // Bind through a wrapper so a default `fetch` keeps its global `this`.
    fetchFn: options.fetch ?? ((input, init) => fetch(input, init)),
    // Seed with modules already on the page so we never re-import them. The
    // live document's srcs resolve against the current location.
    loadedModules: collectModuleScripts(document, window.location.href),
    prefetchEnabled: options.prefetch ?? true,
    prefetchDelay: options.prefetchDelay ?? 65,
    cacheFreshMs: options.cacheFreshMs ?? 15_000,
    cacheStaleMs: options.cacheStaleMs ?? 60_000,
    cacheCap: options.cacheCap ?? 30,
    cache: new Map(),
    cacheGeneration: 0,
    preloaded: new Set(),
    shouldIntercept: options.shouldIntercept ?? defaultShouldIntercept,
    scrollToTop: options.scrollToTop ?? true,
    manageFocus: options.manageFocus ?? true,
    morph: options.morph ?? true,
    // Seed the per-region baselines from the initial document's server render
    // (captured before islands mutate the DOM). Refreshed after each navigation.
    regionBaselines: captureRegionBaselines(document, options.region ?? `[${BF_REGION}]`),
    currentPath: window.location.pathname,
    currentSearch: window.location.search,
    inflight: null,
    hoverTimer: null,
    hoverAnchor: null,
    stop: () => {},
  }

  document.addEventListener('click', onClick)
  window.addEventListener('popstate', onPopState)
  if (state.prefetchEnabled) {
    document.addEventListener('mouseover', onPointerOver)
    document.addEventListener('mouseout', onPointerOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('pointerdown', onPointerDown)
  }
  // Anchor the entry so a later back-navigation lands here, preserving any
  // existing history.state a framework/scroll lib may have stored.
  commitHistory('replace', window.location.href)

  // Async layer 0 invalidation bus (spec/async.md §7.4, #3199): the router
  // cannot know which pages rendered data from an invalidated API URL, and a
  // false hit (stale HTML served after a successful write) is worse than one
  // extra page fetch — so any invalidation evicts the whole page cache,
  // in-flight entries included, rather than trying to match a prefix.
  const unsubscribeInvalidation = onInvalidate(() => {
    state.cache.clear()
    state.cacheGeneration++
  })

  state.stop = () => {
    document.removeEventListener('click', onClick)
    window.removeEventListener('popstate', onPopState)
    document.removeEventListener('mouseover', onPointerOver)
    document.removeEventListener('mouseout', onPointerOut)
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('pointerdown', onPointerDown)
    clearHoverTimer(state)
    state.inflight?.abort()
    unsubscribeInvalidation()
    if (active === state) active = null
  }

  active = state
  return { stop: state.stop, navigate, prefetch: (url) => prefetch(url) }
}

/**
 * Swap every target's content, synchronously, and return each region with its
 * outgoing content (in target order), ready for `dispose`.
 *
 * With `morph`, the `[data-bf-permanent]` match is computed once for the whole
 * navigation, across the live document: a placeholder in any target takes the
 * live node with its key wherever it is (another target, or inside another
 * kept permanent node), so each key keeps one live node.
 *
 * Two phases, so any plan `matchPermanents` returns (it has no move cycle)
 * commits whatever the target order. First every target's new content is
 * built, which moves every matched live node out of the live tree into its
 * fragment. Only then is each region's content replaced. A region can sit
 * inside a moved live node, and so inside another target's fragment, while it
 * is replaced; but a region inside its own fragment would need a chain of
 * moves leading back to it, which is a cycle. Replacing region by region in
 * one pass could instead move a live node into a region that a later move
 * carries inside that node (the region then throws in `replaceChildren`).
 */
function swapTargets(
  targets: RegionSwap[],
  incomingDoc: Document,
  morph: boolean,
): { region: Element; outgoing: Element }[] {
  const pairs = morph ? matchPermanents(document, targets) : new Map<Element, Element>()
  const kept = new Set(pairs.values())
  const fragments = targets.map(({ incoming }) => buildMorphedContent(incoming, importRegionChildren(incoming), pairs))
  return targets.map(({ current, incoming }, i) => ({
    region: current,
    outgoing: commitRegionContent(current, fragments[i], incoming, incomingDoc, kept),
  }))
}

/**
 * Replace one region's children with its built content (`fragment`),
 * synchronously, and return the outgoing content: a shallow clone of the
 * region element holding the old children, ready for `dispose`. With `morph`,
 * the live `[data-bf-permanent]` nodes the navigation keeps (`kept`) were
 * already moved out of every region into the fragments, so none is in it.
 *
 * Portals live outside the region, so they follow their owners here: the
 * outgoing ones join the returned content (disposed with it) and the incoming
 * page's are imported. A morph-preserved permanent node keeps its own.
 */
function commitRegionContent(
  current: Element,
  fragment: DocumentFragment,
  incoming: Element,
  incomingDoc: Document,
  kept: ReadonlySet<Element>,
): Element {
  const outgoing = current.cloneNode(false) as Element
  // An explicit drain (rather than `append(...current.childNodes)`) is
  // unambiguous about not skipping nodes while the live `childNodes` shrinks.
  while (current.firstChild) outgoing.append(current.firstChild)
  current.replaceChildren(fragment)
  swapPortals(current, outgoing, incoming, incomingDoc, kept)
  return outgoing
}

// --- History --------------------------------------------------------------

/**
 * Commit a history entry while **preserving existing `history.state`**
 * (spec step 6). `replaceState` overwrites the current entry's state, so we
 * merge rather than clobber — a scroll-restoration lib or framework state
 * survives a router-driven replace. A `push` starts a fresh entry (there is no
 * prior state to keep), tagged so `popstate` can recognise router-owned entries.
 */
function commitHistory(mode: 'push' | 'replace', url: string): void {
  if (mode === 'push') {
    window.history.pushState({ bfRouter: true }, '', url)
  } else {
    const prev = (window.history.state ?? {}) as Record<string, unknown>
    window.history.replaceState({ ...prev, bfRouter: true }, '', url)
  }
}

// --- Click / navigation interception --------------------------------------

function onClick(event: MouseEvent): void {
  if (!active) return
  if (event.defaultPrevented) return
  // Only plain left-clicks — let the browser own modified / middle clicks.
  if (event.button !== 0) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

  const target = event.target as Element | null
  const anchor = target?.closest?.('a') as HTMLAnchorElement | null
  if (!anchor || !anchor.getAttribute('href')) return
  if (!active.shouldIntercept(anchor, event)) return

  event.preventDefault()
  void navigate(anchor.href)
}

function defaultShouldIntercept(anchor: HTMLAnchorElement): boolean {
  if (anchor.dataset.bfRouter === 'false') return false
  if (anchor.hasAttribute('download')) return false

  const linkTarget = anchor.getAttribute('target')
  if (linkTarget && linkTarget !== '_self') return false

  const rel = anchor.getAttribute('rel') ?? ''
  if (rel.split(/\s+/).includes('external')) return false

  let url: URL
  try {
    url = new URL(anchor.href, window.location.href)
  } catch {
    return false
  }
  if (url.origin !== window.location.origin) return false

  // Same page, hash-only change → let the browser scroll to the anchor.
  if (
    url.pathname === window.location.pathname &&
    url.search === window.location.search &&
    url.hash
  ) {
    return false
  }

  return true
}

function onPopState(): void {
  if (!active) return
  // Same route, only the fragment differs: an in-page anchor was followed (the
  // browser fires popstate for those too) or back/forward moved between such
  // entries. The displayed page is already this one and the browser scrolls to
  // the anchor itself — a swap would re-fetch it, reset island state and
  // scroll to the top.
  if (
    window.location.pathname === active.currentPath &&
    window.location.search === active.currentSearch
  ) {
    return
  }
  // A query-only back/forward on the same route doesn't need a swap: push the
  // new query into the env signal (if a consumer registered the seam) and let
  // islands react fine-grained. A pathname change does need a swap, but the
  // browser already moved history, so don't write it again (`history: false`).
  if (
    window.location.pathname === active.currentPath &&
    pushSearchSeam(window.location.search)
  ) {
    active.currentSearch = window.location.search
    return
  }
  void navigate(window.location.href, { history: false })
}

// --- Core navigation ------------------------------------------------------

export async function navigate(url: string, options: NavigateOptions = {}): Promise<void> {
  // SSR / non-DOM: a no-op. The bare `navigate` export is documented SSR-safe,
  // but on the server `active` is null and the fall-through to `hardNavigate`
  // would touch `window` and throw — guard before that.
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const mode = options.history ?? 'push'
  const state = active
  if (!state) {
    hardNavigate(url)
    return
  }

  const target = new URL(url, window.location.href)
  // Different origin → hand back to the browser.
  if (target.origin !== window.location.origin) {
    hardNavigate(url)
    return
  }

  // Same-route, query-only change → if a `searchParams()` consumer registered
  // the seam, update the signal + URL but DON'T swap (islands react fine-
  // grained). Otherwise fall through to a normal swap (legacy behaviour).
  if (
    target.pathname === window.location.pathname &&
    target.search !== window.location.search &&
    pushSearchSeam(target.search)
  ) {
    state.inflight?.abort()
    state.currentSearch = target.search
    if (mode === 'push') commitHistory('push', target.href)
    else if (mode === 'replace') commitHistory('replace', target.href)
    return
  }

  // Supersede any in-flight navigation. `inflight` doubles as a "still current"
  // flag: a newer navigation aborts it, and the abort checks after each `await`
  // let the latest navigation win. The fetch itself isn't cancelled — it still
  // populates the shared cache.
  state.inflight?.abort()
  const controller = new AbortController()
  state.inflight = controller
  setNavigating(true)

  try {
    const snap = await loadPage(state, target.href)
    if (controller.signal.aborted) return
    if (!snap) {
      hardNavigate(target.href)
      return
    }
    const finalUrl = snap.finalUrl

    // Parse the incoming page once. Module srcs are collected from the whole
    // document and resolved against the response's final URL (after redirects),
    // not the current location.
    const incomingDoc = parseDocument(snap.html)
    const title = incomingDoc.querySelector('title')?.textContent ?? null
    const moduleSrcs = [...collectModuleScripts(incomingDoc, finalUrl)]

    // Decide the swap point(s). When the compiler-derived region ids line up
    // across both documents, swap only the deepest regions whose owned content
    // differs (nested/sibling, spec v2); otherwise fall back to the single
    // broadest region (v0).
    const plan = planRegionSwaps(document, incomingDoc, state.regionSelector, state.regionBaselines, state.morph)
    let targets: RegionSwap[]
    if (plan.mode === 'regions') {
      targets = plan.targets
    } else {
      // Ids diverge or collide. Swap the broadest region only if it is a true
      // root containing every other region (one swap rebuilds them all — the v0
      // single-region behaviour). If the regions are siblings, a single swap
      // would half-update the page, so hard-navigate instead (never worse than
      // an MPA). Both sides must be roots: a live root region swapped with an
      // incoming page's first *sibling* region would put that sibling's markup
      // where the whole page was and drop the rest of the incoming regions.
      const current = document.querySelector(state.regionSelector)
      const incoming = incomingDoc.querySelector(state.regionSelector)
      if (
        !current ||
        !incoming ||
        !isRootRegion(current, state.regionSelector) ||
        !isRootRegion(incoming, state.regionSelector)
      ) {
        hardNavigate(finalUrl)
        return
      }
      targets = [{ current, incoming }]
    }

    // Swap every target synchronously, before any `await`. A morph-preserved
    // node therefore travels current → fragment → current without ever being
    // detached across the dispose `await`: a navigation that supersedes this
    // one still finds it under its region (last-wins safe), and an abort/throw
    // during dispose can't leave it orphaned. Each `outgoing` is a shallow clone
    // of its region element (tag, attributes, id, classes — e.g.
    // `main[bf-region]`) so a custom `dispose` sees the same shell it ran
    // against on first mount, not a bare `<div>`. With no permanent nodes and a
    // single region this is exactly the v0 `replaceChildren` swap.
    const swapped = swapTargets(targets, incomingDoc, state.morph)
    // Commit the page's identity: the title (also handed to the route
    // announcement below) and the allowlisted `<head>` metadata — description,
    // canonical, og:/twitter: (`reconcileHead`, #2438). Head *resources*
    // (`<link rel="stylesheet">`, scripts) stay unmanaged by contract, not by
    // oversight: their lifetime isn't derivable from the incoming document, so
    // a route-scoped stylesheet belongs inside the region, where it enters and
    // leaves with the swap. Both are ordering-free, so they sit with the
    // synchronous swaps rather than in the awaited tail.
    if (title !== null) document.title = title
    reconcileHead(incomingDoc)

    // Refresh the per-region baselines to the server render now displayed: from
    // the incoming keys (matched regions), else recaptured from the live DOM
    // (the broadest fallback just inserted fresh server content). Done right
    // after the synchronous swaps so a superseded navigation that bails below
    // still leaves baselines consistent with the committed DOM.
    if (plan.mode === 'regions') {
      for (const [id, key] of plan.incomingKeys) state.regionBaselines.set(id, key)
    } else {
      state.regionBaselines = captureRegionBaselines(document, state.regionSelector)
    }

    // Dispose the outgoing islands, sequentially in document order. `dispose` is
    // user-overridable and may do global teardown or assume single-call
    // ordering, so we never run several in parallel (the region count is small).
    // Each `outgoing` is already detached and the swaps are committed, so a
    // superseded navigation just skips the remaining work below — it never has
    // to undo a DOM mutation. With `morph`, any matched `[data-bf-permanent]`
    // node was moved into the new tree above, so it isn't here; with
    // `morph: false` the permanent nodes stay in `outgoing` and are disposed.
    for (const { outgoing } of swapped) await state.dispose(outgoing)
    if (controller.signal.aborted) return

    // Register any island modules this response introduced before hydrating.
    await loadNewModules(state, moduleSrcs)
    if (controller.signal.aborted) return

    if (mode === 'push') commitHistory('push', finalUrl)
    else if (mode === 'replace') commitHistory('replace', finalUrl)

    // Recorded only after history is committed, not hoisted beside the region
    // baselines above: `onPopState` compares these to `window.location`, which
    // changes with the history commit, so they describe the entry being
    // displayed. A navigation superseded before this point leaves them on the
    // previous entry; its successor sets them when it commits.
    const committed = new URL(finalUrl, window.location.href)
    state.currentPath = committed.pathname
    state.currentSearch = committed.search
    pushSearchSeam(committed.search)

    // Instant, like a document load: a page's `scroll-behavior: smooth` (set
    // for its in-page anchors) would otherwise animate from the old scroll
    // position and show the new page from mid-way down first.
    if (state.scrollToTop) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })

    // Re-hydrate the freshly inserted islands (subtree-scoped, per region),
    // sequentially in document order — like `dispose`, `rehydrate` is
    // user-overridable and may touch shared global state, so parallel runs are
    // avoided (the region count is small). A region inside a kept permanent
    // node can be committed beside the region enclosing it (#4122), so only
    // the outermost roots are passed: a custom `rehydrate` that scans each
    // subtree must see every inserted node once.
    for (const region of outermostRoots(swapped.map(({ region }) => region))) await state.rehydrate(region)
    // `rehydrate` may await (a dynamic import); a newer navigation could have
    // superseded us in the meantime — don't run a11y side effects on what is
    // now stale content.
    if (controller.signal.aborted) return

    // Accessibility: move focus into the swapped content — the first swapped
    // region with a heading, else the first swapped region — and announce the
    // route. A navigation with no changed region (targets empty) still
    // committed history + title above.
    if (state.manageFocus && swapped.length > 0) {
      focusSwappedRegions(swapped.map(({ region }) => region))
      announceNavigation(title)
    }
  } finally {
    // Only the CURRENT navigation may clear the flag. A superseded one reaches
    // this block while its successor is still mid-swap, and clearing there
    // would announce "interactive" over content that is still being rebuilt.
    if (state.inflight === controller) {
      state.inflight = null
      setNavigating(false)
    }
  }
}

/**
 * Mark a region swap as in flight on the document root
 * (`data-bf-navigating`), so a caller can tell "the new markup is in the DOM"
 * from "the new markup is INTERACTIVE".
 *
 * Those are two different moments and the gap between them is real: the swap
 * is committed, and only then does step 5 re-hydrate each region — which
 * `defaultRehydrate` may reach through a dynamic import of
 * `@barefootjs/client/runtime` (`seams.ts`). Until that resolves the
 * swapped-in islands are server markup with no handlers attached, so a click
 * lands on nothing and is silently lost. Nothing observable distinguished the two states before this,
 * which made "wait for the element, then click it" look correct and fail only
 * under load.
 *
 * Set where the swap sequence begins and cleared in its `finally`, so it spans
 * dispose → module load → history → re-hydrate → focus. Query-only
 * navigations return before that sequence and never set it: they re-render
 * nothing and swap nothing, so there is no interactivity gap to describe.
 */
function setNavigating(on: boolean): void {
  const root = typeof document !== 'undefined' ? document.documentElement : null
  if (!root) return
  if (on) root.setAttribute(NAVIGATING_ATTR, '')
  else root.removeAttribute(NAVIGATING_ATTR)
}

// --- Prefetch -------------------------------------------------------------

function prefetch(url: string): void {
  const state = active
  if (!state) return
  let target: URL
  try {
    target = new URL(url, window.location.href)
  } catch {
    return
  }
  if (target.origin !== window.location.origin) return
  if (target.href === window.location.href) return // current page

  void loadPage(state, target.href).then((snap) => {
    if (snap) preloadModules(state, snap)
  })
}

function preloadModules(state: RouterState, snap: PageSnapshot): void {
  // Parse once and read only the module srcs (no region-node import), resolved
  // against the fetched page's final URL.
  const srcs = collectRegionModuleSrcs(snap.html, state.regionSelector, snap.finalUrl) ?? []
  for (const src of srcs) {
    if (state.loadedModules.has(src) || state.preloaded.has(src)) continue
    state.preloaded.add(src)
    const link = document.createElement('link')
    link.rel = 'modulepreload'
    link.href = src
    document.head.appendChild(link)
  }
}

// The dwell timer lives on `RouterState` (per instance), not at module scope —
// so two routers don't share one timer and tests are isolated without manual
// global resets.
function clearHoverTimer(state: RouterState): void {
  if (state.hoverTimer !== null) {
    clearTimeout(state.hoverTimer)
    state.hoverTimer = null
  }
  state.hoverAnchor = null
}

function prefetchableAnchor(event: Event): HTMLAnchorElement | null {
  const state = active
  if (!state) return null
  const anchor = (event.target as Element | null)?.closest?.('a') as HTMLAnchorElement | null
  if (!anchor || !anchor.getAttribute('href')) return null
  if (!state.shouldIntercept(anchor, event)) return null
  return anchor
}

function onPointerOver(event: MouseEvent): void {
  const state = active
  if (!state) return
  const anchor = prefetchableAnchor(event)
  if (!anchor) return
  // `mouseover` bubbles, so moving between descendants of the same link fires it
  // repeatedly — don't restart the dwell each time we're already on this anchor.
  if (anchor === state.hoverAnchor) return
  clearHoverTimer(state)
  state.hoverAnchor = anchor
  const href = anchor.href
  state.hoverTimer = setTimeout(() => {
    state.hoverTimer = null
    state.hoverAnchor = null
    prefetch(href)
  }, state.prefetchDelay)
}

function onPointerOut(event: MouseEvent): void {
  const state = active
  if (!state || !state.hoverAnchor) return
  // `mouseout` also bubbles: moving between descendants inside the same `<a>`
  // fires it even though the pointer is still over the link. Only cancel when
  // the pointer actually left the dwelled anchor (it moved to a node outside it).
  const to = event.relatedTarget as Node | null
  if (to && state.hoverAnchor.contains(to)) return
  clearHoverTimer(state)
}

function onFocusIn(event: FocusEvent): void {
  const anchor = prefetchableAnchor(event)
  if (anchor) prefetch(anchor.href) // keyboard focus is intentional — no dwell
}

function onPointerDown(event: MouseEvent): void {
  if (event.button !== 0) return
  const anchor = prefetchableAnchor(event)
  if (anchor) prefetch(anchor.href)
}

/**
 * The roots not contained in another root, in their original order. Swaps
 * commit before rehydration, so containment is read from the committed DOM.
 */
function outermostRoots(roots: Element[]): Element[] {
  return roots.filter(root => !roots.some(other => other !== root && other.contains(root)))
}
