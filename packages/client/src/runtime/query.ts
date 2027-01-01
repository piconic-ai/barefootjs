/**
 * BarefootJS - DOM Query Helpers
 *
 * Scope-aware DOM query utilities for compiler-generated ClientJS.
 * These helpers find elements within component scopes, respecting
 * nested scope boundaries and comment-based scopes.
 */

import { closedCommentScopeEnd, commentScopeProxy, commentScopeRegistry, emptyScopeEnd, getCommentScopeBoundary, parseCommentScope, relocatedDescendants, isInCommentScopeRange, isOwnedByScope, isScopeStandIn, type CommentScopeInfo } from './scope.ts'
import { hydratedScopes } from './hydration-state.ts'
import { laterRowRoots } from './row-roots.ts'
import { BF_SCOPE, BF_SLOT, BF_HOST, BF_AT, BF_COND, BF_LOOP_ITEM, BF_PARENT_OWNED_PREFIX, BF_SCOPE_COMMENT_PREFIX, BF_SCOPE_COMMENT_END_PREFIX, isSlotDerivedScopeId } from '@barefootjs/shared'

/** CSS attribute-value escape with a fallback for environments lacking CSS.escape. */
export const cssEscape: (s: string) => string =
  typeof CSS !== 'undefined' && (CSS as { escape?: (s: string) => string }).escape
    ? (s) => CSS.escape(s)
    : (s) => s.replace(/[\x00-\x1f\x7f"\\]/g, char =>
        char === '\0' ? '\uFFFD' : `\\${char.charCodeAt(0).toString(16)} `)

// --- helpers ---

/** Read bf-s attribute. Returns null when absent.
 *  Per #1249, bf-s is the bare addressable id — no stripping needed. */
function getScopeId(el: Element | null): string | null {
  return el?.getAttribute(BF_SCOPE) ?? null
}

/** Comments already processed by findScopeByComment. */
const initializedComments = new WeakSet<Comment>()

/**
 * Parse scope ID from a comment value like "bf-scope:Name_xxx|propsJson".
 * Strips the prefix and props JSON suffix.
 */
function parseCommentScopeId(value: string, prefix: string): string | null {
  if (!value.startsWith(prefix)) return null
  let id = value.slice(prefix.length)
  const pipeIdx = id.indexOf('|')
  if (pipeIdx >= 0) id = id.slice(0, pipeIdx)
  return id
}

// --- findScope ---

/**
 * Find component scope element for hydration.
 * Supports unique instance IDs (e.g., ComponentName_abc123).
 *
 * @param name - Component name prefix to search for
 * @param idx - Instance index (for multiple instances)
 * @param parent - Parent element or scope element to search within
 * @param comment - When true, fall back to comment-based scope search (fragment roots only)
 * @returns The scope element or null if not found
 */
export function findScope(
  name: string,
  idx: number,
  parent: Element | Document | null,
  comment?: boolean
): Element | null {
  const parentEl = parent as HTMLElement

  // Check comment scope registry first.
  // For fragment root components, the scope is identified by a comment marker,
  // not by the bf-s attribute on the proxy element.
  // This must be checked before the bf-s check to prevent the proxy element
  // from being incorrectly accepted and marked as hydrated,
  // which would block child component initialization via initChild.
  if (parentEl) {
    const commentInfo = commentScopeRegistry.get(parentEl)
    if (commentInfo && commentInfo.scopeId.startsWith(`${name}_`)) {
      return parentEl
    }
  }

  // Check if parent is the scope element itself.
  // Two cases:
  // 1. Scope ID starts with component name (e.g., "AddTodoForm_abc123")
  // 2. Scope ID is from parent component via initChild (e.g., "TodoApp_xyz_s5")
  //    — initChild already found the correct element, so trust it
  const scopeId = getScopeId(parentEl)
  if (scopeId) {
    if (
      scopeId.startsWith(`${name}_`) ||
      (isSlotDerivedScopeId(scopeId) && parent !== document)
    ) {
      hydratedScopes.add(parentEl)
      return parent as Element
    }
  }

  // Search for scope elements with prefix matching
  const searchRoot = parent || document
  const allScopes = Array.from(
    searchRoot.querySelectorAll(`[${BF_SCOPE}^="${name}_"]`)
  )
  const uninitializedScopes = allScopes.filter(
    s => !hydratedScopes.has(s)
  )
  const scope = uninitializedScopes[idx] || null

  if (scope) {
    hydratedScopes.add(scope)
    return scope
  }

  // Only fall back to comment-based search when explicitly flagged (fragment roots)
  if (comment) {
    return findScopeByComment(name, idx, searchRoot)
  }
  return null
}

/**
 * Find a scope element by walking comment nodes for bf-scope: markers.
 * Returns the first element sibling after the comment (or parent element).
 */
function findScopeByComment(
  name: string,
  idx: number,
  searchRoot: Element | Document
): Element | null {
  const prefix = BF_SCOPE_COMMENT_PREFIX
  const walker = document.createTreeWalker(
    searchRoot,
    NodeFilter.SHOW_COMMENT
  )
  let matchIdx = 0

  while (walker.nextNode()) {
    const comment = walker.currentNode as Comment
    const value = comment.nodeValue
    if (!value?.startsWith(prefix)) continue

    const scopeId = parseCommentScopeId(value, prefix)
    if (!scopeId?.startsWith(`${name}_`)) continue
    if (initializedComments.has(comment)) continue

    if (matchIdx === idx) {
      initializedComments.add(comment)

      const proxyEl = commentScopeProxy(comment)
      if (proxyEl) {
        commentScopeRegistry.set(proxyEl, { commentNode: comment, scopeId })
      }
      return proxyEl
    }
    matchIdx++
  }

  return null
}

// --- candidate enumeration ---

/**
 * Lazily enumerate DOM elements matching `selector` within a scope's DOM range.
 * Covers comment-range siblings (for fragment roots), regular descendants,
 * and fragment siblings. Portals are searched separately via findInPortals.
 *
 * This generator separates "where to search" from "how to filter",
 * allowing find() and findDirectChild() to share enumeration logic
 * while applying different acceptance criteria.
 */
function* candidatesInScope(scope: Element, selector: string): Generator<Element> {
  const commentInfo = commentScopeRegistry.get(scope)

  if (commentInfo) {
    // Comment-based scope: walk siblings in the comment range
    const boundary = getCommentScopeBoundary(commentInfo.commentNode)
    let node: Node | null = commentInfo.commentNode.nextSibling
    while (node && node !== boundary) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element
        if (el.matches?.(selector)) yield el
        yield* el.querySelectorAll(selector)
      }
      node = node.nextSibling
    }
    return
  }

  // Regular scope: descendants then fragment siblings
  yield* scope.querySelectorAll(selector)

  const scopeId = scope.getAttribute(BF_SCOPE)
  if (!scopeId) return
  const parent = scope.parentElement
  if (!parent) return
  const siblings = parent.querySelectorAll(`[${BF_SCOPE}="${scopeId}"]`)
  for (const sibling of siblings) {
    if (sibling === scope) continue
    if (sibling.matches?.(selector)) yield sibling
    yield* sibling.querySelectorAll(selector)
  }
}

// --- scope membership ---

