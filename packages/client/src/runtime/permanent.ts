/**
 * BarefootJS - `data-bf-permanent` child scopes
 *
 * A client router keeps a live `[data-bf-permanent]` node across a region
 * swap: it moves the node into the incoming content, then disposes the
 * outgoing content. A top-level scope owns its reactive graph in a root of
 * its own, so it survives. A child scope (`bf-h`) does not: its effects are
 * owned by its parent's root, and disposing the outgoing parent would stop
 * them while the node stays on the page, frozen.
 *
 * So a permanent child scope runs its init in a root of its own, created
 * under the parent's owner (the parent's disposal still reaches it while the
 * two stay together). When `disposeScope` tears down a subtree that holds the
 * parent but no longer holds the permanent node, the node's root is detached
 * from the parent first and lives on, until a later `disposeScope` over a
 * subtree that holds the node itself.
 */

import { __bfCurrentOwner, __bfDetachableRoot, onCleanup } from '@barefootjs/client/reactive'

/** The attribute a router keys live-node preservation on. */
const PERMANENT_ATTR = 'data-bf-permanent'

interface PermanentChild {
  /** This child's own root, as a `__bfCurrentOwner()` handle. */
  root: object | null
  detach: () => void
  dispose: () => void
  ownedBy: (owners: ReadonlySet<object>) => boolean
}

/** Live permanent child scopes; an entry leaves when its root is disposed. */
const live = new Map<Element, PermanentChild>()

/**
 * Run a child scope's `init`. The one door for both mount paths, `initChild`
 * (a server-rendered child) and `createComponent` (a child the client
 * materializes from a placeholder): a permanent child runs in a root of its
 * own, any other child under its parent's current owner.
 */
export function runChildInit(el: Element, init: () => void): void {
  if (el.hasAttribute(PERMANENT_ATTR)) runPermanentChild(el, init)
  else init()
}

/**
 * Run a permanent child scope's `init` in a detachable root under the current
 * owner, and keep that root's dispose for `disposeScope`.
 */
function runPermanentChild(el: Element, init: () => void): void {
  __bfDetachableRoot((dispose, detach, ownedBy) => {
    const child: PermanentChild = { root: __bfCurrentOwner(), detach, dispose, ownedBy }
    live.set(el, child)
    onCleanup(() => {
      if (live.get(el) === child) live.delete(el)
    })
    init()
  })
}

/** The root of the permanent child scope at `el`, if any (an owner handle). */
export function permanentRootOf(el: Element): object | null {
  return live.get(el)?.root ?? null
}

/**
 * Dispose the permanent child scope rooted at `el`, if any. Called by
 * `disposeScope` for every element of the subtree it tears down. Kept apart
 * from the element-scope disposers: `el` can also be the proxy element of a
 * comment-rooted wrapper whose only child it is, and both roots must go.
 */
export function disposePermanentChild(el: Element): void {
  live.get(el)?.dispose()
}

/**
 * Before `root` is disposed: detach every permanent child scope that one of
 * `owners` (the roots about to be disposed) owns but that has been moved out
 * of `root` into the live document. Ownership is read from the reactive owner
 * chain, not the DOM: a child mounted through a wrapper's placeholder has no
 * host element left to point at.
 */
export function releaseMovedPermanents(root: Element, owners: ReadonlySet<object>): void {
  if (owners.size === 0) return
  for (const [el, child] of live) {
    if (el.isConnected && !root.contains(el) && child.ownedBy(owners)) child.detach()
  }
}
