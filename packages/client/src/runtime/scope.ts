/**
 * BarefootJS - Comment Scope Registry
 *
 * Registry for elements that serve as scope proxies for comment-based scopes.
 * Maps an element to its comment node and the sibling range boundary.
 */

import { BF_SCOPE, BF_SCOPE_COMMENT_PREFIX, BF_SCOPE_COMMENT_END_PREFIX, BF_LOOP_ITEM, BF_LOOP_START, BF_LOOP_END, BF_COND, BF_HOST, BF_AT, BF_PORTAL_OWNER } from '@barefootjs/shared'

/**
 * Information about a comment-based scope.
 */
export interface CommentScopeInfo {
  commentNode: Comment
  scopeId: string
}

/**
 * Registry mapping elements to their comment scope info.
 */
export const commentScopeRegistry = new WeakMap<Element, CommentScopeInfo>()

// --- empty scopes (spec/compiler.md "Empty scopes") ---

/** The comment data that says "this component renders nothing". */
const EMPTY_ROOT = 'bf-empty'

/** The same, as the markup a CSR template returns. */
export const EMPTY_ROOT_MARKUP = `<!--${EMPTY_ROOT}-->`

/** A start comment, with the element claimed for it. */
type ScopeComment = Comment & { __bfE?: Element }

/** The tag of the detached element standing in for a comment scope. */
const STAND_IN_TAG = 'bf-empty'

/**
 * The end comment of an empty scope: a `bf-scope:` pair that says it rendered
 * nothing with its own `<!--bf-empty-->`, and holds nothing else but
 * whitespace and other empty pairs (a wrapper's child). Null for any other
 * node. A pair without the sentinel is never empty: a fragment root whose
 * children the server moved to a portal outlet holds nothing either, and it
 * rendered.
 */
export function emptyScopeEnd(start: Node): Comment | null {
  if (start.nodeType !== Node.COMMENT_NODE) return null
  const parsed = parseCommentScope((start as Comment).data)
  if (!parsed) return null
  let own = false
  for (let node = start.nextSibling; node; node = node.nextSibling) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const { data } = node as Comment
      if (data === EMPTY_ROOT) own = true
      else if (data === BF_SCOPE_COMMENT_END_PREFIX + parsed.id) return own ? (node as Comment) : null
      else if (!(node = emptyScopeEnd(node)!)) break
    } else if (node.nodeType !== Node.TEXT_NODE || node.textContent!.trim()) {
      break
    }
  }
  return null
}

/**
 * Whether rendered markup says the component renders nothing: the sentinel,
 * or only empty scope pairs (of children that rendered nothing). An empty
 * string or a bare pair is not. Only markup that opens like one is parsed, as
 * the inside of a pair that says nothing itself.
 */
export function isNothingMarkup(html: string): boolean {
  const trimmed = html.trim()
  if (!/^<!--bf-(empty-|scope:)/.test(trimmed)) return false
  const template = document.createElement('template')
  template.innerHTML = `<!--bf-scope:_--><!--bf-empty-->${trimmed}<!--bf-/scope:_-->`
  return emptyScopeEnd(template.content.firstChild!) === template.content.lastChild
}

/**
 * The end comment of a loop row's scope pair when the row can be other than
 * one element over its lifetime, so it is moved and removed as its whole
 * range: the pair holds no element or several, text or a nested scope pair,
 * or a conditional, a loop or a reactive slot at its own level. Null for a
 * row that is its one element, and for any other node.
 */
export function rangeRowEnd(start: Node): Comment | null {
  const end = closedCommentScopeEnd(start, null) as Comment | null
  if (!end) return null
  let elements = 0
  for (let node = start.nextSibling!; node !== end; node = node.nextSibling!) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if ((node as Element).hasAttribute(BF_COND)) return end
      elements++
    } else if (node.nodeType === Node.COMMENT_NODE) {
      const { data } = node as Comment
      // `bf:` opens a reactive slot.
      if (data.startsWith('bf-cond-start:') || data.startsWith(BF_LOOP_START) || data.startsWith('bf:') ||
        data.startsWith(BF_SCOPE_COMMENT_PREFIX)) return end
    } else if (node.textContent!.trim()) {
      return end
    }
  }
  return elements === 1 ? null : end
}

