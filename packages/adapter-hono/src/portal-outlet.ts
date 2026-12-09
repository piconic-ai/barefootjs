/**
 * The SSR portal outlet: renders the portal content collected during a
 * request (`collectPortal` / `collectSsrPortalElement` in `portals.tsx`).
 *
 * `<BfPortals />` is the outlet. A layout without one would drop that
 * content from the page with no error, so `<BfScripts />` renders it instead
 * when nothing else has (see `flushPortalsBeforeScripts`).
 *
 * Plain `.ts` built with `jsx()` so `app.ts`, which must stay `.ts`, can
 * import it.
 */

import { Fragment, jsx } from 'hono/jsx'
import type { Child } from 'hono/jsx'

export type CollectedPortal = {
  id: string
  scopeId: string
  content: Child
}

type RequestContextLike = {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

/**
 * Mark the outlet as rendered and return everything collected so far,
 * emptying the collection.
 * Portals rendered after this point (e.g. inside a Suspense boundary)
 * render inline.
 */
export function renderPortalOutlet(c: RequestContextLike): Child {
  c.set('bfPortalsRendered', true)
  const portals = (c.get('bfCollectedPortals') as CollectedPortal[] | undefined) ?? []
  const elements = (c.get('bfCollectedPortalElements') as Child[] | undefined) ?? []
  // Consumed, so a second outlet (e.g. `<BfPortals />` after `<BfScripts />`)
  // does not render them again.
  c.set('bfCollectedPortals', [])
  c.set('bfCollectedPortalElements', [])
  return jsx(
    Fragment,
    {},
    ...portals.map(({ id, scopeId, content }) =>
      jsx('div', { key: id, 'bf-pi': id, 'bf-po': scopeId }, content as never),
    ),
    ...elements.map((content, i) => jsx(Fragment, { key: `e${i}` }, content as never)),
  ) as Child
}

let missingOutletWarned = false

/** Test hook: let the next missing-outlet render warn again. */
export function resetMissingPortalOutletWarning(): void {
  missingOutletWarned = false
}

/**
 * Called by `<BfScripts />`. When no `<BfPortals />` has rendered, close the
 * collection, so portals rendered later (e.g. in a streamed Suspense
 * boundary) render inline instead of into a collection nothing reads. If
 * content was already collected, render it here (just before the scripts,
 * where the documented layout puts the outlet) and warn once per process.
 * Returns `null` when there is nothing to place.
 */
export function flushPortalsBeforeScripts(c: RequestContextLike): Child {
  if (c.get('bfPortalsRendered')) return null
  const portals = (c.get('bfCollectedPortals') as unknown[] | undefined) ?? []
  const elements = (c.get('bfCollectedPortalElements') as unknown[] | undefined) ?? []
  if (portals.length === 0 && elements.length === 0) {
    c.set('bfPortalsRendered', true)
    return null
  }
  if (!missingOutletWarned) {
    missingOutletWarned = true
    console.warn(
      '[barefootjs] Portal content (e.g. Select, Popover or Dialog content) was collected during SSR, ' +
        'but no <BfPortals /> rendered before <BfScripts />. It is rendered before the scripts instead. ' +
        'Add <BfPortals /> to your layout, just before <BfScripts />, to place it explicitly.',
    )
  }
  return renderPortalOutlet(c)
}
