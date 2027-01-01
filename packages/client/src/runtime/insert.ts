/**
 * BarefootJS - Conditional Insert
 *
 * Handle conditional DOM updates using branch configurations.
 * SolidJS-inspired replacement for legacy cond() that properly
 * handles event binding for both branches.
 */

import { createEffect, createRoot } from '@barefootjs/client/reactive'
import { find, findCondTarget, findCondStart, findCondEnd } from './query.ts'
import { setParentScopeId, parseHTML, withAdoptableRoots } from './component.ts'
import { commentScopeRegistry, rowKeyAttrOf } from './scope.ts'
import { evalTemplateFn } from './template.ts'
import { absentValueSlots } from './branch-slot.ts'
import { BF_COND, BF_SCOPE, BF_LOOP_ITEM, BF_ROOT, BF_HOST } from '@barefootjs/shared'

/**
 * Resolved search context for an `insert()` call (#1665).
 *
 * `anchor === null` is the legacy element-scope path: every DOM read goes
 * through the component scope element exactly as before. When `insert()` is
 * given a `<!--bf-loop-i:<key>-->` anchor instead, the conditional is a
 * whole loop item with no wrapper element, so all reads are confined to that
 * item's sibling range — letting every item reuse the same conditional slot
 * id without colliding.
 */
interface CondRegion {
  /** The loop-item anchor comment, or `null` for element scopes. */
  anchor: Comment | null
  /** Element handed to `find()`/`$`/`$t`/`bindEvents`. For loop items this
   *  is a detached proxy registered in `commentScopeRegistry`, so the shared
   *  query machinery walks the item's range via the comment-scope branch. */
  bindScope: Element
  /** Parent component scope id for `setParentScopeId()` / `renderChild`. */
  parentScopeId: string | null
}

function makeRegion(scope: Element | Comment, id: string): CondRegion {
  if (scope.nodeType === Node.COMMENT_NODE) {
    const anchor = scope as Comment
    const parentEl = anchor.parentElement
    const componentScope = parentEl?.closest(`[${BF_SCOPE}]`) ?? null
    const parentScopeId = componentScope?.getAttribute(BF_SCOPE) ?? null
    // Detached proxy: candidatesInScope() keys off the registered comment
    // node (not the proxy's DOM position), so the proxy need not be mounted.
    const proxyEl = document.createElement('bf-loop-item')
    commentScopeRegistry.set(proxyEl, { commentNode: anchor, scopeId: parentScopeId ?? '' })
    return { anchor, bindScope: proxyEl, parentScopeId }
  }
  const el = scope as Element
  const parentScopeId = hostScopeId(el, id)
  return { anchor: null, bindScope: el, parentScopeId }
}

/**
 * The scope id that hosts the children of conditional `id` on element `el`.
 *
 * A fragment-root component's scope is a comment-scope proxy (its first
 * top-level element), which carries no `bf-s` of its own. A branch's
 * `renderChild()` must then stamp the comment scope's id as the child's
 * host, as the SSR markup does, or the child gets a fresh random id and
 * the branch's `$c()` lookup never finds it.
 *
 * The proxy can also be a child component's own root, with that child's
 * `bf-s`. The element then stands for two scopes, told apart by where the
 * conditional is: inside the element it is the child's own, outside it (a
 * sibling in the comment range, possibly the element's own branch) it is the
 * comment scope's.
 */
function hostScopeId(el: Element, id: string): string | null {
  const own = el.getAttribute(BF_SCOPE)
  const comment = commentScopeRegistry.get(el)
  if (!comment) return own
  if (own === null) return comment.scopeId
  const at = findCondStart(el, id) ?? findCondTarget(el, id)
  return at && !el.contains(at) ? comment.scopeId : own
}