/**
 * The scope element of a range row: the first element it holds when it is
 * mounted or hydrated, kept as that even once a conditional removes it, so
 * the row's context and queries stay with it. A row holding no element gets
 * a stand-in. Its child scopes are claimed the same way: an empty child would
 * otherwise borrow the next row's element. One walk of the row; a pair is
 * claimed where it closes, so the outer of two sharing an element wins.
 */
export function claimRowScope(start: Comment, end: Comment): Element {
  const open: OpenScope[] = [{ start, first: null }]
  for (let node = start.nextSibling; node && node !== end; node = node.nextSibling) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      // A pair that has its element already gave it to every pair around it.
      for (let i = open.length - 1; i >= 0 && !open[i].first; i--) open[i].first = node as Element
    } else if (node.nodeType === Node.COMMENT_NODE) {
      claimNested(open, node as Comment)
    }
  }
  return claimScope(open[0])
}

/** A scope pair still open in `claimRowScope`'s walk. */
type OpenScope = { start: Comment; first: Element | null }

/** Open the child pair `comment` starts, or claim the one it closes. */
function claimNested(open: OpenScope[], comment: Comment): void {
  const { data } = comment
  if (data.startsWith(BF_SCOPE_COMMENT_PREFIX)) {
    open.push({ start: comment, first: null })
  } else if (data.startsWith(BF_SCOPE_COMMENT_END_PREFIX)) {
    const id = data.slice(BF_SCOPE_COMMENT_END_PREFIX.length)
    let i = open.length - 1
    while (i > 0 && parseCommentScope(open[i].start.data)!.id !== id) i--
    // A start with no end of its own inside this pair is left unclaimed.
    if (i > 0) claimScope(open.splice(i)[0])
  }
}

function claimScope({ start, first }: OpenScope): Element {
  if (!first) return scopeStandIn(start)
  ;(start as ScopeComment).__bfE = first
  commentScopeRegistry.set(first, { commentNode: start, scopeId: parseCommentScope(start.data)!.id })
  return first
}

/** The attribute a row element's key was recognised under, per element. */
const rowKeyAttrs = new WeakMap<Element, string>()

/**
 * Note which elements of a range row carry the row's own key, so a branch
 * comparison can tell it from a `data-key` the markup means.
 */
export function markRowKey(start: Comment, end: Comment, attr: string, key: string): void {
  for (let node = start.nextSibling; node && node !== end; node = node.nextSibling) {
    if (node.nodeType === Node.ELEMENT_NODE && (node as Element).getAttribute(attr) === key) {
      rowKeyAttrs.set(node as Element, attr)
    }
  }
}

/** The attribute holding the row key on `el`, if `markRowKey` saw it there. */
export function rowKeyAttrOf(el: Element): string | undefined {
  return rowKeyAttrs.get(el)
}

/**
 * The detached element standing in for a comment scope no element can
 * identify, the same on every lookup, carrying the comment's `bf-h` / `bf-m`
 * slot identity.
 */
export function scopeStandIn(comment: Comment): Element {
  let proxy = (comment as ScopeComment).__bfE
  if (!proxy) {
    const { id, host, mount } = parseCommentScope(comment.data)!
    proxy = (comment as ScopeComment).__bfE = document.createElement(STAND_IN_TAG)
    if (host) proxy.setAttribute(BF_HOST, host)
    if (mount) proxy.setAttribute(BF_AT, mount)
    commentScopeRegistry.set(proxy, { commentNode: comment, scopeId: id })
  }
  return proxy
}

/**
 * Whether the siblings `first` … `end` (exclusive) hold a conditional and no
 * element but the conditional's own (the shape of a `return null` guard), so
 * a scope pair around them can be left with no element.
 */