/**
 * Check if a slot element belongs directly to a scope (not in a nested scope).
 * Returns true only if the element's nearest scope is exactly the given scope.
 * Elements inside nested child scopes (which have their own bf-s) return false.
 *
 * Only used for slot element searches (bf="sN" selectors) in regular scopes.
 * Child scope searches ($c) use findChildScope() which bypasses this check.
 * Comment scope filtering is handled inline in find().
 */
function belongsToScope(element: Element, scope: Element): boolean {
  // Elements with their own scope are component roots — never a slot match
  if (element.getAttribute(BF_SCOPE)) return false

  // Check if nearest scope matches
  const nearestScope = element.closest(`[${BF_SCOPE}]`)
  if (nearestScope !== scope) return false

  // A fragment-rooted child mounted between `element` and `scope` has no
  // `bf-s` element of its own (#2302) — `closest()` walks straight past it
  // to `scope`, so a slot search on `scope` can wrongly claim a descendant
  // that actually belongs to that nested child's comment scope. Reject it.
  return !isInsideNestedCommentScope(element, scope)
}

/**
 * True if some ancestor of `element` (strictly below `scope`) is a
 * top-level node of a fragment-rooted child's `<!--bf-scope:...-->` range —
 * i.e. `element` structurally belongs to a nested child component even
 * though that child has no `bf-s`-attributed element for `.closest()` to
 * stop at, and regardless of whether `commentScopeRegistry` has registered
 * it yet (a parent's own slot lookups can run before its child-scope
 * lookups register the child, #2302).
 */
function isInsideNestedCommentScope(element: Element, scope: Element): boolean {
  let current: Node = element
  while (current !== scope) {
    const parent: Node | null = current.parentNode
    if (!parent) return false
    if (isTopLevelCommentScopeNode(current)) return true
    current = parent
  }
  return false
}

/**
 * True if `element` sits inside a nested child component's own scope
 * boundary somewhere on the path up to `root` — a plain `[bf-s]` element
 * (a regular child component's root) or a fragment-rooted child's
 * comment-scope range mounted as a sibling along that path.
 *
 * Generalizes `isInsideNestedCommentScope` (which only catches the
 * comment-scope case) to also catch plain `bf-s` boundaries, for `qsa()`
 * — the loose, unfiltered sibling of `find()`'s `belongsToScope`-gated
 * search. Unlike `belongsToScope`, this walks up to `root` by object
 * identity rather than requiring `root` itself to carry `bf-s`: `qsa()`'s
 * roots include `insert()`'s whole-component branch scope (which does
 * carry `bf-s`) but also loop-item template clones (which normally don't),
 * so a `.closest('[bf-s]') === root` check can't be reused here.
 *
 * Without this, a slot number that happens to collide between a component
 * and a nested child mounted earlier in its DOM (compiler slot IDs are
 * assigned independently per component file, so collisions are expected)
 * makes `qsa()` return the child's element instead of the component's own.
 *
 * Deliberately does NOT reject `element` itself for carrying `bf-s`
 * (unlike `belongsToScope`'s own-scope check) — `qsa()` doubles as the
 * lookup for a nested child component's *own* scope root (e.g. compiled
 * `qsa(parentScope, '[bf-h="X"][bf-m="sN"], [bf-s$="_sN"]')` calls feeding
 * `initChild()`), and that target legitimately carries `bf-s`. Only an
 * *intermediate* `bf-s` between `element` and `root` — i.e. `element`
 * nested inside some other, unrelated child scope — disqualifies it.
 */
function isInsideNestedChildScope(element: Element, root: Element): boolean {
  let current: Node = element
  while (current !== root) {
    const parent: Node | null = current.parentNode
    if (!parent) return false
    if (parent !== root && parent.nodeType === Node.ELEMENT_NODE && (parent as Element).hasAttribute(BF_SCOPE)) {
      return true
    }
    if (isTopLevelCommentScopeNode(current)) return true
    current = parent
  }
  return false
}

/**
 * True if `node` falls inside a `<!--bf-scope:...-->` … `<!--bf-/scope:...-->`
 * range among its own siblings — i.e. `node` is (or is inside) a top-level
 * element of a fragment-rooted child mounted as `node`'s sibling. Single
 * left-to-right pass over the sibling list with a nesting depth counter, so
 * a nested child's own begin/end pair doesn't prematurely close an outer
 * one. Missing end markers (older SSR output) leave depth un-decremented,
 * matching `getCommentScopeBoundary`'s legacy end-of-parent fallback.
 */
function isTopLevelCommentScopeNode(node: Node): boolean {
  const parent = node.parentNode
  if (!parent) return false
  let depth = 0
  let sib: Node | null = parent.firstChild
  while (sib) {
    if (sib === node) return depth > 0
    if (sib.nodeType === Node.COMMENT_NODE) {
      const value = (sib as Comment).nodeValue ?? ''
      if (value.startsWith(BF_SCOPE_COMMENT_PREFIX)) depth++
      else if (value.startsWith(BF_SCOPE_COMMENT_END_PREFIX) && depth > 0) depth--
    }
    sib = sib.nextSibling
  }
  return false
}

/**
 * True when `candidate` (found somewhere in a comment-anchored scope's DOM
 * range via `candidatesInScope`) genuinely belongs to `scope` itself, as
 * opposed to some OTHER, nested child component's own scope range.
 *
 Used by `find()`. (`findCondTarget()` shared it until #4058 moved a
 * conditional's anchors onto `findOwnedCondNode`, which also covers
 * comments and loop-item ranges.) A prior version of this repo had this
 * exact three-line check duplicated, and only one of the two copies got the
 * `nearestScope === scope` fix below.
 *
 * Rules, in order:
 *  1. A top-level sibling of the comment (same parent as the comment
 *     itself) is always accepted — even if it carries `bf-s` (e.g. the
 *     proxy element).
 *  2. `nearestScope === scope` (unless it sits inside a nested comment
 *     scope): the candidate's nearest `[bf-s]` ancestor
 *     IS `scope` itself. This matters for a comment-scoped root whose sole
 *     child is itself a real, `[bf-s]`-addressable component (#3277): the
 *     proxy element registered in `commentScopeRegistry` then ALSO carries
 *     its own `bf-s` (the child's own scope id), so
 *     `candidate.closest('[bf-s]')` resolves to `scope` itself for any of
 *     that child's own slots. Without this rule those slots were
 *     misclassified as belonging to a foreign nested child scope and
 *     silently dropped — `$()`/`$t()` returned `null`, so the child's own
 *     event listeners and reactive bindings (e.g. `mapArrayLazy`) were
 *     never wired up. Mirrors `belongsToScope`'s `nearestScope !== scope`
 *     rule for the non-comment-scope path; a no-op here whenever `scope`
 *     carries no `bf-s` of its own (the common fragment-root shape), since
 *     `.closest()` can then never resolve to `scope`. A nested
 *     fragment-root child also resolves `.closest()` to this proxy, but
 *     `isInsideNestedCommentScope` preserves that child's boundary.
 *  3. No `[bf-s]` ancestor at all, or that ancestor sits OUTSIDE our own
 *     comment range (so it can't be one of our own nested children) —
 *     accept. `.closest()` alone can't otherwise tell "our own top-level
 *     sibling that happens to have bf-s" from "a genuinely nested foreign
 *     child scope" (#2302), so anything actually IN range and not `scope`
 *     itself is rejected as belonging to that nested child.
 */