/**
 * Resolve the DOM element that actually hosts an element-scoped loop-row
 * conditional's branch content (#2705). A nested `mapArray` inside the
 * branch's `bindEvents` needs a container to search for its own loop
 * markers, but has no `bf="<slot>"` marker to query when the conditional
 * sits inside a wrapper element the container-slot collector never visits
 * (`collectInnerLoops`'s branch walk only sees elements INSIDE the
 * branch's own IR subtree — a wrapper enclosing the conditional from the
 * outside, e.g. `<article>{cond && items.map(...)}</article>`, is never
 * one of them, so `containerSlotId` comes back `null`).
 *
 * The one DOM anchor available in that case is the conditional's own
 * `<!--bf-cond-start:id-->` marker: whatever element that marker's parent
 * is, is where `insert()` keeps the branch's content — adopted from SSR or
 * freshly spliced by `updateFragmentConditional`, either way the marker
 * stays put as one of the range's boundaries. Falls back to `scope` itself
 * when no such marker is found (an element-conditional branch with no
 * comment markers, or a conditional with no wrapper at all — `scope` IS
 * the right container in that shape too) — never throws.
 */
export function findCondContainer(scope: Element, id: string): Element {
  return findCondStart(scope, id)?.parentElement ?? scope
}

/**
 * Result returned by a branch's `template()` when the template captures
 * live DOM nodes via `__bfSlot` (#1213). `html` carries the marker-bearing
 * HTML string; `slots[N]` is the actual `Node` referenced by the
 * `<!--bf-slot:N-->` placeholder at the same index.
 */
export interface BranchTemplateResult {
  html: string
  slots: Node[]
}

/**
 * Branch configuration for conditional rendering.
 * Contains template and event binding functions for each branch.
 */
export interface BranchConfig {
  /**
   * HTML template function for this branch. Returns either a plain HTML
   * string (legacy) or a `{ html, slots }` pair for templates that
   * captured live `Node` values via `__bfSlot`.
   *
   * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   *  INVARIANT — TEMPLATES RUN WITH REACTIVITY UNTRACKED.
   * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   *
   * Every call site goes through `evalBranchTemplate()` in this file,
   * which routes the invocation through `evalTemplateFn()` (#3235). Signal
   * reads inside the template are therefore NOT registered as effect
   * dependencies. With no owner active yet (the top-level `render()` entry
   * point, before `init()` has created one), the call also gets a throwaway
   * owner, so a signal-creating call the compiler inlined into the template
   * is disposed before the call returns instead of leaking with no owner to
   * release it. With a real owner already active — the common case, since
   * `insert()` itself always runs inside one — anything the call creates
   * (including a live child mounted via `renderNode`-style JSX, whose
   * `initFn` runs synchronously as part of producing this branch's result)
   * is owned by that ambient owner and released on its normal schedule, not
   * torn down the instant this call returns (`evalTemplateFn`'s docstring,
   * `runtime/template.ts`).
   *
   * Consequences for authors of new branch shapes:
   *
   *  - `template()` must produce a function of state-at-call-time only.
   *    Any reactive portion of the rendered fragment is wired up
   *    afterwards by `bindEvents()` (events + per-binding effects) and
   *    `__bfSlot` (live-Node splicing for slot-captured signals).
   *
   *  - A template such as `() => signalA() ? '<a>' : '<b>'` is a BUG:
   *    later changes to `signalA` will not re-evaluate the template,
   *    because the read was performed without tracking. Branch
   *    selection belongs in the `conditionFn` argument of `insert()`,
   *    not inside the template body.
   */
  template: () => string | BranchTemplateResult

  /**
   * Bind events and reactive effects to elements within the branch.
   * Called both during hydration (for SSR elements) and after DOM swaps.
   * @param scope - The scope element to search within for event targets
   * @returns Optional cleanup function, called when the branch is deactivated.
   *          Used to dispose reactive effects scoped to this branch.
   */
  bindEvents: (scope: Element, opts?: { isFirstRun?: boolean }) => (() => void) | void
}

const EMPTY_SLOTS: Node[] = []

function normalizeTemplate(value: string | BranchTemplateResult): BranchTemplateResult {
  return typeof value === 'string' ? { html: value, slots: EMPTY_SLOTS } : value
}

/**
 * Single chokepoint for every `branch.template()` call in this module —
 * routes the invocation through `evalTemplateFn()` so the contract on
 * `BranchConfig.template` cannot be locally bypassed.
 *
 * Reads inside the template would otherwise be attributed to whatever
 * effect is the active Listener when `insert()` runs, causing duplicate
 * inner constructs (notably duplicate `mapArray` instances) when an
 * outer effect re-runs and re-invokes `insert()`. `evalTemplateFn` also
 * gives the call a throwaway owner when none is active yet (#3235), so a
 * signal-creating call the compiler inlined into the template is torn down
 * immediately rather than leaking outside any owner — but leaves an
 * already-active owner alone, so a live child mounted during this call
 * (e.g. a `renderNode` callback) stays owned by it instead of being
 * disposed the instant this call returns (#3254 review finding).
 *
 * New `template()` call sites: route through here, never call directly.
 */
