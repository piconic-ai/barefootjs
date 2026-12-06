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

import { __bfDetachableRoot, onCleanup } from '@barefootjs/client/reactive'
import { BF_HOST } from '@barefootjs/shared'

/** The attribute a router keys live-node preservation on. */
const PERMANENT_ATTR = 'data-bf-permanent'

interface PermanentChild {
  /** The scope element whose init mounted this child, until detached. */
  host: Element | null
  detach: () => void
  dispose: () => void
}

/** Live permanent child scopes; an entry leaves when its root is disposed. */
const live = new Map<Element, PermanentChild>()

/**
 * A child scope (`bf-h`) marked permanent. A top-level scope already owns a
 * root of its own (`runInit` in hydrate.ts).
 */
function isPermanentChild(el: Element): boolean {
  return el.hasAttribute(PERMANENT_ATTR) && el.hasAttribute(BF_HOST)
}

/**
 * Run a child scope's `init`. The one door for both mount paths, `initChild`
 * (a server-rendered child) and `createComponent` (a child the client
 * materializes from a placeholder): a permanent child runs in a root of its
 * own, any other child under its parent's current owner.
 */
export function runChildInit(el: Element, host: Element | null, init: () => void): void {
  if (isPermanentChild(el)) runPermanentChild(el, host, init)
  else init()
}

/**
 * Run a permanent child scope's `init` in a detachable root under the current
 * owner, and keep that root's dispose for `disposeScope`.
 */
function runPermanentChild(el: Element, host: Element | null, init: () => void): void {
  __bfDetachableRoot((dispose, detach) => {
    const child: PermanentChild = { host, detach, dispose }
    live.set(el, child)
    onCleanup(() => {
      if (live.get(el) === child) live.delete(el)
    })
    init()
  })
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
 * Before `root` is disposed: detach every permanent child scope whose host is
 * inside `root` but which has itself been moved out of it.
 */
export function releaseMovedPermanents(root: Element): void {
  for (const [el, child] of live) {
    if (child.host && root.contains(child.host) && !root.contains(el)) {
      child.detach()
      child.host = null
    }
  }
}