function belongsToCommentScope(
  candidate: Element,
  scope: Element,
  commentInfo: CommentScopeInfo,
): boolean {
  if (candidate.parentElement === commentInfo.commentNode.parentElement) return true
  const nearestScope = candidate.closest(`[${BF_SCOPE}]`)
  return (
    !nearestScope ||
    (nearestScope === scope && !isInsideNestedCommentScope(candidate, scope)) ||
    !isInCommentScopeRange(nearestScope, commentInfo.commentNode)
  )
}

// --- find ---

/**
 * Find an element within a scope.
 * Enumerates candidates via candidatesInScope generator, then applies
 * context-specific filtering (scope-aware, ignoreScope, or comment-scope).
 * Portals are searched as a final fallback via findInPortals.
 *
 * @param scope - The scope element to search within
 * @param selector - CSS selector to match
 * @param ignoreScope - Skip scope boundary checks (for parent-owned ^-prefixed slots)
 * @returns The matching element or null
 */
export function find(
  scope: Element | null,
  selector: string,
  ignoreScope?: boolean
): Element | null {
  if (!scope) return null

  const commentInfo = commentScopeRegistry.get(scope)

  // Self-match: check scope element first (for non-comment scopes)
  if (!commentInfo && scope.matches?.(selector)) return scope

  // Enumerate candidates and apply filter
  for (const candidate of candidatesInScope(scope, selector)) {
    if (ignoreScope) return candidate
    if (commentInfo) {
      if (belongsToCommentScope(candidate, scope, commentInfo)) return candidate
    } else {
      if (belongsToScope(candidate, scope)) return candidate
    }
  }

  // Portal search (outside scope's DOM subtree)
  return findInPortals(scope, selector, ignoreScope)
}

// --- conditional anchors (insert.ts) ---

/**
 * Find a conditional's own target, the `bf-c="id"` element, within
 * `scope`'s content range (for `insert.ts`).
 *
 * `scope` is `insert()`'s `region.bindScope`: a component scope, a
 * comment-scope proxy (fragment-root component, #2312), the detached proxy
 * of a `<!--bf-loop-i:key-->` loop item (#1665), or a `mapArray` row's
 * cloned root, which is keyed by `data-key` and carries no `bf-s` of its own.
 * `find()`'s `belongsToScope` requires the candidate's nearest `[bf-s]` to be
 * exactly `scope`, which can never hold for that last shape (#2313's first
 * attempt, caught by `SocialThreadDemo`'s per-comment `editing` conditional),
 * so this uses the walk in `findOwnedCondNode` instead: ownership is decided
 * by what lies between the candidate and `scope`, not by `scope`'s own
 * attributes.
 */
export function findCondTarget(scope: Element, id: string): Element | null {
  return findCondNode(scope, id, node =>
    node.nodeType === Node.ELEMENT_NODE && (node as Element).getAttribute(BF_COND) === id,
  ) as Element | null
}

/**
 * Find a fragment conditional's `<!--bf-cond-start:id-->` marker within
 * `scope`'s content range, under the same ownership rule as
 * `findCondTarget`. For a fragment-root component's scope the range is the
 * proxy's comment-scope sibling range, so a conditional whose markers are a
 * top-level sibling of the proxy is found (piconic-ai/sora's
 * `ListSidebar`). Content relocated out of the scope (SSR-portal outlet
 * placement or a hydrate-time `createPortal`, #3059) is searched last; a
 * loop item's detached proxy has no relocated content of its own (its
 * registered scope id is the enclosing component's), so it is skipped there.
 */
export function findCondStart(scope: Element, id: string): Comment | null {
  const want = `bf-cond-start:${id}`
  const isMarker = (node: Node) => node.nodeType === Node.COMMENT_NODE && node.nodeValue === want
  const found = findCondNode(scope, id, isMarker)
  if (found) return found as Comment
  const info = commentScopeRegistry.get(scope)
  if (info?.commentNode.nodeValue?.startsWith(`${BF_LOOP_ITEM}:`)) return null
  const prune = !id.startsWith(BF_PARENT_OWNED_PREFIX)
  for (const el of relocatedDescendants(scope)) {
    // A relocated element carrying `bf-s` is a component's own root (a
    // self-owner portaled child, `bf-po` = its own id): a nested scope like
    // any other, so only a parent-owned id is looked for inside it. An
    // explicit portal wrapper (`bf-pi`, no `bf-s`) holds `scope`'s own content.
    if (prune && el.hasAttribute(BF_SCOPE)) continue
    const inPortal = findOwnedCondNode(el.firstChild, null, el, prune, isMarker)
    if (inPortal) return inPortal as Comment
  }
  return null
}

/**
 * The `<!--bf-cond-end:id-->` that closes `start`, among `start`'s later
 * siblings. A same-id pair between them belongs to someone else and is
 * stepped over: a fragment-root child's closed `<!--bf-scope-->` range is
 * skipped whole (the rule in `findOwnedCondNode`), and same-id start/end
 * markers are counted so an inner pair, e.g. in legacy markup whose child
 * range has no end marker, is not taken for this one's end (#4058).
 */
export function findCondEnd(start: Comment, id: string): Comment | null {
  const startValue = `bf-cond-start:${id}`
  const endValue = `bf-cond-end:${id}`
  let depth = 0
  for (let node: Node | null = start.nextSibling; node; node = node.nextSibling) {
    if (node.nodeType !== Node.COMMENT_NODE) continue
    const rangeEnd = closedCommentScopeEnd(node, null)
    if (rangeEnd) {
      node = rangeEnd
    } else if (node.nodeValue === startValue) {
      depth++
    } else if (node.nodeValue === endValue) {
      if (depth === 0) return node as Comment
      depth--
    }
  }
  return null
}

function findCondNode(scope: Element, id: string, match: (node: Node) => boolean): Node | null {
  // A parent-owned (`^`-prefixed) id is JSX children `scope`'s component
  // authored that physically lands inside the descendant components it was
  // forwarded to, so their scope boundaries say nothing about ownership —
  // the same carve-out as `find()`'s `ignoreScope`, `$t` and `claim-slots.ts`.
  const prune = !id.startsWith(BF_PARENT_OWNED_PREFIX)
  const info = commentScopeRegistry.get(scope)
  if (info) {
    return findOwnedCondNode(info.commentNode.nextSibling, getCommentScopeBoundary(info.commentNode), scope, prune, match)
  }
  const found = findOwnedCondNode(scope.firstChild, null, scope, prune, match)
  if (found) return found
  // A multi-root loop row: the conditional may sit inside a later root. A
  // conditional that IS a later root is left out: `mapArray` holds a row's
  // root nodes, so swapping one would break the next reorder of the list.
  for (const root of laterRowRoots(scope)) {
    if (prune && root.hasAttribute(BF_SCOPE)) continue
    const inRoot = findOwnedCondNode(root.firstChild, null, scope, prune, match)
    if (inRoot) return inRoot
  }
  return null
}