/**
 * Whether `el` is an independent root the server rendered: an instance that
 * initializes on its own (spec/scope-ids.md "Ownership across units").
 */
function isIndependentRoot(el: Element): boolean {
  return el.hasAttribute(BF_ROOT) && !el.hasAttribute(BF_HOST) && el.hasAttribute(BF_SCOPE)
}

/** The independent roots among `nodes`, outermost first, in document order. */
function independentRootsIn(nodes: Iterable<Node>): Element[] {
  const roots: Element[] = []
  const collect = (el: Element): void => {
    if (isIndependentRoot(el)) {
      roots.push(el)
      return
    }
    for (const child of Array.from(el.children)) collect(child)
  }
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE) collect(node as Element)
  }
  return roots
}

/** The siblings from after `start` up to `end`: the content of a fragment conditional. */
function* siblingsBetween(start: Comment, end: Comment | null): Iterable<Node> {
  for (let node = start.nextSibling; node && node !== end; node = node.nextSibling) yield node
}

/**
 * What a conditional's first pass evaluated to, how many of its `slots` are
 * server nodes it adopted, and whether it read a value it does not hold.
 */
type FirstPass = BranchTemplateResult & { adopted: number; absent: boolean }

/**
 * Evaluate a conditional's branch for the first hydration pass. The pass may
 * rebuild the content the server rendered. A child the server rendered as an
 * independent root is no part of what the host builds: the node the server
 * rendered is kept (moved, never cloned), so it is initialized once, from its
 * own payload, and keeps the identity the walker saw. Which call it belongs to
 * is the one it was written at (`bf-call`), never a guess from its name.
 *
 * `existing` is the conditional's server element; a fragment conditional has
 * none and is found by its markers.
 */
function evalFirstPassBranch(
  scope: Element,
  id: string,
  branch: BranchConfig,
  isFragmentCond: boolean,
  existing: Element | null
): FirstPass {
  const start = isFragmentCond ? findCondStart(scope, id) : null
  const served = start
    ? siblingsBetween(start, findCondEnd(start, id))
    : existing && !isFragmentCond ? Array.from(existing.children) : []
  const roots = independentRootsIn(served)
  const { value, taken } = roots.length === 0
    ? { value: evalBranchTemplate(branch), taken: [] }
    : withAdoptableRoots(roots, () => evalBranchTemplate(branch))
  const absent = absentValueSlots.has(value.slots)
  if (taken.length === 0) return { ...value, adopted: 0, absent }
  const offset = value.slots.length
  return {
    absent,
    html: value.html.replace(/<!--bf-adopt:(\d+)-->/g, (_, n) => `<!--bf-slot:${offset + Number(n)}-->`),
    slots: [...value.slots, ...taken],
    adopted: taken.length,
  }
}

function evalBranchTemplate(branch: BranchConfig): BranchTemplateResult {
  return evalTemplateFn(() => normalizeTemplate(branch.template()))
}

/**
 * Single chokepoint for every `branch.bindEvents()` call in this module.
 *
 * `bindEvents()`'s own return value only captures cleanup the *compiler*
 * knew to enumerate (reactive attrs, text effects, nested loops/conditionals
 * — see `emitArmBody` in the compiler). It can't capture disposers created
 * by opaque user code the compiler never parses, most notably `createEffect()`
 * called from inside a `ref` callback (#2927): `createEffect()` returns
 * `void`, so there is nothing for the compiler to collect in the first
 * place, and the `ref` callback body is carried as unparsed source text.
 *
 * Wrapping the call in `createRoot()` closes that gap structurally instead:
 * whatever reactive primitives run during `bindEvents()` (tracked or not,
 * enumerated by the compiler or not) become children of this activation's
 * root, exactly like `mapArray()` gives each row its own root. Disposing
 * the root when the branch deactivates disposes all of them, without the
 * compiler needing to know what they were.
 */