export function isConditionalContent(first: Node | null, end: Node | null): boolean {
  let conditional = false
  for (let node = first; node && node !== end; node = node.nextSibling) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (!(node as Element).hasAttribute(BF_COND)) return false
      conditional = true
    } else if (node.nodeType === Node.COMMENT_NODE && (node as Comment).data.startsWith('bf-cond-start:')) {
      conditional = true
    }
  }
  return conditional
}

/** Whether `node` starts a closed scope pair around conditional content only. */
function isConditionalPair(node: Node): boolean {
  const end = closedCommentScopeEnd(node, null)
  return !!end && isConditionalContent(node.nextSibling, end)
}

/** Whether parsed markup is one child's pair around conditional content: what `return <Guarded/>` renders. */
export function wrapsConditionalChild(parsed: Node): boolean {
  return !!parsed.firstChild && isConditionalPair(parsed.firstChild)
}

/**
 * The scope a component hands its own root child. A wrapper (`return <Child/>`)
 * shares its one element with the child, but a conditional child may have
 * none, so the child is given its own pair's stand-in.
 */
export function wrappedChildScope(scope: Element): Element {
  const info = commentScopeRegistry.get(scope)
  const child = info?.commentNode.nextSibling
  if (!child || child.nodeType !== Node.COMMENT_NODE) return scope
  if (parseCommentScope((child as Comment).data)?.host !== info.scopeId || !isConditionalPair(child)) return scope
  // A list row claims the wrapper and the child together; they part here.
  if ((child as ScopeComment).__bfE === scope) (child as ScopeComment).__bfE = undefined
  return commentScopeProxy(child as Comment)!
}

/**
 * Run a wrapper's root child while the element they share names the child's
 * own pair, when it has one. The element is registered for the wrapper, and a
 * child that is a wrapper itself would read that scope as its own.
 */
export function withWrappedChildScope(scope: Element, init: () => void): void {
  const outer = commentScopeRegistry.get(scope)
  const comment = outer?.commentNode.nextSibling
  const child = comment?.nodeType === Node.COMMENT_NODE ? parseCommentScope((comment as Comment).data) : null
  if (!outer || !child || child.host !== outer.scopeId) return init()
  commentScopeRegistry.set(scope, { commentNode: comment as Comment, scopeId: child.id })
  try {
    init()
  } finally {
    commentScopeRegistry.set(scope, outer)
  }
}

/**
 * The element a comment scope is addressed by: the one claimed for it (a
 * stand-in or a range row's element), else the first element after its start
 * comment, else the comment's parent. A conditional scope gets a stand-in
 * too: its element comes and goes.
 * An empty scope has no element of its own, and borrowing a sibling or the
 * parent would hand it another component's identity, so it gets a stand-in.
 */
export function commentScopeProxy(comment: Comment): Element | null {
  const made = (comment as ScopeComment).__bfE
  if (made) return made
  if (emptyScopeEnd(comment) || isConditionalPair(comment)) return scopeStandIn(comment)
  return comment.nextElementSibling ?? comment.parentElement
}

/** The proxy `commentScopeProxy` already made for this comment, if any. */
export function emptyProxyOf(comment: Comment): Element | undefined {
  return (comment as ScopeComment).__bfE
}

/** Whether `el` is a comment scope's stand-in, so is never in the DOM. */
export function isScopeStandIn(el: Element): boolean {
  return el.localName === STAND_IN_TAG
}

/**
 * Get the scope ID for an element from the comment scope registry.
 * Used by createPortal to resolve scope IDs for comment-based scopes.
 */
export function getPortalScopeId(element: Element): string | null {
  const info = commentScopeRegistry.get(element)
  return info?.scopeId ?? null
}

/**
 * Find the `<!--bf-scope:ID-->` (or `bf-scope:ID|props`) comment for a
 * scope id, searching the whole document. Shared by `resolveScopeElement`
 * and `findInScope` below — both need this same lookup, then do
 * different things with the hit.
 */
function findScopeComment(scopeId: string): Comment | null {
  const prefix = BF_SCOPE_COMMENT_PREFIX + scopeId
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT)
  let node: Comment | null
  while ((node = walker.nextNode() as Comment | null)) {
    const value = node.nodeValue ?? ''
    if (value === prefix || value.startsWith(`${prefix}|`)) return node
  }
  return null
}