/**
 * The one ownership rule for a conditional's DOM anchors (#4058): walk the
 * sibling run `first` … `boundary` (exclusive; `null` = to the end of the
 * parent) and its subtrees in document order, and return the first node
 * `match` accepts, never entering a nested component's scope. Slot ids are
 * counted per component file, so a child rendered inside `scope` (a loop row
 * especially) can hold a conditional with the same id as `scope`'s own;
 * without this, its marker or element was taken for `scope`'s.
 *
 * A nested scope is an element carrying `bf-s` other than `root`, or a
 * fragment-root child's `<!--bf-scope:X-->` … `<!--bf-/scope:X-->` range
 * among siblings. A `bf-s` element is still a candidate itself, since a
 * branch's content can be a child component's root; only its subtree is
 * skipped. With `prune` false nothing is skipped.
 *
 * A `<!--bf-scope:X-->` with no matching end marker (older SSR output) does
 * not say where the child's range ends, so it is not skipped: its siblings
 * are searched as before #4058, rather than hiding every later conditional
 * of `scope`'s behind it.
 */
function findOwnedCondNode(
  first: Node | null,
  boundary: Node | null,
  root: Element,
  prune: boolean,
  match: (node: Node) => boolean,
): Node | null {
  const walk = { level: 0 }
  let node: Node | null = first === boundary ? null : first
  while (node) {
    const rangeEnd = prune ? closedCommentScopeEnd(node, walk.level === 0 ? boundary : null) : null
    if (rangeEnd) {
      node = rangeEnd
    } else if (match(node)) {
      return node
    } else if (node.firstChild && enterSubtree(node, root, prune)) {
      walk.level++
      node = node.firstChild
      continue
    }
    node = nextInWalk(node, walk, boundary)
  }
  return null
}

function enterSubtree(node: Node, root: Element, prune: boolean): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false
  return !prune || node === root || !(node as Element).hasAttribute(BF_SCOPE)
}

/** The node after `node` in the walk: its next sibling, else its parent's
 *  (going up a level), stopping at `boundary` on the top level. */
function nextInWalk(node: Node, walk: { level: number }, boundary: Node | null): Node | null {
  let current: Node = node
  while (walk.level > 0) {
    if (current.nextSibling) return current.nextSibling
    walk.level--
    current = current.parentNode!
  }
  const next = current.nextSibling
  return next === boundary ? null : next
}

/**
 * Search `scope`'s relocated descendants (SSR-portal outlet placement or a
 * hydrate-time `createPortal`, #3059) for `selector`. `ignoreScope` mirrors
 * `find()`'s own flag: skip the "not inside a nested child scope" ownership
 * check entirely for a `^`-prefixed parent-owned id (content `scope` itself
 * authored, which legitimately lands inside a descendant component's DOM).
 * Without `ignoreScope`, a match is accepted only when its nearest `bf-s`
 * ancestor is the relocated root itself — a self-owner-portaled component's
 * OWN root always carries `bf-s`, so requiring "no `bf-s` ancestor at all"
 * would reject every one of its own direct descendants; a match nested
 * inside some OTHER, further child scope (a real "nested component scope")
 * still correctly falls through.
 */
function findInPortals(scope: Element, selector: string, ignoreScope?: boolean): Element | null {
  for (const portal of relocatedDescendants(scope)) {
    if (portal.matches?.(selector)) return portal
    for (const match of portal.querySelectorAll(selector)) {
      if (ignoreScope) return match
      const nearestScope = match.closest(`[${BF_SCOPE}]`)
      if (!nearestScope || nearestScope === portal) return match
    }
  }
  return null
}

// --- shorthand finders ---

/** `qsa`'s miss on a multi-root row's first root: search the later roots. */
function qsaInLaterRowRoots(
  el: Element,
  selector: string,
  receiverSlotIds?: readonly string[],
  hostScopeId?: string | null,
): Element | null {
  for (const root of laterRowRoots(el)) {
    if (root.matches(selector)) return root
    // A later root that is a child component owns its own descendants.
    const hit = root.hasAttribute(BF_SCOPE) ? null : qsaFromRoot(root, selector, receiverSlotIds, hostScopeId)
    if (hit) return hit
  }
  return null
}

/**
 * Find an element matching a selector, checking the element itself first,
 * then its descendants. Unlike querySelector() which only searches descendants,
 * this also matches the root element.
 *
 * Descendant candidates that fall inside a nested child component's own
 * scope are skipped (`isInsideNestedChildScope`) — compiler slot IDs
 * (`bf="sN"`) are assigned independently per component file, so a slot
 * number can coincidentally collide between `el`'s own template and a
 * child component mounted somewhere inside it (#2316).
 *
 * Used by compiler-generated code for event binding and attribute updates
 * on loop items where the target may be the loop item's root element itself.
 */
export function qsa(
  el: Element | null,
  selector: string,
  receiverSlotIds?: readonly string[],
  hostScopeId?: string | null,
): Element | null {
  if (!el) return null

  // Comma-separated selectors are tried in priority order (left-to-right)
  // rather than relying on `querySelector`'s document-order semantics —
  // the compiler-emitted slot-child selector
  // `[bf-h="X"][bf-m="sN"], [bf-s$="_sN"]` resolves to the most specific
  // match (#1249).
  if (selector.includes(',')) {
    for (const clause of splitTopLevelCommas(selector)) {
      const c = clause.trim()
      if (!c) continue
      const hit = qsa(el, c, receiverSlotIds, hostScopeId)
      if (hit) return hit
    }
    return null
  }

  // #1220 cross-binding skip: bare slot-suffix lookups defer to
  // `qsaChildScope` so candidates whose bf-s already carries a deeper
  // `_sN_sN` path (synthesized child's nested scope) are skipped.
  if (SLOT_SUFFIX_SELECTOR.test(selector)) {
    return qsaChildScope(el, selector)
  }
  const commentInfo = commentScopeRegistry.get(el)
  // A comment scope's element that a conditional removed is not part of it.
  const hit = commentInfo && !el.parentNode ? null : qsaFromRoot(el, selector, receiverSlotIds, hostScopeId)
  if (hit) return hit
  // A comment-scope proxy (a fragment-root component's first element, or a
  // whole-item loop conditional's detached proxy) owns every top-level node
  // of its comment range, not only its own subtree. A conditional branch
  // that is a direct child of a Fragment root lands as a SIBLING of the
  // proxy, so a branch binding looked up from the proxy (a reactive
  // attribute's `qsa(__branchScope, '[bf="sN"]')`) has to search those
  // siblings too, or the binding is silently never wired.
  if (!commentInfo) return qsaInLaterRowRoots(el, selector, receiverSlotIds, hostScopeId)
  return qsaCommentRangeSiblings(el, commentInfo, selector, receiverSlotIds, hostScopeId ?? (commentInfo.scopeId || null))
}

/**
 * Search the top-level elements of a comment scope's range other than the
 * proxy `el` itself (`qsa` already searched it). A nested fragment-root
 * child's own `<!--bf-scope:-->` range is skipped. A top-level element
 * carrying its own `bf-s` (a child component's root) is never searched
 * into, and is matched as a whole under the same rule `qsaFromRoot` applies
 * to a child root among its descendants (`isChildRootSlotMarker`): a child
 * root's own `bf="sN"` marker never answers the parent's slot lookup.
 */
function qsaCommentRangeSiblings(
  el: Element,
  commentInfo: CommentScopeInfo,
  selector: string,
  receiverSlotIds: readonly string[] | undefined,
  hostScopeId: string | null,
): Element | null {
  for (const top of ownTopLevelElements(commentInfo.commentNode)) {
    if (top === el) continue
    if (top.hasAttribute(BF_SCOPE)) {
      if (top.matches(selector) && !isChildRootSlotMarker(top, el, selector)) return top
      continue
    }
    const hit = qsaFromRoot(top, selector, receiverSlotIds, hostScopeId)
    if (hit) return hit
  }
  return null
}