function activateBranch(
  branch: BranchConfig,
  scope: Element,
  isFirstRun: boolean
): () => void {
  let cleanup: (() => void) | void
  const disposeRoot = createRoot((dispose) => {
    cleanup = branch.bindEvents(scope, { isFirstRun })
    return dispose
  })
  return () => {
    if (typeof cleanup === 'function') cleanup()
    disposeRoot()
  }
}

/**
 * Handle conditional DOM updates using branch configurations.
 *
 * Key behaviors:
 * - First run (hydration): Reuse SSR element, call branch.bindEvents() for current branch
 * - Condition change: Create new element from template, call branch.bindEvents()
 *
 * @param scope - Component scope element
 * @param id - Conditional slot ID (e.g., 's0')
 * @param conditionFn - Function that returns current condition value
 * @param whenTrue - Branch config for when condition is true
 * @param whenFalse - Branch config for when condition is false
 */
export function insert(
  scope: Element | Comment | null,
  id: string,
  conditionFn: () => boolean,
  whenTrue: BranchConfig,
  whenFalse: BranchConfig,
  bfId?: string
): void {
  if (!scope) return

  // Resolve the scope into a search region. For an Element scope this is
  // byte-identical to the legacy descendant search. For a Comment anchor
  // (`<!--bf-loop-i:<key>-->`) the region is the item's sibling range, so a
  // whole-item conditional toggles only its own item even when every item
  // shares the same conditional slot id (#1665).
  const region = makeRegion(scope, id)

  // Extract parent scope ID for renderChild context.
  // When branch templates call renderChild(), it needs the parent scope ID
  // so child mounts can stamp `bf-h` / `bf-m` for slot-resolver lookups.
  const parentScopeId = region.parentScopeId

  // Check if either branch uses fragment conditional (comment markers).
  // Both branches need to be checked because SSR may render either branch.
  // try/catch absorbs TypeError from nullable access during the probe
  // (e.g. `selectedMail().subject` when the branch is for the non-null case).
  let isFragmentCond = false
  try {
    const sampleTrue = evalBranchTemplate(whenTrue)
    isFragmentCond = sampleTrue.html.includes(`<!--bf-cond-start:${id}-->`)
  } catch (err) {
    // Template may throw TypeError for nullable access (e.g., selectedMail().subject)
    if (!(err instanceof TypeError)) throw err
  }
  if (!isFragmentCond) {
    try {
      const sampleFalse = evalBranchTemplate(whenFalse)
      isFragmentCond = sampleFalse.html.includes(`<!--bf-cond-start:${id}-->`)
    } catch (err) {
      if (!(err instanceof TypeError)) throw err
    }
  }

  let prevCond: boolean | undefined
  let branchCleanup: (() => void) | null = null

  createEffect(() => {
    let currCond: boolean
    try {
      currCond = Boolean(conditionFn())
    } catch (err) {
      // Condition evaluation may throw TypeError if parent branch is inactive
      // (e.g., selectedMail().read when selectedMail() is null).
      // Only swallow TypeErrors; rethrow unexpected errors to avoid hiding bugs.
      if (err instanceof TypeError) {
        currCond = false
      } else {
        throw err
      }
    }
    const isFirstRun = prevCond === undefined
    const prevVal = prevCond
    prevCond = currCond

    // Select the appropriate branch
    const branch = currCond ? whenTrue : whenFalse

    if (isFirstRun) {
      // Hydration mode: check if existing DOM matches expected branch.
      // If not, swap first (e.g., SSR rendered whenFalse but now we need whenTrue).
      setParentScopeId(parentScopeId)
      const existingEl = region.anchor
        ? findCondTarget(region.bindScope, id)
        : find(region.bindScope, `[${BF_COND}="${id}"]`)
      let result: FirstPass
      try { result = evalFirstPassBranch(region.bindScope, id, branch, isFragmentCond, existingEl) } finally { setParentScopeId(null) }
      if (isFragmentCond && keepsRenderedRange(region.bindScope, id, result, branch, [whenTrue, whenFalse])) {
        // Rebuilding the range would drop content only the renderer had.
      } else if (existingEl) {
        // Compare full opening tag signatures to detect branch mismatch.
        // Tag-name-only comparison fails when both branches use the same tag (e.g., <div>).
        const expectedSig = getTemplateRootSignature(result.html)
        const existingSig = getElementSignature(existingEl, expectedSig)

        if (isFragmentCond && (!expectedSig || existingSig !== expectedSig)) {
          // Fragment conditional template but element conditional in DOM:
          // CSR composite loops inline-evaluate conditionals into bf-c elements,
          // but insert() manages them as fragment conditionals (comment markers).
          // Replace the bf-c element with the fragment template content.
          // Skip the swap when the SSR signature already matches the active
          // branch — the SSR DOM is correct, and replacing it would re-render
          // via the registered child template, which doesn't reproduce the
          // bf-h / bf-m markers set by the parent's JSX scope chain.
          updateFragmentConditional(region, id, result)
        } else if (!isFragmentCond && expectedSig && existingSig && expectedSig !== existingSig) {
          // DOM doesn't match expected branch - need to swap
          updateElementConditional(region, id, result)
        } else if (result.slots.length > result.adopted) {
          // Branch template captured live nodes via __bfSlot (#1213). A server node
          // adopted as an independent root is not one of them: it is already in place. The
          // SSR DOM rendered Hono-stringified HTML, but the client now needs
          // the live signal-bound nodes installed. Force a swap so the
          // existing element is replaced with the slot-spliced template.
          updateElementConditional(region, id, result)
        }
      } else if (isFragmentCond) {
        // For @client fragment conditionals, SSR renders only comment markers.
        // We need to insert the actual content on first run.
        updateFragmentConditional(region, id, result)
      }

      // Bind events to the (possibly updated) SSR element. Pass isFirstRun
      // so branch composite loops can skip the wipe-then-rebuild path that
      // is only needed for subsequent branch swaps (the SSR-rendered DOM
      // already matches the data and mapArray reconciles by key from it).
      branchCleanup = activateBranch(branch, region.bindScope, true)

      // Auto-focus on first run too (for components created via createComponent with editing=true)
      autoFocusConditionalElement(region, id)
      return
    }

    // Skip if condition hasn't changed.
    // Reactive updates within a branch are handled by the effect system,
    // not by DOM replacement. Only replace DOM when the branch switches.
    if (currCond === prevVal) {
      return
    }

    // Dispose previous branch's scoped effects before swapping DOM
    if (branchCleanup) {
      branchCleanup()
      branchCleanup = null
    }

    // Branch changed: swap DOM and bind events.
    setParentScopeId(parentScopeId)
    let result: BranchTemplateResult
    try { result = evalBranchTemplate(branch) } finally { setParentScopeId(null) }
    if (isFragmentCond) {
      updateFragmentConditional(region, id, result)
    } else {
      updateElementConditional(region, id, result)
    }

    // Bind events to the newly inserted element (branch swap: not first run).
    branchCleanup = activateBranch(branch, region.bindScope, false)

    // Auto-focus elements with autofocus attribute (for dynamically created elements)
    autoFocusConditionalElement(region, id)
  }, bfId)
}