/**
 * Resolve the DOM element standing in for a scope id, whether that scope
 * is element-based (`bf-s="<id>"`) or comment-based (a fragment root, or
 * a root-is-a-child-call wrapper, #2649) — the shape a `bf-h` value can
 * legally name either way.
 *
 * A comment scope has no element of its own to carry the id, so a bare
 * `[bf-s="<id>"]` lookup silently returns null for it. Every caller that
 * jumps to a `bf-h`/`bf-po` target by id (`useContext`'s DOM-ancestor
 * walk, `findSiblingSlot`) needs that case too, or it falls through to
 * an UNSCOPED, page-wide search — reintroducing exactly the cross-
 * instance-leak bug class those jumps exist to prevent (measured: a
 * ContextMenu on a reference page stacking several demo instances, each
 * `<ContextMenuBasicDemo>`-style wrapper a single child-component call
 * and therefore comment-scoped, resolved every instance's trigger to
 * the page's FIRST context-menu-trigger once bf-h lookup silently failed
 * and the caller fell back to `document.body.querySelector(...)`).
 *
 * Returns the exact element `hydrateCommentScope` (hydrate.ts) registers
 * in `commentScopeRegistry` for the comment case — the comment's own next
 * element sibling, or its parent when it has none — recomputed by the
 * same rule against the live DOM, so identity-keyed lookups against that
 * registry still hit.
 */
export function resolveScopeElement(scopeId: string): Element | null {
  const direct = document.querySelector(`[${BF_SCOPE}="${scopeId}"]`)
  if (direct) return direct

  const comment = findScopeComment(scopeId)
  return comment ? commentScopeProxy(comment) : null
}

/**
 * Find a descendant of a scope id matching `selector` — a PLAIN, unfiltered
 * match (self or `querySelector`), comment-scope aware.
 *
 * Deliberately NOT `find()` (query.ts): `find()`'s `candidatesInScope`/
 * `belongsToScope` exist to resolve the COMPILER's own declared slot
 * children, and reject a candidate that carries its own `bf-s` — correct
 * there (it means the candidate belongs to a nested child scope, not this
 * one's own template), but wrong for this caller's question, which is
 * just "does an element matching this selector live in this scope's
 * content, however deep, even if it's itself a separately-scoped
 * component?" (e.g. `<ContextMenuTrigger>`, itself a scoped child, living
 * beside `<ContextMenuContent>` under the same `<ContextMenu>` scope) —
 * `find()` rejects exactly that shape and silently returns null.
 *
 * The comment-scope case additionally can't stop at one element: a
 * fragment-root/root-is-a-child-call scope's content may be SEVERAL
 * top-level sibling nodes in the comment's range, not just the one
 * `resolveScopeElement` returns as a representative proxy.
 */
export function findInScope(scopeId: string, selector: string): Element | null {
  const direct = document.querySelector(`[${BF_SCOPE}="${scopeId}"]`)
  if (direct) return direct.matches(selector) ? direct : direct.querySelector(selector)

  const comment = findScopeComment(scopeId)
  if (!comment) return null

  const boundary = getCommentScopeBoundary(comment)
  let node: Node | null = comment.nextSibling
  while (node && node !== boundary) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element
      if (el.matches(selector)) return el
      const found = el.querySelector(selector)
      if (found) return found
    }
    node = node.nextSibling
  }
  return null
}

/**
 * Resolve the scope id a component's OWN init body should use for
 * `[bf-h="<id>"]`/`[bf-s$="_<slot>"]` child lookups (#2910).
 *
 * A comment-scoped component (a fragment root wrapped in
 * `<!--bf-scope:-->`, or a root that is itself a single child-component
 * call, #2649) is mounted on a PROXY element that also carries its own
 * `bf-s` attribute — but that attribute names the proxy's host/parent
 * scope, not this component's. Reading it as `__scopeId` makes every
 * child selector this component builds search for children stamped with
 * the WRONG id (the compiled child rows carry `bf-h="<comment scope id>"`,
 * never the proxy's `bf-s`), so none of them match and the component's
 * `.map()`-produced children silently never initialise.
 *
 * `hydrateCommentScope`, `findCommentChildScope`, and every CSR-materialize
 * path through `createComponent` (a bare top-level mount, AND a nested/
 * slotted mount via `upsertChild`/`upsertChildItem`) register the proxy in
 * `commentScopeRegistry` before running this component's init, so
 * preferring that registration over the raw attribute gives the component
 * its own id in every case; an element-scoped component (never registered
 * here) falls through to the attribute unchanged.
 */