/**
 * The top-level elements of `commentNode`'s scope range, skipping every
 * nested `<!--bf-scope:-->` … `<!--bf-/scope:-->` range inside it (the same
 * depth walk as `isTopLevelCommentScopeNode`).
 */
function* ownTopLevelElements(commentNode: Comment): Generator<Element> {
  const boundary = getCommentScopeBoundary(commentNode)
  let depth = 0
  for (let node = commentNode.nextSibling; node && node !== boundary; node = node.nextSibling) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const value = (node as Comment).nodeValue ?? ''
      if (value.startsWith(BF_SCOPE_COMMENT_PREFIX)) depth++
      else if (value.startsWith(BF_SCOPE_COMMENT_END_PREFIX) && depth > 0) depth--
    } else if (depth === 0 && node.nodeType === Node.ELEMENT_NODE) {
      yield node as Element
    }
  }
}

/**
 * `qsa`'s search rooted at one element: `el` itself, then its descendants
 * outside nested child scopes, then a parent-owned slot forwarded through
 * receivers.
 */
function qsaFromRoot(
  el: Element,
  selector: string,
  receiverSlotIds: readonly string[] | undefined,
  hostScopeId: string | null | undefined,
): Element | null {
  if (el.matches(selector)) return el

  // Fast path: the overwhelmingly common case has no nested-child-scope
  // collision, so a single querySelector() (matching the old behavior)
  // resolves it without the cost of enumerating every match. Only fall
  // back to the full querySelectorAll() scan — needed to skip past a
  // rejected candidate to the next DOM-order match — when the first hit
  // actually turns out to belong to a nested child scope.
  const first = el.querySelector(selector)
  if (!first || !isForeignCandidate(first, el, selector)) return first
  for (const candidate of el.querySelectorAll(selector)) {
    if (candidate !== first && !isForeignCandidate(candidate, el, selector)) return candidate
  }
  // A parent-owned slot (`[bf="^sN"]`) is content `el` itself authored and
  // forwarded as a child component's `children`, so it legitimately renders
  // inside that child's scope (#3324). The compiler passes the slot ids of
  // the components `el`'s template forwards it into (`receiverSlotIds`).
  // A candidate is accepted only when EVERY scope between it and `el` is
  // one of those receivers: hosted by `el` and at a nominated slot. A scope
  // with any other host — a receiver's own internal component, another
  // component nested in `el` — may hold its own, independently authored
  // `^sN`, and the DOM cannot tell that from forwarded content, so such a
  // candidate is never taken.
  //
  // A loop row (#3695) is not itself the authoring scope: its root is a
  // plain element (no `bf-s`) or a child component's scope, while the
  // receivers nested inside it are hosted by the component whose template
  // holds the `.map()`. The compiler passes that component's scope id
  // (`hostScopeId`, its `__scopeId`) so the receivers are matched against
  // the real author rather than against the row root.
  if (receiverSlotIds && receiverSlotIds.length > 0 && PARENT_OWNED_SLOT_SELECTOR.test(selector)) {
    return findForwardedThroughReceivers(el, selector, receiverSlotIds, hostScopeId ?? el.getAttribute(BF_SCOPE))
  }
  return null
}

/**
 * True when a `selector` match under `root` belongs to some other scope:
 * it sits inside a nested child scope (`isInsideNestedChildScope`), or it is
 * a nested child component's own root matched by its own slot marker
 * (`isChildRootSlotMarker`).
 */
function isForeignCandidate(candidate: Element, root: Element, selector: string): boolean {
  return isInsideNestedChildScope(candidate, root) || isChildRootSlotMarker(candidate, root, selector)
}

/**
 * True when `candidate` is a child component's root (it carries its own
 * `bf-s`) and `selector` is a plain slot-marker lookup (`[bf="sN"]` or
 * `[bf="^sN"]`). That `bf` marker was written by the child's own template:
 * slot ids are assigned per component file, so it can equal the slot the
 * parent is looking for, and accepting it would bind the parent's binding
 * to the child's element. A child root is still found by the child-scope
 * selectors (`[bf-h="X"][bf-m="sN"]`, `[bf-s$="_sN"]`), and `root` itself
 * still self-matches (a component looking up its own root slot).
 */
function isChildRootSlotMarker(candidate: Element, root: Element, selector: string): boolean {
  return candidate !== root && candidate.hasAttribute(BF_SCOPE) && SLOT_MARKER_SELECTOR.test(selector)
}

/** The first `selector` match under `el` forwarded through receivers
 *  `hostScopeId` hosts (see `qsa`'s parent-owned slot branch). */
function findForwardedThroughReceivers(
  el: Element,
  selector: string,
  receiverSlotIds: readonly string[],
  hostScopeId: string | null,
): Element | null {
  if (!hostScopeId) return null
  for (const candidate of el.querySelectorAll(selector)) {
    if (isForwardedThroughReceivers(candidate, el, hostScopeId, receiverSlotIds)) return candidate
  }
  return null
}

/** True when every scope from `element` (itself included — a
 *  fragment-rooted receiver stamps its scope onto the forwarded element)
 *  up to `root` is a receiver `root` hosts at one of `receiverSlotIds`.
 *
 *  A comment-delimited (fragment-rooted) scope has no element to carry
 *  `bf-h`/`bf-m`, so it is matched by its scope id instead: a receiver
 *  `root` hosts at slot `sN` is named `${rootScopeId}_sN` — by SSR, and by
 *  `createComponent`'s `slot`-derived id on a client-built row — the same
 *  convention `findCommentChildScope` resolves a fragment-root child by.
 *  Any other comment scope (a receiver's own internal fragment root, a
 *  row's randomly named root) is never one (#3695 under `fragment-wrap`). */
function isForwardedThroughReceivers(
  element: Element,
  root: Element,
  rootScopeId: string,
  receiverSlotIds: readonly string[],
): boolean {
  for (let cur: Element | null = element; cur && cur !== root; cur = cur.parentElement) {
    if (cur.hasAttribute(BF_SCOPE)) {
      if (cur.getAttribute(BF_HOST) !== rootScopeId) return false
      if (!receiverSlotIds.includes(cur.getAttribute(BF_AT) ?? '')) return false
    }
    for (const scopeId of enclosingCommentScopeIds(cur)) {
      if (!receiverSlotIds.some(slotId => scopeId === `${rootScopeId}_${slotId}`)) return false
    }
  }
  return true
}

/**
 * Scope ids of every `<!--bf-scope:-->` range among `node`'s own siblings
 * that `node` sits inside — the backward twin of
 * `isTopLevelCommentScopeNode`'s depth walk, which answers only whether
 * there is one. More than one when a fragment root's first root is itself
 * a fragment-root child. Missing end markers leave a range open, as there.
 */
function enclosingCommentScopeIds(node: Node): string[] {
  const ids: string[] = []
  let closed = 0
  for (let sib: Node | null = node.previousSibling; sib; sib = sib.previousSibling) {
    if (sib.nodeType !== Node.COMMENT_NODE) continue
    const value = (sib as Comment).nodeValue ?? ''
    if (value.startsWith(BF_SCOPE_COMMENT_END_PREFIX)) {
      closed++
    } else if (value.startsWith(BF_SCOPE_COMMENT_PREFIX)) {
      if (closed > 0) closed--
      else ids.push(parseCommentScopeId(value, BF_SCOPE_COMMENT_PREFIX)!)
    }
  }
  return ids
}