/**
 * Whether the first pass must leave a fragment conditional's range as rendered:
 * the branch read a value it does not hold and renders nothing of its own
 * around it, has no live node to install, the other branch renders nothing at
 * all, and the range already has content — which then can only be this
 * branch's. A `null` branch reads no value, so it still clears the range.
 */
function keepsRenderedRange(
  scope: Element,
  id: string,
  result: FirstPass,
  branch: BranchConfig,
  [whenTrue, whenFalse]: readonly [BranchConfig, BranchConfig]
): boolean {
  if (!result.absent || result.slots.length > result.adopted || !isBlankRange(result.html, id)) return false
  const start = findCondStart(scope, id)
  if (!start || start.nextSibling === findCondEnd(start, id)) return false
  return rendersNothing(branch === whenTrue ? whenFalse : whenTrue, id)
}

/** Whether `html` is nothing but the conditional's own markers. */
function isBlankRange(html: string, id: string): boolean {
  return html.replace(`<!--bf-cond-start:${id}-->`, '').replace(`<!--bf-cond-end:${id}-->`, '').trim() === ''
}

/**
 * Whether a branch writes no content, as opposed to writing none only because
 * it read a value it does not hold. False when it cannot be evaluated.
 */
function rendersNothing(branch: BranchConfig, id: string): boolean {
  try {
    const { html, slots } = evalBranchTemplate(branch)
    return !absentValueSlots.has(slots) && isBlankRange(html, id)
  } catch {
    // The inactive branch is guarded by the condition and may throw anything
    // (`selectedMail().subject`, `JSON.parse('')`); replace the range then.
    return false
  }
}