export function ownScopeId(element: Element): string | null {
  return commentScopeRegistry.get(element)?.scopeId ?? element.getAttribute(BF_SCOPE)
}

/**
 * True if `element` sits within a comment-based scope's sibling range — the
 * comment node itself to the next `bf-scope:`/end-marker comment (or the
 * end of the parent's children). Exported for `query.ts`'s
 * `belongsToCommentScope()` (behind `find()`), which needs this same check
 * against a comment it already holds, not a registered scope element —
 * `isWithinScope` below is the scope-element-keyed sibling.
 */
export function isInCommentScopeRange(element: Node, commentNode: Comment): boolean {
  const boundary = getCommentScopeBoundary(commentNode)
  let node: Node | null = commentNode.nextSibling
  while (node && node !== boundary) {
    if (node === element || (node.nodeType === Node.ELEMENT_NODE && (node as Element).contains(element))) {
      return true
    }
    node = node.nextSibling
  }
  return false
}

/**
 * True when `node` (a slot marker comment, typically) belongs to `root`'s own
 * scope rather than to a nested child component's: no element carrying its
 * own `bf-s` sits between `node` and `root`'s boundary (#3122, #3134), and
 * neither `node` nor any ancestor below the boundary lies in a fragment-root
 * child's closed `<!--bf-scope:X-->` … `<!--bf-/scope:X-->` range among its
 * siblings (#4067). Such a child has no `bf-s` element, so only its sibling
 * comments say where it is. An unclosed range (older SSR output) does not say
 * where the child ends and is not skipped, the rule `findOwnedCondNode`
 * (`query.ts`) applies to a conditional's anchors.
 *
 * The boundary is `root` itself for a node inside `root`. A comment-scoped
 * root registered in `commentScopeRegistry` also owns its comment's sibling
 * range, so a node outside `root` but inside that range is checked against
 * the range's parent instead; a node outside both is never owned. Checking
 * each candidate against its own boundary is what keeps a dual-purpose root
 * (registered as an ancestor's comment-scope proxy while carrying its own
 * `bf-s`) from claiming a same-numbered marker inside a nested child.
 *
 * The one ownership rule for `claim-slots.ts`'s `findOwnedMarker` and
 * `query.ts`'s `$t`.
 */
export function isOwnedByScope(node: Node, root: Element): boolean {
  let boundary: Node | null = root
  // At the boundary's own level a comment-scoped root owns only its range,
  // which starts after its own anchor (never taken for a nested child's).
  // The boundary is the anchor's parent NODE: during a bare
  // `createComponent()` mount `init` runs while the range still sits in a
  // DocumentFragment, which has no parent element.
  let range: { first: Node | null; end: Node | null } | null = null
  if (!root.contains(node)) {
    const info = commentScopeRegistry.get(root)
    if (!info || !isInCommentScopeRange(node, info.commentNode)) return false
    boundary = info.commentNode.parentNode
    range = { first: info.commentNode.nextSibling, end: getCommentScopeBoundary(info.commentNode) }
  }
  for (let current: Node = node; current !== boundary; ) {
    const parent: Node | null = current.parentNode
    if (!parent) return true
    const top = range !== null && parent === boundary
    if (isInClosedCommentScopeRange(current, top ? range!.first : parent.firstChild, top ? range!.end : null)) {
      return false
    }
    if (parent !== boundary && (parent as Element).hasAttribute?.(BF_SCOPE)) return false
    current = parent
  }
  return true
}