/** Selector form `[bf="^sN"]` — a compiler slot lookup for a parent-owned
 *  element (see `$()`). */
/** Selector form `[bf="sN"]` / `[bf="^sN"]` — a compiler slot-marker
 *  lookup (see `$()`), as opposed to a child-scope lookup. */
const SLOT_MARKER_SELECTOR = new RegExp(`^\\[${BF_SLOT}="[^"]+"\\]$`)

const PARENT_OWNED_SLOT_SELECTOR = new RegExp(`^\\[${BF_SLOT}="\\${BF_PARENT_OWNED_PREFIX}[^"]+"\\]$`)

/** Split a CSS selector list on top-level commas, ignoring commas inside
 *  `[…]` attribute selectors or `(…)` pseudo-class arguments. */
function splitTopLevelCommas(selector: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < selector.length; i++) {
    const ch = selector.charCodeAt(i)
    if (ch === 0x5b /* [ */ || ch === 0x28 /* ( */) depth++
    else if (ch === 0x5d /* ] */ || ch === 0x29 /* ) */) depth--
    else if (ch === 0x2c /* , */ && depth === 0) {
      out.push(selector.slice(start, i))
      start = i + 1
    }
  }
  out.push(selector.slice(start))
  return out
}

/**
 * Selector form `[bf-s$="_sN"]` — emitted by the compiler for bare child-
 * component scope lookups. Used to gate the #1220 nested-slot skip so the
 * filter only fires for these compiled bf-s suffix lookups (not for
 * unrelated selectors that happen to match).
 */
const SLOT_SUFFIX_SELECTOR = /^\[bf-s\$="_s\d+"\]$/

/**
 * Recognises bf-s values whose final segment is a nested-slot path
 * (`…_sM_sN`). These show up when a synthesized component (e.g.
 * `BFInlineJsxCallback`) renders descendants whose own internal scope
 * happens to end in `_sN`, coincidentally matching a sibling slot's loose
 * suffix selector. The slot-suffix lookup helpers skip these so the wrong
 * `initChild` never fires (#1220).
 *
 * Why this is a safe filter: legitimate child shapes anchored on a
 * stateful intermediate parent (e.g. `Card_<rand>_<slot>`) have exactly
 * one trailing `_sN`. The two-segment shape only arises when a
 * stateless-only stack of intermediate components nests further, which
 * never happens by design — `_parentScopeId` is set only by `insert()`
 * (whose owning component carries client interactivity and therefore a
 * fresh `${name}_<rand>` scope) and by `render()` (top-level entry).
 */
const NESTED_SLOT_SUFFIX = /_s\d+_s\d+$/

/**
 * `querySelector` variant that skips #1220 cross-binding candidates: any
 * descendant whose bf-s already carries a deeper nested-slot path is
 * ignored. Falls back to the standalone match-or-descendant semantics
 * (mirrors `qsa`'s self-match) when no candidate qualifies.
 *
 * Compiler-generated static-array child-init code calls this in place of
 * a bare `containerVar.querySelector(...)` so the filter runs even on
 * paths that don't pass through `qsa` (#1220 review feedback).
 */
export function qsaChildScope(scope: Element, selector: string): Element | null {
  if (scope.matches(selector)) {
    const bfs = scope.getAttribute(BF_SCOPE) || ''
    if (!NESTED_SLOT_SUFFIX.test(bfs)) return scope
  }
  for (const candidate of scope.querySelectorAll(selector)) {
    const bfs = candidate.getAttribute(BF_SCOPE) || ''
    if (!NESTED_SLOT_SUFFIX.test(bfs)) return candidate
  }
  return null
}

/**
 * `querySelectorAll` variant with the same #1220 filter. Returns the
 * matching descendants in document order, with nested-slot collisions
 * dropped so the caller's `forEach((el, idx) => …)` pairs scope
 * elements with array items by position correctly.
 */
export function qsaChildScopes(scope: Element, selector: string): Element[] {
  const out: Element[] = []
  for (const candidate of scope.querySelectorAll(selector)) {
    const bfs = candidate.getAttribute(BF_SCOPE) || ''
    if (!NESTED_SLOT_SUFFIX.test(bfs)) out.push(candidate)
  }
  return out
}

/**
 * Every child scope mounted at slot `slotId` of the component whose scope id
 * is `hostScopeId`, below `container`, in document order (#3821). This is the
 * lookup a static array's row init zips with its array items.
 *
 * A row scope is found from either form it can take:
 *   - an element-rooted child: an element with `bf-h="<host>"` and
 *     `bf-m="<slot>"` (or, with neither attribute, one whose `bf-s` ends in
 *     `_<slot>`);
 *   - a fragment-rooted child: a `<!--bf-scope:<id>|h=<host>|m=<slot>…-->`
 *     comment (or, with no `h=`/`m=`, one whose `<id>` ends in `_<slot>`).
 *     It resolves to its proxy element (the first element after the
 *     comment, else the comment's parent), registered in
 *     `commentScopeRegistry` exactly as `findCommentChildScope` does for a
 *     single `$c()` lookup.
 *
 * `qsaChildScopes` takes an element selector, so it can never see the second
 * form: every fragment-rooted row of a static array went uninitialised and
 * its handlers never attached. Scopes whose id carries a nested-slot path
 * (`…_sM_sN`) are skipped, as there (#1220).
 */
export function childScopesBySlot(container: Element, hostScopeId: string | null, slotId: string): Element[] {
  return [...slotChildScopes(container, hostScopeId, slotId)]
}

/**
 * The first child scope at slot `slotId` of `hostScopeId` in `scope`, the
 * scope element itself included — `childScopesBySlot`'s single-row twin,
 * used where the row element is already known (a static array's nested
 * component init). Replaces `qsaChildScope`'s element selector there, which
 * missed a fragment-rooted component the same way (#3821).
 */
export function childScopeBySlot(scope: Element, hostScopeId: string | null, slotId: string): Element | null {
  if (isSlotElementScope(scope, hostScopeId, slotId)) return scope
  for (const el of slotChildScopes(scope, hostScopeId, slotId)) return el
  // A multi-root row's child may be, or sit inside, a later root.
  for (const root of laterRowRoots(scope)) {
    if (isSlotElementScope(root, hostScopeId, slotId)) return root
    for (const el of slotChildScopes(root, hostScopeId, slotId)) return el
  }
  return null
}

function isSlotElementScope(el: Element, hostScopeId: string | null, slotId: string): boolean {
  const bfs = el.getAttribute(BF_SCOPE) || ''
  if (NESTED_SLOT_SUFFIX.test(bfs)) return false
  // An element that names its host or slot is matched on them alone, as a
  // named comment scope is below: the `_<slot>` suffix fallback is for one
  // that names neither. Applied to a named one it would also take a row's
  // own child that merely shares the slot number (`Row_x_s0` hosted by
  // `Row_x`), and the row init would zip it with the next row's item.
  const host = el.getAttribute(BF_HOST)
  const mount = el.getAttribute(BF_AT)
  if (host !== null || mount !== null) return hostScopeId !== null && host === hostScopeId && mount === slotId
  return bfs.endsWith(`_${slotId}`)
}

