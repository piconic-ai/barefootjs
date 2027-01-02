/**
 * BarefootJS - Loop Boundary Marker Lookup
 *
 * `<!--bf-loop:<id>-->` / `<!--bf-/loop:<id>-->` comment markers delimit a
 * loop's rendered range inside its container so `mapArray`/`mapArrayAnchored`
 * (`./map-array.ts`) can reconcile only that range without disturbing
 * non-loop siblings. These lookups used to also back the now-removed
 * `reconcileElements`/`reconcileList` element-reconciler (slot unification
 * A4); they remain as the compiler-facing marker API.
 */

import {
  BF_CHILDREN_END_PREFIX, BF_CHILDREN_START_PREFIX, BF_LOOP_START, BF_LOOP_END,
  BF_SCOPE_COMMENT_END_PREFIX, BF_SCOPE_COMMENT_PREFIX, loopStartMarker, loopEndMarker,
} from '@barefootjs/shared'
import { commentsInScope } from './query.ts'

/** A scope declared around sibling nodes by a comment pair. */
const DECLARATION_STARTS = [BF_CHILDREN_START_PREFIX, BF_SCOPE_COMMENT_PREFIX]
const DECLARATION_ENDS = [BF_CHILDREN_END_PREFIX, BF_SCOPE_COMMENT_END_PREFIX]

/**
 * The scope declared around `children` whose content `node` is, or null when
 * the nearest declaration among its siblings is a component's own.
 */
function childrenOwner(node: Node): string | null {
  let closed = 0
  for (let prev = node.previousSibling; prev; prev = prev.previousSibling) {
    if (prev.nodeType !== Node.COMMENT_NODE) continue
    const value = (prev as Comment).data
    if (DECLARATION_ENDS.some(prefix => value.startsWith(prefix))) closed++
    else if (!DECLARATION_STARTS.some(prefix => value.startsWith(prefix))) continue
    else if (closed > 0) closed--
    else return value.startsWith(BF_CHILDREN_START_PREFIX) ? value.slice(BF_CHILDREN_START_PREFIX.length) : null
  }
  return null
}

/**
 * Find loop boundary comment markers in a container.
 *
 * `markerId` scopes the lookup to `<!--bf-loop:<id>-->` / `<!--bf-/loop:<id>-->`
 * so sibling loops under the same parent disambiguate (#1087). Ids are counted
 * per component, and a container can hold lists of several: `<id>|<scope>`
 * names the list that scope passed as `children`, and a plain id prefers a
 * list nobody passed. Without an id, accepts the legacy unscoped form too,
 * used by tests that build containers without compiler-emitted markers.
 */
export function findLoopMarkers(
  container: HTMLElement,
  markerId?: string,
): { start: Comment | null; end: Comment | null } {
  let start: Comment | null = null
  let end: Comment | null = null
  if (markerId) {
    const [id, owner = null] = markerId.split('|')
    const startVal = loopStartMarker(id)
    const endVal = loopEndMarker(id)
    const starts: Comment[] = []
    const ends: Comment[] = []
    for (let node = container.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== Node.COMMENT_NODE) continue
      const value = (node as Comment).nodeValue
      if (value === startVal) starts.push(node as Comment)
      else if (value === endVal) ends.push(node as Comment)
    }
    const pick = (found: Comment[]): Comment | null => {
      if (!owner && found.length < 2) return found[0] ?? null
      const own = found.filter(comment => childrenOwner(comment) === owner)
      return own.at(-1) ?? (owner ? null : found.at(-1)) ?? null
    }
    start = pick(starts)
    end = pick(ends)
  } else {
    const startPrefix = `${BF_LOOP_START}:`
    const endPrefix = `${BF_LOOP_END}:`
    for (let node = container.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== Node.COMMENT_NODE) continue
      const value = (node as Comment).nodeValue ?? ''
      if (!start && (value === BF_LOOP_START || value.startsWith(startPrefix))) {
        start = node as Comment
      } else if (!end && (value === BF_LOOP_END || value.startsWith(endPrefix))) {
        end = node as Comment
      }
    }
  }
  if (start && end) return { start, end }
  return { start: null, end: null }
}

/**
 * The elements a list passed as `children` to a child component sits in: the
 * parent of each of the list's start markers, wherever that component put
 * them. More than one when it shows its children in several places.
 * `markerId` is `<id>|<scope>`, as for `findLoopMarkers`.
 *
 * With `orChild`, the child's own element when it does not hold the list now:
 * a reactive list builds its rows there. Without it, none.
 *
 * Exported for use by compiler-generated hydration code.
 */
export function childListHosts(child: Element | null, markerId: string, orChild?: boolean): HTMLElement[] {
  if (!child) return []
  const [id, owner] = markerId.split('|')
  const start = loopStartMarker(id)
  const hosts = new Set<HTMLElement>()
  for (const comment of commentsInScope(child)) {
    if (comment.data === start && comment.parentElement && childrenOwner(comment) === owner) hosts.add(comment.parentElement)
  }
  if (!hosts.size && orChild) hosts.add(child as HTMLElement)
  return [...hosts]
}

/** Get all Element nodes between start and end comment markers. */
function getElementsBetweenMarkers(start: Comment, end: Comment): Element[] {
  const elements: Element[] = []
  let node: Node | null = start.nextSibling
  while (node && node !== end) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      elements.push(node as Element)
    }
    node = node.nextSibling
  }
  return elements
}

/**
 * Get loop children from a container, respecting bf-loop boundary markers.
 * When markers are present, returns only elements between them.
 * When absent, returns all children (backward compatible).
 * Exported for use by compiler-generated hydration code.
 */
export function getLoopChildren(container: HTMLElement, markerId?: string): HTMLElement[] {
  const { start: startMarker, end: endMarker } = findLoopMarkers(container, markerId)
  if (startMarker && endMarker) {
    return getElementsBetweenMarkers(startMarker, endMarker) as HTMLElement[]
  }
  return Array.from(container.children) as HTMLElement[]
}

/**
 * Like {@link getLoopChildren}, but returns every node between the loop
 * boundary markers — Comments (per-item `<!--bf-loop-i-->` markers) and
 * text included. The branch-clearing path needs to remove the per-item
 * marker comments alongside elements; otherwise stale markers would
 * accumulate when a branch swap forces mapArray to start over (#1212).
 */
export function getLoopNodes(container: HTMLElement, markerId?: string): Node[] {
  const { start: startMarker, end: endMarker } = findLoopMarkers(container, markerId)
  const nodes: Node[] = []
  if (startMarker && endMarker) {
    let node: Node | null = startMarker.nextSibling
    while (node && node !== endMarker) {
      nodes.push(node)
      node = node.nextSibling
    }
    return nodes
  }
  return Array.from(container.childNodes)
}