/**
 * True if `node`, one of the siblings `first` … `end` (exclusive; `null` = to
 * the end of the parent), lies inside a closed `<!--bf-scope:X-->` …
 * `<!--bf-/scope:X-->` range among them. A range nested in another is part of
 * the outer one; an unclosed start is passed over.
 */
function isInClosedCommentScopeRange(node: Node, first: Node | null, end: Node | null): boolean {
  let rangeEnd: Node | null = null
  for (let sib = first; sib && sib !== end; sib = sib.nextSibling) {
    if (sib === node) return rangeEnd !== null
    if (rangeEnd === null) rangeEnd = closedCommentScopeEnd(sib, end)
    else if (sib === rangeEnd) rangeEnd = null
  }
  return false
}

/**
 * For a `<!--bf-scope:X|…-->` comment, its matching `<!--bf-/scope:X-->`
 * among later siblings (before `boundary`); `null` for any other node, or
 * when the range is unclosed.
 */
export function closedCommentScopeEnd(node: Node, boundary: Node | null): Node | null {
  if (node.nodeType !== Node.COMMENT_NODE) return null
  const value = node.nodeValue ?? ''
  if (!value.startsWith(BF_SCOPE_COMMENT_PREFIX)) return null
  const rest = value.slice(BF_SCOPE_COMMENT_PREFIX.length)
  const pipeIdx = rest.indexOf('|')
  const endValue = BF_SCOPE_COMMENT_END_PREFIX + (pipeIdx >= 0 ? rest.slice(0, pipeIdx) : rest)
  for (let sib = node.nextSibling; sib && sib !== boundary; sib = sib.nextSibling) {
    if (sib.nodeType === Node.COMMENT_NODE && sib.nodeValue === endValue) return sib
  }
  return null
}

/**
 * True if `el` physically sits inside `scope`'s own DOM range: its subtree
 * for an element scope, or the registered comment's sibling range for a
 * comment-anchored scope. Used by `relocatedDescendants` to tell a
 * genuinely relocated element (SSR-portal outlet placement, or a
 * hydrate-time `createPortal` that already ran) apart from one that merely
 * carries `bf-h`/`bf-po` pointing at `scope` while still sitting in its
 * normal SSR position (an adapter with no portal outlet, or a client
 * portal that hasn't run yet).
 */
function isWithinScope(scope: Element, el: Element): boolean {
  if (scope === el) return true
  const info = commentScopeRegistry.get(scope)
  return info ? isInCommentScopeRange(el, info.commentNode) : scope.contains(el)
}

/**
 * The scope element a relocated element `el` logically hangs off: its
 * `bf-h` (the host it was upserted from — by the (bf-h, bf-m) slot-identity
 * invariant this is never `el` itself) when set, else a non-self `bf-po`
 * (an explicit `<Portal>` wrapper, which has no `bf-h` of its own, or a
 * self-owner-stamped component root whose `bf-po` happens to equal a TRUE
 * ancestor rather than itself — doesn't occur in any shipped shape today,
 * but the check costs nothing to keep). `null` when neither attribute
 * points anywhere but `el`.
 *
 * The ONE child-to-host hop in the runtime: `useContext` (`context.ts`)
 * calls this directly for its own DOM-ancestor walk, and
 * `relocatedDescendants` below uses it in the opposite (host-to-child)
 * direction to find its own relocated descendants. bf-h is tried before
 * bf-po (rather than the other way around) because it's the stronger
 * invariant — never self-referential by construction — so for the shape
 * that actually has both attributes (a self-owner component root, whose
 * `bf-po` IS self-referential) bf-h alone is already the right answer,
 * with no need to try `bf-po` and discover it's useless first.
 */
export function logicalHost(el: Element): Element | null {
  // A conditional scope's stand-in is where its comments are, so an ancestor
  // there that provides a context is found, as from the element it holds.
  const at = isScopeStandIn(el) ? commentScopeRegistry.get(el)!.commentNode : null
  if (at?.parentElement && isConditionalPair(at)) return at.parentElement
  const own = ownScopeId(el)
  const hostId = el.getAttribute(BF_HOST)
  const ownerId = el.getAttribute(BF_PORTAL_OWNER)
  const id = hostId && hostId !== own ? hostId : ownerId && ownerId !== own ? ownerId : null
  const host = id ? resolveScopeElement(id) : null
  if (host && host !== el) return host
  // A detached proxy has no `parentElement`: continue from where its comments sit.
  return isScopeStandIn(el) ? commentScopeRegistry.get(el)!.commentNode.parentElement : null
}