/**
 * Auto-focus elements with autofocus attribute within a conditional slot.
 * Used by insert() to focus inputs when they become visible.
 * Uses requestAnimationFrame to ensure element is in DOM before focusing.
 */
function autoFocusConditionalElement(region: CondRegion, id: string): void {
  // Use requestAnimationFrame to defer focus until after DOM updates.
  // This is necessary because createComponent() may call insert() before
  // the element is added to the document by mapArray()/mapArrayAnchored().
  requestAnimationFrame(() => {
    const condEl = findCondTarget(region.bindScope, id)
    if (condEl) {
      const autofocusEl = condEl.matches('[autofocus]')
        ? condEl
        : condEl.querySelector('[autofocus]')
      if (autofocusEl && typeof (autofocusEl as HTMLElement).focus === 'function') {
        ;(autofocusEl as HTMLElement).focus()
      }
    }
  })
}

/**
 * The served element's opening tag, to compare with the branch's. A list row's
 * key is on its element, not written by the branch, so it is left out unless
 * the branch writes one.
 */
function getElementSignature(element: Element, expected: string | null): string | null {
  const signature = element.outerHTML.match(/^<[^>]+>/)?.[0] ?? null
  const attr = rowKeyAttrOf(element)
  if (!attr || !signature || expected?.includes(` ${attr}=`)) return signature
  return signature.replace(` ${attr}="${element.getAttribute(attr)}"`, '')
}

/**
 * Extract the root element's opening tag from an HTML template string.
 * Returns the full opening tag (e.g., `<div class="foo" bf-c="s0">`) for comparison.
 * This allows distinguishing between conditional branches that share the same tag name
 * but differ in attributes (e.g., two different `<div>` branches).
 */
function getTemplateRootSignature(template: string): string | null {
  const match = template.match(/^<[^>]+>/)
  return match ? match[0] : null
}

/**
 * Replace `<!--bf-slot:N-->` placeholder comments inside a parsed fragment
 * with the live `Node` from `slots[N]` (#1213). Walks every comment in
 * the fragment and substitutes by identity (no clone) so event bindings
 * and signal effects on the slot node remain intact.
 *
 * Returns the same fragment for chaining.
 */
function spliceSlots(fragment: DocumentFragment, slots: Node[]): DocumentFragment {
  if (slots.length === 0) return fragment
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_COMMENT)
  const replacements: Array<[Comment, Node]> = []
  while (walker.nextNode()) {
    const c = walker.currentNode as Comment
    const m = c.nodeValue?.match(/^bf-slot:(\d+)$/)
    if (m) {
      const idx = Number(m[1])
      const node = slots[idx]
      if (node) replacements.push([c, node])
    }
  }
  for (const [marker, node] of replacements) {
    marker.parentNode?.replaceChild(node, marker)
  }
  return fragment
}

/**
 * Update fragment conditional (content between comment markers)
 */