function* slotChildScopes(container: Element, hostScopeId: string | null, slotId: string): Generator<Element> {
  const seen = new Set<Element>()
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element
      if (!seen.has(el) && isSlotElementScope(el, hostScopeId, slotId)) {
        seen.add(el)
        yield el
      }
      continue
    }
    const scope = parseCommentScope((node as Comment).nodeValue ?? '')
    if (!scope || NESTED_SLOT_SUFFIX.test(scope.id)) continue
    // A comment that names its host and slot is matched on them alone: the
    // `_<slot>` suffix fallback is for one that does not, and applied to a
    // named one it would also take a deeper child that merely shares the
    // slot number (`Row_x_s2` hosted by `Row_x`).
    const matches = scope.host !== null || scope.mount !== null
      ? hostScopeId !== null && scope.host === hostScopeId && scope.mount === slotId
      : scope.id.endsWith(`_${slotId}`)
    if (!matches) continue
    const proxyEl = commentScopeProxy(node as Comment)
    if (!proxyEl || seen.has(proxyEl)) continue
    seen.add(proxyEl)
    commentScopeRegistry.set(proxyEl, { commentNode: node as Comment, scopeId: scope.id })
    yield proxyEl
  }
}

/**
 * Find elements within a scope by slot IDs.
 * Used by compiler-generated code for regular slot element references.
 * Always returns an array — callers use destructuring.
 *
 * For parent-owned slots (^-prefixed IDs like '^s3'), searches all descendants
 * ignoring scope boundaries. This handles elements passed as children to child
 * components — they are owned by the parent but rendered inside the child's scope.
 */
export function $(scope: Element | null, ...ids: string[]): (Element | null)[] {
  return ids.map(id => {
    // Parent-owned slots (^-prefixed) search all descendants ignoring scope boundaries,
    // because the ^ prefix guarantees the element is owned by the calling scope.
    const ignoreScope = id.startsWith(BF_PARENT_OWNED_PREFIX)
    return find(scope, `[${BF_SLOT}="${id}"]`, ignoreScope || undefined)
  })
}

/**
 * Find child component scope elements by slot ID or component name.
 * - Slot ID (e.g., 's1'): uses suffix match [bf-s$="_s1"]
 * - Component name (e.g., 'Counter'): uses prefix match [bf-s^="Counter_"]
 * Always returns an array — callers use destructuring.
 */
export function $c(scope: Element | null, ...ids: string[]): (Element | null)[] {
  return ids.map(id => $cSingle(scope, id))
}

/**
 * Resolve a single child component scope by slot ID or component name.
 *
 * Two ID formats:
 *   - Slot ID ('s0', 's1', ...): Uses parent scope ID for precise suffix match.
 *     e.g., [bf-s$="Parent_abc_s3"] — matches "Parent_abc_s3" but NOT "Parent_abc_s4_s3".
 *   - Component name ('Counter'): Prefix match [bf-s^="Counter_"]. Unambiguous.
 *
 * Uses candidatesInScope directly (not find()) because child scope searches
 * don't need slot-level scope boundary checks — the CSS selector itself is
 * precise enough to identify the correct element.
 *
 * Dual-scope: A proxy element can host both a comment scope (fragment-root parent)
 * and a bf-s scope (proxied child). getDualScopeIds() returns both IDs so the
 * search tries each parent identity.
 */
function $cSingle(scope: Element | null, id: string): Element | null {
  if (!scope) return null
  // Strip ^ prefix defensively — component slot IDs should never have it,
  // but guard against compiler edge cases to avoid silent initialization failures.
  const cleanId = id.startsWith(BF_PARENT_OWNED_PREFIX) ? id.slice(1) : id

  // --- Component name path (unambiguous) ---
  if (!/^s\d/.test(cleanId)) {
    return findChildScope(scope, `[${BF_SCOPE}^="${cleanId}_"]`)
  }

  // --- Slot ID path: precise suffix match using parent scope ID ---
  const parentScopeIds = getDualScopeIds(scope)

  if (parentScopeIds.length > 0) {
    for (const parentId of parentScopeIds) {
      const result = findChildScope(scope, `[${BF_SCOPE}$="${parentId}_${cleanId}"]`)
      if (result) return result
    }
    // Precise match found nothing. Check if scope itself matches the short suffix
    // (fragment root / inlined component where scope IS the child).
    // An empty child has no element either, and is not this self-match.
    if (scope.matches?.(`[${BF_SCOPE}$="_${cleanId}"]`) && !leftCommentScope(scope)) {
      return findCommentChildScope(scope, parentScopeIds, cleanId, /* emptyOnly */ true) ?? scope
    }
    // Fragment-root child: no element carries the child's scope id — it is
    // declared by a bf-scope: comment instead (#2289).
    return findCommentChildScope(scope, parentScopeIds, cleanId)
  }

  // Fallback: no parent scope ID available — use short suffix match (best-effort)
  return findChildScope(scope, `[${BF_SCOPE}$="_${cleanId}"]`)
    ?? findCommentChildScope(scope, [], cleanId)
}

/**
 * Resolve a comment-anchored child scope (fragment-root child, #2289).
 *
 * A child component whose root is a JSX Fragment has no element carrying
 * `bf-s`/`bf-h`/`bf-m` — its scope is declared by a
 * `<!--bf-scope:<parentId>_<slotId>|h=...|m=...-->` comment. The element
 * selectors in `$cSingle` / `findSsrScopeBySlotIn` can never match it, so
 * without this fallback the parent's `initChild(...)` receives `null` and
 * the child is never initialized: every callback prop dies silently and
 * no reactive update ever reaches the child.
 *
 * Matches on the scope id embedded in the comment (`<parentId>_<slotId>`,
 * the same convention the element path's `[bf-s$="<parentId>_<slotId>"]`
 * selector relies on) rather than on the `|h=`/`|m=` segments — the scope
 * id is the first `|`-free token, so matching it cannot be confused by
 * props JSON that happens to contain `|h=`.
 *
 * On match, the proxy element (`commentScopeProxy`) is registered in
 * `commentScopeRegistry` so the child's own `$`/`$t` queries walk the
 * comment range — the same wiring `hydrateCommentScope` performs for
 * walker-owned root fragments.
 */
export function findCommentChildScope(
  scope: Element,
  parentIds: readonly string[],
  slotId: string,
  emptyOnly = false,
): Element | null {
  for (const comment of commentsInScope(scope)) {
    const id = parseCommentScopeId(comment.nodeValue ?? '', BF_SCOPE_COMMENT_PREFIX)
    if (!id) continue
    const matches = parentIds.length > 0
      ? parentIds.some(parentId => id === `${parentId}_${slotId}`)
      : id.endsWith(`_${slotId}`) && !NESTED_SLOT_SUFFIX.test(id)
    if (!matches || (emptyOnly && !emptyScopeEnd(comment))) continue

    const proxyEl = commentScopeProxy(comment)
    if (!proxyEl) return null
    commentScopeRegistry.set(proxyEl, { commentNode: comment, scopeId: id })
    return proxyEl
  }
  return null
}