/**
 * Elements that physically render OUTSIDE `scope`'s own DOM range but still
 * logically belong to it. The SSR-portal-outlet placement (#3059) and
 * `createPortal`'s hydrate-time relocation both move a scope's own children
 * out from under it, breaking every consumer that finds "this scope's
 * content" by walking its literal subtree — `commentsInScope`, `find`'s
 * portal fallback, `$t`, `findSsrScopeBySlotIn`. This generator is the
 * physical complement of those subtree walks: elements reachable from
 * `scope` by (bf-h, bf-po) but NOT already inside its own range. Every
 * consumer here returns on first match and only pulls from this generator
 * AFTER its own in-range search already failed, so the common,
 * non-relocated path never runs this body at all.
 *
 * Two passes:
 *  1. Direct hop — an element whose `bf-h` names `scope` outright (a
 *     self-owner-portaled child component, whose own root carries `bf-s`
 *     and therefore stamps `bf-po` to ITS OWN id, never `scope`'s — see
 *     `logicalHost`'s doc comment), or an explicit `<Portal>` wrapper
 *     (`bf-pi`, no `bf-s`) whose `bf-po` names `scope` directly.
 *  2. Transitive — only walked once the direct hop is exhausted. Covers
 *     multi-hop forwarding: a component that itself forwards `children`
 *     into a portaled grandchild (e.g. `CommandDialog` forwarding into
 *     `DialogContent`) — the candidate's own host chain (`logicalHost`,
 *     followed repeatedly) eventually lands inside `scope`. Bounded at 16
 *     hops so malformed/cyclic markup can't loop forever; every real
 *     forwarding chain in this codebase is at most two or three deep.
 *
 * Does NOT bridge content forwarded through more than one authoring layer,
 * looped or not: a component that itself forwards `children` into a
 * component it did not author further down (e.g. `Select` > `SelectContent`
 * > `SelectItem`, all three called directly in one caller's own JSX) stamps
 * every one of them with the OUTERMOST author's `bf-h`, never an
 * intermediate wrapper's — so seeded from `Select`'s own scope, this
 * scope-to-descendant graph walk can never reach `SelectItem` at all (wrong
 * host entirely, not a matching bug). `__bfParent` compounds this for a
 * `.map()` row specifically: it is the ENCLOSING component's own instance
 * id, computed once for the whole loop rather than once per row
 * (`hono-adapter.ts`), so every row's copies of a forwarded chain like this
 * one carry the IDENTICAL (bf-h, bf-m) pair too. `findSsrScopeBySlotIn`
 * (slot-resolver.ts) works around both at once for its own DISCOVERY
 * question ("which physical element is this row's own child at this slot")
 * by searching each relocated candidate's own subtree, not just the
 * candidate itself, with a `hydratedScopes`-order tiebreak for the looped
 * case (#3115) — this generator's answer to "what is reachable FROM
 * `scope`" stays structurally unable to answer the multi-hop-forwarding
 * question the same way, since `scope` here is never the `bf-h` these
 * elements actually carry.
 */
export function* relocatedDescendants(scope: Element): Generator<Element> {
  const id = ownScopeId(scope)
  if (!id) return

  const seen = new Set<Element>()
  for (const el of document.querySelectorAll(
    `[${BF_HOST}="${id}"][${BF_PORTAL_OWNER}], [${BF_PORTAL_OWNER}="${id}"]`
  )) {
    if (isWithinScope(scope, el)) continue
    seen.add(el)
    yield el
  }

  for (const el of document.querySelectorAll(`[${BF_PORTAL_OWNER}]`)) {
    if (seen.has(el) || isWithinScope(scope, el)) continue
    let cur: Element | null = el
    for (let hops = 0; hops < 16 && cur; hops++) {
      cur = logicalHost(cur)
      if (cur && isWithinScope(scope, cur)) {
        yield el
        break
      }
    }
  }
}

