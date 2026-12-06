/**
 * Portals across a region swap.
 *
 * A portaled element lives outside its owner's subtree: the server places it
 * at the `<BfPortals />` outlet (or `createPortal` moves it to `document.body`)
 * and records the owning scope in `bf-po`. A swap that replaces only the
 * region would leave the outgoing page's portals behind and drop the incoming
 * page's, so the swap carries portals with the scopes that own them.
 *
 * Ownership is transitive: a scope rendered inside a portal can own a portal
 * of its own, so both collections close over portals owned through portals.
 */

import { BF_PORTAL_OWNER, BF_SCOPE, BF_SCOPE_COMMENT_PREFIX } from '@barefootjs/shared'

const COMMENT_NODE = 8

/**
 * The scope ids rendered under `root`: element scopes (`bf-s`) and fragment
 * scopes (`<!--bf-scope:<id>|…-->`). Subtrees under an element in `skip` are
 * left out.
 */
export function scopeIdsIn(root: Node, skip: ReadonlySet<Element> = new Set()): Set<string> {
  const ids = new Set<string>()
  const visit = (node: Node): void => {
    if (node.nodeType === COMMENT_NODE) {
      const data = (node as Comment).data
      if (data.startsWith(BF_SCOPE_COMMENT_PREFIX)) {
        ids.add(data.slice(BF_SCOPE_COMMENT_PREFIX.length).split('|')[0])
      }
      return
    }
    if (node instanceof Element) {
      if (skip.has(node)) return
      const id = node.getAttribute(BF_SCOPE)
      if (id) ids.add(id)
    }
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
  }
  visit(root)
  return ids
}

/**
 * The portal elements in `doc` owned by a scope in `owners`, directly or
 * through a portal that one of them owns. Portals inside `exclude` (the
 * owners' own subtree) are not candidates. A portal nested inside another
 * returned portal is not returned separately: it moves with its container.
 * Returned in document order.
 */
export function portalsOwnedBy(owners: ReadonlySet<string>, doc: ParentNode, exclude: Node): Element[] {
  const ids = new Set(owners)
  const candidates = Array.from(doc.querySelectorAll(`[${BF_PORTAL_OWNER}]`)).filter(el => !exclude.contains(el))
  const taken = new Set<Element>()
  let grew = true
  while (grew) {
    grew = false
    for (const el of candidates) {
      if (taken.has(el) || !ids.has(el.getAttribute(BF_PORTAL_OWNER) ?? '')) continue
      taken.add(el)
      for (const id of scopeIdsIn(el)) ids.add(id)
      grew = true
    }
  }
  return candidates.filter(el => taken.has(el) && !hasTakenAncestor(el, taken))
}

function hasTakenAncestor(el: Element, taken: ReadonlySet<Element>): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) if (taken.has(p)) return true
  return false
}

/**
 * Carry portals across one region swap, after the region's children are
 * committed and before the outgoing content is disposed.
 *
 * - The portals owned by `outgoing`'s scopes move into `outgoing`, so the
 *   dispose that tears down their owners also tears them down.
 * - The incoming document's portals owned by the committed region's scopes
 *   are imported, at the position of the first outgoing portal, else at the
 *   end of `<body>` (where the outlet renders them). Scopes inside `kept`
 *   (morph-preserved permanent nodes) are skipped: their live portals stay.
 */
export function swapPortals(
  region: Element,
  outgoing: Element,
  incomingRegion: Element,
  incomingDoc: Document,
  kept: ReadonlySet<Element>,
): void {
  const leaving = portalsOwnedBy(scopeIdsIn(outgoing), document, region)
  const arriving = portalsOwnedBy(scopeIdsIn(region, kept), incomingDoc, incomingRegion)
  const anchor = leaving[0] ?? null
  for (const el of arriving) {
    const node = document.importNode(el, true)
    if (anchor?.parentNode) anchor.parentNode.insertBefore(node, anchor)
    else document.body.append(node)
  }
  for (const el of leaving) outgoing.append(el)
}