function updateFragmentConditional(region: CondRegion, id: string, result: BranchTemplateResult): void {
  const { html, slots } = result
  const scope = region.bindScope
  // Both anchors are looked up under one ownership rule (`query.ts`'s
  // `findOwnedCondNode`): within the scope's own range — a loop item's
  // sibling range (#1665), a fragment-root's comment-scope range, or the
  // element's subtree — and never inside a nested component's scope, whose
  // conditional may share this slot id (#4058).
  const startMarker = `bf-cond-start:${id}`
  const startComment = findCondStart(scope, id)
  const condEl = findCondTarget(scope, id)

  const endMarker = `bf-cond-end:${id}`

  if (startComment) {
    // Remove nodes between start and end markers. The end is paired with
    // the start (`findCondEnd`), not taken by value: a fragment-root child
    // inside this branch can hold a conditional with the same id (#4058).
    const endComment = findCondEnd(startComment, id)
    const nodesToRemove: Node[] = []
    for (let node = startComment.nextSibling; node && node !== endComment; node = node.nextSibling) {
      nodesToRemove.push(node)
    }
    nodesToRemove.forEach(n => n.parentNode?.removeChild(n))

    // Insert new content. Pass the actual insertion parent so SVG-context
    // parsing kicks in for fragments mounted inside an `<svg>` (#135).
    const insertParent = (startComment.parentNode instanceof Element)
      ? startComment.parentNode
      : null
    const fragment = spliceSlots(parseHTML(html, insertParent), slots)
    // `result.html` embeds its OWN `<!--bf-cond-start:id-->`/
    // `<!--bf-cond-end:id-->` wrapper (`addCondAttrToTemplate`) — a static
    // hint baked into every fragment-cond template, redundant here since
    // the REAL, persistent DOM markers (`startComment`/`endComment`) already
    // bracket the insertion point. Strip only THAT specific pair — the
    // parsed fragment's own first/last child, matched by exact value —
    // before moving everything else in.
    //
    // A blanket "any top-level comment whose value starts with bf-cond-"
    // filter (the previous check here) went further than that and silently
    // dropped OTHER conditionals' markers too: a fragment-root child
    // component mounted directly inside this branch (no wrapper element of
    // its own, e.g. `t && initChild(name, t, props)`) puts ITS OWN
    // `bf-cond-start:<childId>`/`bf-cond-end:<childId>` markers as
    // top-level siblings right alongside its other output — indistinguishable
    // from this conditional's own wrapper by a prefix check. Erasing them
    // left the child's own conditional with no DOM markers to find ever
    // again, permanently and silently freezing its branch swap (#2959).
    if (fragment.firstChild?.nodeType === 8 && fragment.firstChild.nodeValue === startMarker) {
      fragment.removeChild(fragment.firstChild)
    }
    if (fragment.lastChild?.nodeType === 8 && fragment.lastChild.nodeValue === endMarker) {
      fragment.removeChild(fragment.lastChild)
    }
    // Move parsed nodes by identity rather than cloning. A slot Node
    // nested inside an element wrapper (e.g. `<div>${__bfSlot(...)}</div>`)
    // would otherwise be cloned along with its parent, dropping event
    // listeners and reactive effects (#1213). The parsed fragment is
    // freshly built per call, so consuming it by reference is safe.
    let child = fragment.firstChild
    while (child) {
      const next: ChildNode | null = child.nextSibling
      startComment!.parentNode?.insertBefore(child, endComment)
      child = next
    }
  } else if (condEl) {
    // Single element: replace with new content. The replacement's
    // namespace is determined by the parent of the element being
    // replaced.
    const insertParent = (condEl.parentNode instanceof Element)
      ? condEl.parentNode
      : null
    const parsed = spliceSlots(parseHTML(html, insertParent), slots)
    const firstChild = parsed.firstChild

    if (firstChild?.nodeType === 8 && firstChild?.nodeValue === `bf-cond-start:${id}`) {
      // Switching from element to fragment. Move parsed nodes by
      // identity (see fragment branch above) so nested slot nodes keep
      // their event/effect bindings (#1213).
      const parent = condEl.parentNode
      let n: ChildNode | null = parsed.firstChild
      while (n) {
        const next: ChildNode | null = n.nextSibling
        parent?.insertBefore(n, condEl)
        n = next
      }
      condEl.remove()
    } else if (firstChild) {
      // Replace the existing conditional element with the parsed root
      // by reference; cloning would re-clone any slot nodes nested
      // inside `firstChild` and break identity preservation (#1213).
      condEl.replaceWith(firstChild)
    }
  }
}

/**
 * Update element conditional (single element with bf-c)
 */
function updateElementConditional(region: CondRegion, id: string, result: BranchTemplateResult): void {
  // findCondTarget, not find(): find()'s belongsToScope-gated search
  // requires scope itself to carry bf-s, which a mapArray loop item's cloned
  // root usually doesn't (see findCondTarget's doc comment in query.ts).
  const condEl = findCondTarget(region.bindScope, id)
  if (!condEl) return

  const { html, slots } = result
  const insertParent = (condEl.parentNode instanceof Element)
    ? condEl.parentNode
    : null
  const fragment = spliceSlots(parseHTML(html, insertParent), slots)
  const newEl = fragment.firstChild
  if (newEl) {
    // Move `newEl` into the DOM by identity. The fragment is discarded
    // after this call, so cloning would only serve to break identity
    // for any slot nodes nested inside `newEl` (#1213).
    condEl.replaceWith(newEl)
  }
}