/**
 * Find the end boundary for a comment-based scope.
 *
 * The boundary depends on the anchor's kind:
 *  - `bf-scope:` anchor (fragment-root component): boundary is this scope's
 *    own `bf-/scope:<scopeId>` end marker when present (#2289). Without one
 *    (SSR HTML from an adapter runtime predating the end marker), fall back
 *    to the next `bf-scope:` comment or the end of the parent's children —
 *    the historical heuristic, which over-extends the range past the
 *    fragment's real last root.
 *  - `bf-loop-i:<key>` anchor (loop item, #1665): boundary is the next
 *    loop-item anchor (`bf-loop-i:*`) or the loop end marker (`bf-/loop:*`),
 *    so one item's range never bleeds into the next item or past the loop.
 */
export function getCommentScopeBoundary(commentNode: Comment): Node | null {
  const anchorValue = commentNode.nodeValue ?? ''
  const isLoopItem = anchorValue.startsWith(`${BF_LOOP_ITEM}:`)

  // Exact end-marker value for a scope anchor: `bf-/scope:<scopeId>`. The
  // scope id is the `|`-free head of the anchor value, so a nested child
  // scope's markers (different id) never terminate this range.
  let endValue: string | null = null
  if (!isLoopItem && anchorValue.startsWith(BF_SCOPE_COMMENT_PREFIX)) {
    const rest = anchorValue.slice(BF_SCOPE_COMMENT_PREFIX.length)
    const pipeIdx = rest.indexOf('|')
    endValue = BF_SCOPE_COMMENT_END_PREFIX + (pipeIdx >= 0 ? rest.slice(0, pipeIdx) : rest)
  }

  let legacyBoundary: Node | null = null
  let node: Node | null = commentNode.nextSibling
  while (node) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const value = (node as Comment).nodeValue ?? ''
      if (isLoopItem) {
        if (value.startsWith(`${BF_LOOP_ITEM}:`) || value.startsWith(`${BF_LOOP_END}:`)) {
          return node
        }
      } else if (endValue && value === endValue) {
        return node
      } else if (value.startsWith(BF_SCOPE_COMMENT_PREFIX)) {
        // Historically the range ended at the next scope comment. When this
        // anchor can have an end marker, keep scanning: the comment seen
        // here may belong to a nested child scope inside the range, not to
        // a sibling that terminates it.
        if (!endValue) return node
        if (!legacyBoundary) legacyBoundary = node
      }
    }
    node = node.nextSibling
  }
  return legacyBoundary // null → end of parent's children
}

/** A `<!--bf-scope:…-->` start comment, split into its parts. */
export interface ParsedCommentScope {
  id: string
  /** The host scope of a child (`h=`); null for a root. */
  host: string | null
  /** The slot of a child (`m=`); null for a root. */
  mount: string | null
  /** The props JSON text, `''` when the comment carries none. */
  props: string
}

/**
 * Split a `<!--bf-scope:<id>|h=<host>|m=<slot>|<props>-->` start comment into
 * its scope id, slot identity and props JSON. The `h=`/`m=` segments come
 * right after the id, before any props JSON, so reading segments in order
 * until one is not `h=`/`m=` never looks inside the JSON: a prop value that
 * holds `|h=` is data, not a host segment. Null for any other comment.
 */
export function parseCommentScope(value: string): ParsedCommentScope | null {
  if (!value.startsWith(BF_SCOPE_COMMENT_PREFIX)) return null
  const segments = value.slice(BF_SCOPE_COMMENT_PREFIX.length).split('|')
  let host: string | null = null
  let mount: string | null = null
  let i = 1
  for (; i < segments.length; i++) {
    const seg = segments[i]
    if (seg.startsWith('h=') && host === null) host = seg.slice(2)
    else if (seg.startsWith('m=') && mount === null) mount = seg.slice(2)
    else break
  }
  return { id: segments[0], host, mount, props: segments.slice(i).join('|') }
}