/**
 * Enumerate comment nodes in a scope's DOM range: the comment-scope
 * sibling range for comment-anchored scopes, the element subtree
 * otherwise. Mirrors candidatesInScope's notion of "where the scope's
 * content lives", but yields comments instead of elements.
 *
 * Yields every comment, including those inside nested component scopes:
 * callers apply their own ownership rule (`claim-slots.ts`'s
 * `isOwnedByScope`; `findCommentChildScope` matches on the full scope id).
 * A conditional's markers are not searched here but with `findCondStart`,
 * which never enters a nested scope (#4058).
 */
export function* commentsInScope(scope: Element): Generator<Comment> {
  const commentInfo = commentScopeRegistry.get(scope)

  if (commentInfo) {
    const boundary = getCommentScopeBoundary(commentInfo.commentNode)
    let node: Node | null = commentInfo.commentNode.nextSibling
    while (node && node !== boundary) {
      if (node.nodeType === Node.COMMENT_NODE) {
        yield node as Comment
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        yield* commentsUnder(node as Element)
      }
      node = node.nextSibling
    }
  } else {
    yield* commentsUnder(scope)
  }

  // Relocated content (SSR-portal outlet placement or a hydrate-time
  // `createPortal`, #3059): a caller only pulls this far once the in-range
  // walk above found nothing more to give it, so the common, non-relocated
  // case never reaches this line.
  for (const el of relocatedDescendants(scope)) yield* commentsUnder(el)
}

function* commentsUnder(root: Element): Generator<Comment> {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  while (walker.nextNode()) {
    yield walker.currentNode as Comment
  }
}

/**
 * Whether `el` is a comment scope's proxy that a conditional has since taken
 * out of the DOM. The scope is still where its comments are, so its child is
 * looked for there, not in the removed element.
 */
function leftCommentScope(el: Element): boolean {
  const info = commentScopeRegistry.get(el)
  return !!info && !el.parentNode && !!info.commentNode.parentNode && !isScopeStandIn(el)
}

/**
 * Find a child scope element using candidatesInScope + portal search.
 * Unlike find(), this accepts any matching candidate without slot-level
 * scope boundary checks — the selector is assumed to be precise enough.
 */
function findChildScope(scope: Element, selector: string): Element | null {
  // Check scope itself (handles self-match for fragment root / inlined components)
  if (scope.matches?.(selector) && !leftCommentScope(scope)) return scope

  for (const candidate of candidatesInScope(scope, selector)) {
    return candidate
  }

  // Portal search: `relocatedDescendants` (scope.ts, #3059) finds a
  // self-owner-portaled child by its `bf-h` (its `bf-po` is self-
  // referential — see `logicalHost`'s doc comment — so a `bf-po`-only
  // search could never match it), an explicit `<Portal>` wrapper by its
  // `bf-po`, and either shape transitively through further forwarding.
  // `ignoreScope: true` — this function's contract is that `selector` is
  // already precise enough to identify the correct element.
  return findInPortals(scope, selector, /* ignoreScope */ true)
}

/**
 * Get all possible parent scope IDs for child resolution.
 *
 * Dual-registered elements (comment scope proxy + bf-s attribute) host children
 * from two components: the fragment-root component (comment scope) and the
 * proxied child component (bf-s). Both IDs are returned so $cSingle can try each.
 *
 * Returns deduplicated array of scope IDs, comment scope first (most common case).
 */
function getDualScopeIds(scope: Element | null): string[] {
  if (!scope) return []

  const bfScopeId = getScopeId(scope)

  const commentInfo = commentScopeRegistry.get(scope)
  const commentScopeId = commentInfo?.scopeId ?? null

  if (commentScopeId && bfScopeId && commentScopeId !== bfScopeId) {
    return [commentScopeId, bfScopeId]
  }

  const id = commentScopeId ?? bfScopeId
  return id ? [id] : []
}

// --- $t: text node finder via comment markers ---

/**
 * Find Text nodes for reactive text expressions marked by comment nodes.
 * Expects marker format: <!--bf:sX-->text<!--/-->
 * Always returns an array — callers use destructuring.
 *
 * Uses a single TreeWalker pass to find all markers at once,
 * with early exit when all are found.
 */
export function $t(scope: Element | null, ...ids: string[]): (Text | null)[] {
  const results: (Text | null)[] = new Array(ids.length).fill(null)
  if (!scope) return results

  const commentInfo = commentScopeRegistry.get(scope)
  const searchRoot: Node = commentInfo ? (commentInfo.commentNode.parentNode ?? scope) : scope

  // Ownership is checked for every root, a loop row with no `bf-s` included
  // (#4067): slot ids are counted per component, so a child rendered in the
  // row can hold a marker with the row's own id, earlier in document order.
  // `isOwnedByScope` is the same rule `claim-slots.ts` applies.

  // Build marker → index map for O(1) lookup during walk
  const markerMap = new Map<string, { index: number; isParentOwned: boolean }>()
  for (let i = 0; i < ids.length; i++) {
    markerMap.set(`bf:${ids[i]}`, {
      index: i,
      isParentOwned: ids[i].startsWith(BF_PARENT_OWNED_PREFIX),
    })
  }

  let remaining = ids.length
  const walker = document.createTreeWalker(searchRoot, NodeFilter.SHOW_COMMENT)
  while (walker.nextNode() && remaining > 0) {
    const comment = walker.currentNode as Comment
    const entry = markerMap.get(comment.nodeValue ?? '')
    if (!entry || results[entry.index] !== null) continue

    if (!entry.isParentOwned && !isOwnedByScope(comment, scope)) {
      continue
    }
    results[entry.index] = textNodeAfterComment(comment)
    remaining--
  }

  // Relocated content (SSR-portal outlet placement or a hydrate-time
  // `createPortal`, #3059): any still-unresolved id gets one more pass over
  // `scope`'s relocated descendants — but only a PARENT-OWNED (`^`-prefixed)
  // id can legitimately live there; a non-parent-owned id unresolved by the
  // in-range walk was never going to pass `isOwnedByScope` either, so
  // skip it here too rather than pay for a walk that can't help it.
  if (remaining > 0) {
    for (const el of relocatedDescendants(scope)) {
      if (remaining === 0) break
      const portalWalker = document.createTreeWalker(el, NodeFilter.SHOW_COMMENT)
      while (portalWalker.nextNode() && remaining > 0) {
        const comment = portalWalker.currentNode as Comment
        const entry = markerMap.get(comment.nodeValue ?? '')
        if (!entry || results[entry.index] !== null || !entry.isParentOwned) continue
        results[entry.index] = textNodeAfterComment(comment)
        remaining--
      }
    }
  }
  return results
}

/**
 * Get or create the Text node immediately after a comment marker.
 *
 * Exported as `tAfter` for compiler-generated hoisted-loop codegen (#2143):
 * when a loop row's text-marker position is known at compile time as a
 * child-index path, the compiler resolves the `<!--bf:sN-->` Comment node
 * directly (skipping `$t`'s TreeWalker scan) and calls this to get the
 * same create-if-absent Text node `$t` would have returned.
 */
export function textNodeAfterComment(comment: Comment): Text {
  const next = comment.nextSibling
  if (next?.nodeType === Node.TEXT_NODE) {
    return next as Text
  }
  // No text node exists (empty initial value) — create one
  const textNode = document.createTextNode('')
  comment.parentNode?.insertBefore(textNode, comment.nextSibling)
  return textNode
}

export { textNodeAfterComment as tAfter }

