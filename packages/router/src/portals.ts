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
 * A portal's owner is read the way the runtime's `logicalHost` reads it: a
 * portaled child component stamps its own id in `bf-po` and names its owner in
 * `bf-h`; an explicit `<Portal>` wrapper names its owner in `bf-po`.
 */

import { BF_HOST, BF_PORTAL_OWNER, BF_SCOPE, BF_SCOPE_COMMENT_PREFIX } from '@barefootjs/shared'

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
 * The scope ids rendered under `root`'s children. `root` itself is left out: a
 * region swap replaces only a region element's children, so a scope the region
 * element carries stays.
 */
export function childScopeIds(root: Element, skip: ReadonlySet<Element> = new Set()): Set<string> {
  const ids = new Set<string>()
  for (let child = root.firstChild; child; child = child.nextSibling) {
    for (const id of scopeIdsIn(child, skip)) ids.add(id)
  }
  return ids
}

/**
 * The scope a portal element belongs to: `bf-h` when it names another scope (a
 * portaled child component, whose `bf-po` is its own id), else a `bf-po` that
 * names another scope (an explicit `<Portal>` wrapper).
 */
function portalOwner(el: Element): string | null {
  const own = el.getAttribute(BF_SCOPE)
  const host = el.getAttribute(BF_HOST)
  if (host && host !== own) return host
  const owner = el.getAttribute(BF_PORTAL_OWNER)
  return owner && owner !== own ? owner : null
}

/**
 * The portal elements in `doc` owned by a scope in `owners`, directly or
 * through a portal that one of them owns. Portals inside `exclude` (the
 * owners' own subtree) are not candidates. A portal nested inside another
 * returned portal is not returned separately: it moves with its container.
 * Returned in document order.
 *
 * With `boundary` (a region selector), ownership does not pass through the
 * children of a region rendered inside a portal: their scopes own their
 * portals. A scope on the outermost such region element itself still counts
 * here; one on a region nested deeper belongs to the region around it.
 *
 * `kept` (the navigation's morph-preserved `[data-bf-permanent]` nodes) is a
 * complete boundary: a kept node survives the swap wherever it goes, so its
 * scopes never become owners, also when it sits inside a portal that is taken
 * (ownership does not pass through it to its own portals), and a portal inside
 * a kept node is not a candidate (it travels with the node).
 */
export function portalsOwnedBy(
  owners: ReadonlySet<string>,
  doc: ParentNode,
  exclude: Node,
  boundary?: string,
  kept: ReadonlySet<Element> = new Set(),
): Element[] {
  const ids = new Set(owners)
  const candidates = Array.from(doc.querySelectorAll(`[${BF_PORTAL_OWNER}]`)).filter(
    el => !exclude.contains(el) && !insideAny(el, kept),
  )
  const taken = new Set<Element>()
  let grew = true
  while (grew) {
    grew = false
    for (const el of candidates) {
      if (taken.has(el) || !ids.has(portalOwner(el) ?? '')) continue
      taken.add(el)
      for (const id of portalScopeIds(el, boundary, kept)) ids.add(id)
      grew = true
    }
  }
  return candidates.filter(el => taken.has(el) && !hasTakenAncestor(el, taken))
}

/**
 * The scope ids a taken portal adds to the owners: those rendered inside it,
 * minus the children of a region inside it (`boundary`) and minus the
 * subtrees of kept nodes.
 */
function portalScopeIds(portal: Element, boundary: string | undefined, kept: ReadonlySet<Element>): Set<string> {
  const regions = boundary ? outermost(Array.from(portal.querySelectorAll(boundary))) : []
  const ids = scopeIdsIn(portal, new Set([...regions, ...kept]))
  // A region element inside the portal is replaced with the portal, so a
  // scope it carries itself still belongs here; only its children are
  // the inner region's own (a region nested deeper belongs to that one).
  for (const region of regions) {
    const own = region.getAttribute(BF_SCOPE)
    if (own) ids.add(own)
  }
  return ids
}

/** Whether `el` is one of `nodes` or inside one. */
function insideAny(el: Element, nodes: ReadonlySet<Element>): boolean {
  for (const node of nodes) if (node.contains(el)) return true
  return false
}

/** The elements of `els` that are not inside another one of them. */
function outermost(els: Element[]): Element[] {
  return els.filter(el => !els.some(other => other !== el && other.contains(el)))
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
 *   dispose that tears down their owners also tears them down. The scopes are
 *   those of the region's children: the region element itself stays, and so
 *   do the portals it owns.
 * - The incoming document's portals owned by the committed region's scopes
 *   are imported, at the position of the first outgoing portal, else at the
 *   end of `<body>` (where the outlet renders them).
 *
 * `kept` is every live node the navigation's document-wide permanent match
 * keeps (morph-preserved `[data-bf-permanent]` nodes). Their scopes are skipped
 * on both sides: their live portals stay, and no incoming copy is imported.
 * That covers a kept node rendered inside an outgoing portal (the portal
 * leaves, but ownership does not pass through the node to its own portals).
 */
export function swapPortals(
  region: Element,
  outgoing: Element,
  incomingRegion: Element,
  incomingDoc: Document,
  kept: ReadonlySet<Element>,
): void {
  const leaving = portalsOwnedBy(childScopeIds(outgoing, kept), document, region, undefined, kept)
  const arriving = portalsOwnedBy(childScopeIds(region, kept), incomingDoc, incomingRegion)
  const anchor = leaving[0] ?? null
  for (const el of arriving) {
    const node = document.importNode(el, true)
    if (anchor?.parentNode) anchor.parentNode.insertBefore(node, anchor)
    else document.body.append(node)
  }
  for (const el of leaving) outgoing.append(el)
}
