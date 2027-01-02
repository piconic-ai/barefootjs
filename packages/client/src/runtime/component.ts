/**
 * BarefootJS - Component Creation
 *
 * Functions for dynamically creating component instances at runtime.
 * Used by mapArray()/mapArrayAnchored() when rendering components in loops.
 */

import { evalTemplateFn, getTemplate } from './template.ts'
import { isSlotMarker, type SlotMarker } from '../slot.ts'
import { getComponentInit } from './registry.ts'
import { runChildInit } from './permanent.ts'
import { getRegisteredDef } from './hydrate.ts'
import { hydratedScopes } from './hydration-state.ts'
import { untrack } from '@barefootjs/client/reactive'
import { setCurrentScope } from './context.ts'
import { claimRowScope, commentScopeRegistry, emptyProxyOf, emptyScopeEnd, isConditionalContent, isNothingMarkup, scopeStandIn, wrapsConditionalChild, markRowKey, rangeRowEnd, EMPTY_ROOT_MARKUP } from './scope.ts'
import {
  BF_SCOPE,
  BF_CALL,
  BF_KEY,
  BF_HOST,
  BF_AT,
  BF_CHILDREN_END_PREFIX,
  BF_CHILDREN_START_PREFIX,
  BF_PARENT_SCOPE_PLACEHOLDER,
  BF_PLACEHOLDER,
  BF_SCOPE_COMMENT_PREFIX,
  BF_SCOPE_COMMENT_END_PREFIX,
  BF_COND,
} from '@barefootjs/shared'
import type { ComponentDef } from './types.ts'
import { childText } from './child-text.ts'
import { type BfMarkup, bfMarkup, childMarkup, escapeAttr, isBfMarkup, joinChildren, markupHtml } from './markup.ts'
import { mintBrowserScopeId } from './browser-scope-id.ts'
import { escapeRawText, type RawTextTag } from '@barefootjs/shared'

// Parent scope ID context for renderChild() inside insert() branch templates.
// When set, renderChild uses the parent's scope ID as prefix instead of a random ID,
// producing scope IDs consistent with SSR (e.g., "ParentName_abc_s5" instead of
// "Button_random_s5"). This enables $cSingle's getDualScopeIds check to pass.
// Set by insert() before calling branch.template(), cleared after.
let _parentScopeId: string | null = null

export function setParentScopeId(id: string | null): void {
  _parentScopeId = id
}

/**
 * Independent roots (spec/scope-ids.md "Ownership across units") the server
 * rendered inside a conditional that the first hydration rebuilds. A child
 * rendered in another unit than its host initializes on its own and carries no
 * host link, so the hosted rebuild a branch template would make for it is the
 * wrong node: it would be a second instance, owned by the host. While a branch
 * template is evaluated for that first pass, `renderChild` hands such a child
 * back as the node the server rendered (`<!--bf-adopt:N-->`), and the caller
 * splices it in by identity.
 *
 * The node of a call is the one whose `bf-call` is the id the host's template
 * gives that call (`<host scope id>_<slot>`), and, for a row of a keyed loop,
 * whose `data-key` is the row's key: the server writes them from what its host
 * passed, the client derives them from the same facts. A call that crossed no
 * unit has no such node and is rebuilt as before.
 */
let _adoptable: { roots: Element[]; taken: Element[] } | null = null

/**
 * Run `fn` with `roots` (the independent roots of the server's content, in
 * document order) available to `renderChild`. Returns what `fn` returned and
 * the roots it took, in the order of their `<!--bf-adopt:N-->` markers.
 */
export function withAdoptableRoots<T>(roots: Element[], fn: () => T): { value: T; taken: Element[] } {
  const previous = _adoptable
  const context = { roots: [...roots], taken: [] as Element[] }
  _adoptable = context
  try {
    return { value: fn(), taken: context.taken }
  } finally {
    _adoptable = previous
  }
}

/**
 * The marker standing in for the server's independent root of the call at slot
 * `slotSuffix` of the host being rendered, if there is one left. A row of a keyed
 * loop shares its call site with its siblings and is told apart by its key, the
 * `data-key` the server wrote on it.
 */
function adoptIndependentRoot(slotSuffix: string | undefined, key: string | number | undefined): string | null {
  if (!_adoptable || !_parentScopeId || !slotSuffix) return null
  const callSite = `${_parentScopeId}_${slotSuffix}`
  const at = _adoptable.roots.findIndex(root =>
    root.getAttribute(BF_CALL) === callSite && (key === undefined || root.getAttribute(BF_KEY) === String(key)))
  if (at < 0) return null
  const [root] = _adoptable.roots.splice(at, 1)
  _adoptable.taken.push(root)
  return `<!--bf-adopt:${_adoptable.taken.length - 1}-->`
}

/**
 * Run `fn` with `_parentScopeId` temporarily set to `id`, restoring the
 * previous value afterward (even if `fn` throws). A static loop's
 * materialize `forEach` (#2833) runs during `init`, not template
 * evaluation, so `_parentScopeId` is null there — this lets it evaluate the
 * row's template as if it were still inside the parent's own template, so
 * `renderChild` stamps `bf-h` with the same `__scopeId` the static init's
 * `qsaChildScopes` selector interpolates.
 */
export function withParentScope<T>(id: string | null, fn: () => T): T {
  const prev = _parentScopeId
  _parentScopeId = id
  try {
    return fn()
  } finally {
    _parentScopeId = prev
  }
}

/**
 * The JSX `children` of a component call, declared to belong to the component
 * whose template is being evaluated (spec/children-scope.md). The compiler
 * emits it for children that hold a list.
 */
export function scopedChildren(html: string): BfMarkup {
  return bfMarkup(`<!--${BF_CHILDREN_START_PREFIX}${_parentScopeId}-->${html}<!--${BF_CHILDREN_END_PREFIX}${_parentScopeId}-->`)
}

/**
 * Where `mapArray` wants a fresh loop row connected before its `init` runs.
 *
 * `mounted` is written back by `mountRowRoot` so the caller can undo the
 * connection if the rest of the row's body then throws — see `createItemScope`.
 * Without it a half-built row stays visible, which detached rows never did.
 */
export type RowMountPoint = { container: Node; anchor: Node | null; mounted?: Element | null }

// Ambient mount point for a loop row.
//
// A loop row created by `renderItem` has no placeholder to replace, so it
// cannot use `mountAt` and its `init` runs detached (see the known-limitation
// docstring in `__tests__/runtime/csr-loop-row-init-connected.test.ts`).
// `mapArray` sets this around the `renderItem` call so the OUTERMOST
// `createComponent` inside it connects the row at `container`/`anchor` before
// running `init` — same guarantee `mountAt` gives the child-slot path.
//
// Consumed once (take-and-clear) so nested `createComponent` calls made from
// the row's own init don't re-use the row's mount point.
//
// `setRowMountPoint` returns the previous value so a caller can restore it
// instead of clearing to `null`. That matters because the ambient is a single
// slot: a row whose own `init` drives a nested `mapArray` would otherwise have
// the inner list's teardown blank out an outer mount point that had not been
// consumed yet. Save-and-restore makes the slot behave like a stack without
// paying for one.
let _rowMountPoint: RowMountPoint | null = null

export function setRowMountPoint(p: RowMountPoint | null): RowMountPoint | null {
  const prev = _rowMountPoint
  _rowMountPoint = p
  return prev
}

function takeRowMountPoint(): RowMountPoint | null {
  const p = _rowMountPoint
  _rowMountPoint = null
  return p
}

/**
 * Connect a loop row whose root is a template clone, before the emitted
 * renderItem body's tail runs.
 *
 * The tail is where the row's nested children initialise (`upsertChild` and
 * friends), and `useContext` resolves by walking `parentElement` — so a child
 * that inits inside a detached row finds no ancestors and falls through to the
 * global last-writer-wins context store, reading whichever provider on the page
 * wrote last. `createComponent` row roots already avoid this by consuming the
 * same ambient (step 7b); a clone root has no runtime function in the middle,
 * so the compiler emits this call for it instead.
 *
 * Take-and-clear, like the `createComponent` path: a nested `createComponent`
 * driven by this row's own children must not re-use the row's mount point.
 *
 * No-op when there is no ambient point — the hydration branch never calls this
 * (its row came from SSR markup and is already in the document), and a loop
 * runtime that does not hand one down leaves the row exactly as it was.
 */
export function mountRowRoot(el: Element): Element {
  const p = takeRowMountPoint()
  if (p) {
    p.container.insertBefore(el, p.anchor)
    // Record it so the row can be un-mounted if the body throws after this.
    p.mounted = el
  }
  return el
}

/**
 * Create a component instance with DOM element and initialized state.
 *
 * This function:
 * 1. Gets the template function for the component
 * 2. Generates HTML from props using the template
 * 3. Creates DOM element from HTML
 * 4. Sets scope ID and key attributes
 * 5. Initializes the component (attaches event handlers, sets up effects)
 *
 * @param name - Component name (e.g., 'TodoItem')
 * @param props - Props to pass to the component
 * @param key - Optional key for list reconciliation
 * @param slot - Slot-relationship markers stamped as `bf-h` / `bf-m`
 * @param mountAt - Placeholder this component replaces. When given, the
 *   element is connected to the document *before* `init` runs — see
 *   "Connect before init" below.
 * @returns Created DOM element
 *
 * @example
 * const el = createComponent('TodoItem', {
 *   todo: { id: 1, text: 'Buy milk', done: false },
 *   onDelete: () => handleDelete(1)
 * }, 1)
 */
/**
 * Create a component instance from a string name (SSR mode, uses registry)
 * or from a ComponentDef (CSR mode, no registry needed).
 */
/**
 * Slot-relationship metadata stamped onto a freshly-created component as
 * `bf-h` / `bf-m`. Top-level CSR mounts pass no `slot` — they own their
 * own hydration lifecycle and `initChild` re-binds callbacks freely on
 * each reconcile.
 */
export interface CreateComponentSlotInfo {
  /** Host scope id (this child's `bf-h` value). */
  parent: string
  /** Slot id in the host (this child's `bf-m` value). */
  mount: string
}

/**
 * The `HTMLElement | DocumentFragment` return covers exactly two shapes: a
 * BARE call (no `mountAt`, no ambient row-mount point) for a genuine
 * fragment-root component (#2722), or for a root-is-a-child-call comment
 * wrapper mounted at the top level (#2728 — same rule: no single element
 * can carry the `<!--bf-scope:-->` boundary comments to an unknown
 * destination, so the caller gets the whole bundle back as a fragment).
 * Every other combination — a normal
 * component, or a fragment-root one with `mountAt`/row-mount already
 * telling this function where to connect — still returns the real,
 * single `HTMLElement`, unchanged (that element stays the caller-visible
 * proxy even when the fragment root has further sibling roots of its own
 * — #2735 — those travel alongside it, never in place of it). Only the
 * no-known-destination case has no single element to hand back: the
 * fragment root's own `<!--bf-scope:-->` boundary comments PLUS every
 * top-level node the fragment's template rendered — elements, bare text
 * and `<!--bf:sN-->` slot markers alike (`materializeComponent` step 7b)
 * — must travel to wherever the caller inserts the result, and a
 * `DocumentFragment` is the one `Node` a plain `container.appendChild(...)`
 * / `el.replaceWith(...)` moves as a unit without the caller needing to
 * know why.
 *
 * The first overload states that in the type system rather than only here:
 * a call that passes a non-null `mountAt` is telling this function where to
 * connect, so it can only get the real `HTMLElement` back. Callers on that
 * overload need no cast, which is why `upsertChild` (registry.ts) and
 * `upsertChildItem` (qsa-item.ts) assert nothing — the narrowing is the
 * signature's job, not theirs.
 */
export function createComponent(
  nameOrDef: string | ComponentDef,
  props: Record<string, unknown>,
  key: string | number | undefined,
  slot: CreateComponentSlotInfo | undefined,
  mountAt: Element,
  keyAttrName?: string,
): HTMLElement
export function createComponent(
  nameOrDef: string | ComponentDef,
  props?: Record<string, unknown>,
  key?: string | number,
  slot?: CreateComponentSlotInfo,
  mountAt?: Element | null,
  keyAttrName?: string,
): HTMLElement | DocumentFragment
export function createComponent(
  nameOrDef: string | ComponentDef,
  props: Record<string, unknown> = {},
  key?: string | number,
  slot?: CreateComponentSlotInfo,
  mountAt?: Element | null,
  keyAttrName: string = BF_KEY,
): HTMLElement | DocumentFragment {
  const element = materializeComponent(nameOrDef, props, key, slot, mountAt, keyAttrName)
  // `mountAt` is an unconditional obligation: callers used to run
  // `ph.replaceWith(comp)` themselves on every outcome, so every path that
  // did NOT consume the placeholder still owes the replacement — a missing or
  // empty template (either mode), and the root-deferred-placeholder shape,
  // which must stay detached so its self-replacement stays recoverable.
  // `parentNode` (not `isConnected`) is the right "still unconsumed" probe: it
  // survives a `mountAt` that was itself detached, which is the normal case
  // during multi-root loop-body setup. A fragment-root's `DocumentFragment`
  // return only ever happens when `mountAt` is absent (see above), so it
  // never reaches this branch.
  if (mountAt && mountAt.parentNode && element !== mountAt) {
    mountAt.replaceWith(element)
  }
  return element
}

/**
 * Build the element, connect it at `mountAt` when there is one, and run
 * `init` — in that order, which is the whole point (see step 7b).
 *
 * Named "materialize" rather than anything with "unmounted" in it because it
 * DOES mount: the connect has to happen inside, before `init`, and only the
 * paths that cannot consume the placeholder leave that to `createComponent`.
 */
function materializeComponent(
  nameOrDef: string | ComponentDef,
  props: Record<string, unknown> = {},
  key?: string | number,
  slot?: CreateComponentSlotInfo,
  mountAt?: Element | null,
  keyAttrName: string = BF_KEY,
): HTMLElement | DocumentFragment {
  // A bare callable shim invoked from user code (e.g. an object-literal
  // value `LOGOS[id]()` whose arrow the compiler hoisted into a component)
  // reaches us with no props (#1663). Normalize to an empty object so the
  // descriptor probes below don't throw on `undefined`.
  if (props == null) props = {}
  // Take the row mount point BEFORE any template eval / init can run, so the
  // outermost call for the row is the only one that can consume it.
  const rowMount = mountAt ? null : takeRowMountPoint()
  // ComponentDef mode: use def directly instead of registry lookup
  if (typeof nameOrDef !== 'string') {
    return createComponentFromDef(nameOrDef, props, key, mountAt, rowMount, keyAttrName)
  }

  const name = nameOrDef

  // 1. Get template function
  const templateFn = getTemplate(name)
  if (!templateFn) {
    console.warn(`[BarefootJS] Template not found for component: ${name}`)
    return createPlaceholder(name, key, keyAttrName)
  }

  // 2. Check for getter children.
  // Children defined via a getter are evaluated AFTER initFn so that context
  // providers set up by the parent are available when children are created.
  const childrenDescriptor = Object.getOwnPropertyDescriptor(props, 'children')
  const childrenIsGetter = childrenDescriptor != null && typeof childrenDescriptor.get === 'function'

  // 3. Evaluate props for template HTML generation, skipping the children getter.
  // Use untrack() so signal reads don't contaminate the caller's effect tracking.
  const unwrappedProps = untrack(() => unwrapPropsForTemplate(props, childrenIsGetter))

  // 4. Pre-generate the component's scope ID.
  //
  // `comment: true` components are proxy-scoped — no element of their own
  // carries `bf-s` directly — but that covers TWO different shapes
  // (`ComponentDef.fragmentRoot`'s docstring, types.ts) that need OPPOSITE
  // treatment here:
  //   - root-is-a-child-call (#1211/#2649, `fragmentRoot` false): the
  //     parsed `firstChild` IS the child's own already-scoped element.
  //     Don't overwrite it (scopeId stays null), or `$c(__scope, 's0')`
  //     from the wrapper's init resolves to null.
  //   - genuine fragment root (`fragmentRoot` true): the parsed `firstChild`
  //     carries NO scope of its own (SSR moves it into the wrapping
  //     `<!--bf-scope:-->` comment) — generate one just the same, so
  //     `_parentScopeId` below still gets threaded into nested
  //     `renderChild()` calls and their naming matches SSR/hydrate (#2722:
  //     leaving this null made every nested child fall back to a random,
  //     un-prefixed scope id — `Select_xyz` instead of the expected
  //     `SelectBasicDemo_xyz_s8`).
  //
  // `slot` is only supplied by `upsertChild` / `upsertChildItem` mounting a
  // component nested below a loop row root — the SSR reference (Hono)
  // derives that child's `bf-s` from `${hostScope}_${mountSlot}` rather
  // than randomizing it (#2444), so CSR must match or the primary
  // `(bf-h, bf-m)` SSR-scope lookup never finds the CSR-created element.
  // A row root itself is never passed a `slot`, so it keeps its own
  // random id, matching the reference behaviour.
  const def = getRegisteredDef(name)
  const isCommentWrapper = def?.comment === true
  const isFragmentRoot = def?.fragmentRoot === true
  const derivedScopeId = slot?.parent && slot.mount ? `${slot.parent}_${slot.mount}` : null
  // Same as in `renderChild`: `name` is the registry key, which is
  // file-scoped (`Name__<8hex>`) for a non-exported component. The scope ID
  // must carry the plain name — see `ComponentDef.name` (#2518).
  const scopeId = (isCommentWrapper && !isFragmentRoot) ? null : (derivedScopeId ?? mintBrowserScopeId(def?.name ?? name))

  // 5. Generate HTML from props.
  //
  // Thread the component's own scope ID into `_parentScopeId` for the
  // template eval so renderChild() stamps parent-prefixed bf-s / bf-h /
  // bf-m on child components — matching the SSR convention so a later
  // `$c(scope, 'sN')` lookup resolves them. Without this, CSR-created
  // children carry a random prefix and their event handlers never wire
  // up (#1627). `scopeId` takes precedence over `slot.parent` — once a
  // slotted component derives its OWN scope id (above), that derived id
  // is what ITS children must nest under, not the grandparent's `slot.parent`
  // (that used to collapse a third composition level back onto the second,
  // #2444's `grandchild-composition` case). A comment wrapper keeps
  // `scopeId === null` and falls through to `slot?.parent`, preserving the
  // hoisted-children placeholder resolution (#1320).
  //
  // Third branch (#2757): a root-is-a-child-call wrapper mounted at the TOP
  // LEVEL has neither. `scopeId` is null by design (step 4 — the parsed
  // firstChild is the child's own already-scoped element, so we must not
  // stamp over it) and a top-level `createComponent(name, {})` is passed no
  // `slot`, so pre-#2757 `_parentScopeId` stayed null for the whole template
  // eval and `renderChild` fell back to naming the child after ITSELF
  // (`PairwiseRow_xyz_s2` where SSR and hydration both produce
  // `PairwiseCase_xyz_s2`, and with no `bf-h`/`bf-m` at all). The wrapper
  // still HAS a scope identity in the SSR convention — it just has no
  // element of its own to carry it — so derive one here for threading only.
  // Same split #2722 made for a genuine fragment root, which keeps a
  // non-null `scopeId` purely so this threading works and skips only the
  // ATTRIBUTE write in step 7.
  //
  // Why not derive unconditionally: guarded on `!_parentScopeId` so a
  // wrapper materialized while an OUTER template eval is in flight keeps
  // inheriting that caller's ambient scope rather than being renamed under a
  // fresh random id. Only the genuinely-rootless mount is affected.
  // #2728: also capture this derived id as `wrapperScopeId`, not just in
  // `_parentScopeId` — step 7a needs it AFTER the template-eval `finally`
  // block below restores `_parentScopeId` to its previous value.
  const prevParentScopeId = _parentScopeId
  let wrapperScopeId: string | null = null
  if (scopeId) {
    _parentScopeId = scopeId
  } else if (slot?.parent) {
    _parentScopeId = slot.parent
    // A comment wrapper materialized here with a real DESTINATION
    // (`mountAt`/`rowMount` — the shape `upsertChild`'s CSR-create branch
    // always produces, e.g. a comment-wrapper component used as an
    // ordinary named child) is a NESTED/slotted mount, not the top-level
    // bare mount the `!_parentScopeId` branch below covers (#2910
    // follow-up — pullfrog review on this PR). Without this,
    // `wrapperScopeId` stays null, `commentScopeId` below resolves to
    // null, and this wrapper's proxy never gets a `commentScopeRegistry`
    // entry — so `ownScopeId()` falls through to the proxy's own `bf-s`
    // (the wrapped child's scope, not this wrapper's), the exact failure
    // this PR fixes for hydration, now reached via pure CSR instead.
    // `derivedScopeId` is this wrapper's own scope identity per the SSR
    // convention (`${hostScope}_${slotId}`) — it's already computed above
    // but withheld from `scopeId` for comment wrappers (line 342) because
    // there's no element of the wrapper's own to stamp it onto; here it
    // still needs to be registered under, since the wrapped child (this
    // mount's proxy) doesn't carry it as its own `bf-s`.
    //
    // Gated on `mountAt || rowMount` (a real place for the boundary
    // comments this derivation triggers to land) so a bare mount with a
    // slot and no destination — #1320's "hoisted-children placeholder
    // resolves against `slot.parent`" contract, `issue-2757-top-level-
    // comment-wrapper-scope.test.ts`'s explicitly-pinned "unchanged" case —
    // keeps returning the bare element instead of a newly-wrapped
    // DocumentFragment.
    if (isCommentWrapper && (mountAt || rowMount)) wrapperScopeId = derivedScopeId
  } else if (!_parentScopeId) {
    wrapperScopeId = mintBrowserScopeId(def?.name ?? name)
    _parentScopeId = wrapperScopeId
  }
  let html: string
  try {
    // A `keyRelay` template renders the key on the elements SSR renders it
    // on (#4054); the stamp in step 7 still keys `element`, the row's
    // primary element, as `mapArray` does for an SSR row.
    html = evalTemplateFn(() => templateFn(unwrappedProps, def?.keyRelay ? key : undefined))
  } finally {
    _parentScopeId = prevParentScopeId
  }

  // 6. Create DOM node(s).
  //
  // A genuine fragment root's template concatenates EVERY top-level
  // sibling into one HTML string, so `roots` is the whole ordered list —
  // `parseHTML(...).firstChild` used to be the only node kept, silently
  // dropping the rest (#2735). Everything travels, whatever its node
  // type: a fragment's top level is not only elements. Bare text between
  // two element roots (`<><h1/>text<p/></>`) is a root, and a reactive
  // text slot sitting there renders as a `<!--bf:sN-->` marker. Both were
  // measured being dropped by an element-only walk — the text as a
  // visible SSR/CSR-mount diff, the marker as something worse, since the
  // runtime's own slot lookup then finds nothing to bind.
  //
  // `element` is the PROXY: the one node threaded through init /
  // `commentScopeRegistry` / the return value. It must be an Element —
  // everything downstream calls `setAttribute`/`hasAttribute` on it — so
  // it is the first ELEMENT among the roots, not simply the first node.
  // `<>text<p/></>` puts a Text node first, and taking that as the proxy
  // threw `element.hasAttribute is not a function` at step 7b (measured;
  // pre-dates #2735's fix, which is why the roots list and the proxy are
  // chosen separately rather than the proxy being `roots[0]`).
  //
  // Only `isFragmentRoot` templates can emit more than one top-level node
  // (jsx-to-ir.ts's `transformFragment`), so every other shape keeps
  // exactly the single-node list it always had.
  if (isNothingMarkup(html)) {
    const emptyId = scopeId ?? wrapperScopeId ?? derivedScopeId ?? mintBrowserScopeId(def?.name ?? name)
    return mountEmptyScope(html, emptyId, slot, key, keyAttrName, mountAt, rowMount,
      (proxy) => initRegistered(name, proxy, props))
  }
  // The id of the comment pair around a component that no `bf-s` scopes. A
  // loop row of that kind is connected with everything its template rendered.
  const commentScopeId = isFragmentRoot ? scopeId : (isCommentWrapper ? wrapperScopeId : null)
  const isRangeRow = !!(rowMount && commentScopeId)
  const parsedFragment = parseHTML(html.trim(), mountNamespaceParent(mountAt, rowMount))
  const { roots, element } = templateRoots(parsedFragment, isFragmentRoot || isRangeRow, commentScopeId)

  // Conditional content, or a row holding no element, is its comment pair alone.
  const bare = mountBareScope(rowMount, mountAt, commentScopeId, slot, element, roots, key, keyAttrName,
    (proxy) => initRegistered(name, proxy, props))
  if (bare) return bare

  // A fragment root with no element at all (`<>just text</>`) has nothing
  // that can carry a scope. Refuse it the same way an empty template is
  // refused rather than crashing on the first `setAttribute` — loud, not
  // silent, per the sound-or-loud rule.
  if (isFragmentRoot && roots.length > 0 && !element) {
    console.warn(
      `[BarefootJS] Fragment-root component ${name} rendered no element root; ` +
        'a scope needs at least one element to attach to. Wrap the content in an element.',
    )
    return createPlaceholder(name, key, keyAttrName)
  }

  if (!element) {
    console.warn(`[BarefootJS] Template returned empty HTML for component: ${name}`)
    return createPlaceholder(name, key, keyAttrName)
  }

  // 7. Set scope ID and key attributes.
  //
  // A genuine fragment root carries its scope id on a WRAPPING comment
  // pair, never as a `bf-s` attribute on the element itself — matching
  // `wrapWithScopeComment` (hono-adapter.ts) and `hydrateCommentScope`
  // (hydrate.ts). `scopeId` is still non-null for this shape (step 4) so
  // `_parentScopeId` threads correctly; only the ATTRIBUTE is skipped here.
  if (scopeId && !isFragmentRoot) {
    element.setAttribute(BF_SCOPE, scopeId)
  }
  if (slot) {
    if (slot.parent) element.setAttribute(BF_HOST, slot.parent)
    element.setAttribute(BF_AT, slot.mount)
  }
  if (key !== undefined) {
    element.setAttribute(keyAttrName, String(key))
  }

  // 7a. Fragment-root boundary comments + registry (#2722).
  //
  // `find()`/`$()`/`$c()` (query.ts) resolve a slot or child scope by
  // walking `commentScopeRegistry`'s stored comment and its boundary
  // (`getCommentScopeBoundary`, scope.ts) — that walk needs REAL, sibling-
  // connected comment nodes, not just a registry entry, or `find()`'s
  // comment-scope branch enumerates zero candidates (worse than the
  // fallback `querySelectorAll` path a non-fragment scope gets). So these
  // are built now and threaded through to wherever `element` ends up
  // connected below, exactly mirroring the SSR/hydrate shape:
  //   <!--bf-scope:ID-->` + element + `<!--bf-/scope:ID-->`
  //
  // A root-is-a-child-call wrapper (#2728) gets the same treatment under
  // its own `wrapperScopeId`, captured separately since `_parentScopeId`
  // is already restored by the `finally` block above by the time this runs.
  const fragmentComments = commentScopeId
    ? {
        start: document.createComment(`${BF_SCOPE_COMMENT_PREFIX}${commentScopeId}`),
        end: document.createComment(`${BF_SCOPE_COMMENT_END_PREFIX}${commentScopeId}`),
      }
    : null
  if (fragmentComments) {
    commentScopeRegistry.set(element, { commentNode: fragmentComments.start, scopeId: commentScopeId! })
  }
  // 7b. Connect before init.
  //
  // `initFn` resolves context by DOM position (`useContext` walks
  // `parentElement` from the current scope) and may measure layout. Both
  // need this element to be in the document, so when the caller told us
  // which placeholder we replace, do the replacement NOW rather than
  // after init. Running init detached made `useContext` fall through to
  // the global, last-writer-wins context store, so a child materialised
  // after a sibling provider had run picked up the wrong provider's
  // value. This aligns the CSR path with the SSR one, where the
  // doc-order walker only ever inits elements already in the document
  // (`hydrate.ts`).
  //
  // A root-level deferred placeholder is excluded: its init replaces
  // `element` itself, which the block below recovers via a throwaway
  // wrapper. Connecting first would make that replacement happen in the
  // live DOM with no handle on the result, so this shape keeps the
  // detached behaviour.
  const rootIsDeferredPlaceholder = element.hasAttribute(BF_PLACEHOLDER)
  // A fragment root's boundary comments must land adjacent to `element`
  // at the SAME moment it connects, in each of the three shapes below —
  // there is no later hook to attach them once the caller has taken the
  // return value away (see `createComponent`'s docstring for the fourth,
  // no-known-destination shape, handled after `init` runs).
  let bareFragment: DocumentFragment | null = null
  if (mountAt && !rootIsDeferredPlaceholder) {
    if (fragmentComments) {
      mountAt.replaceWith(fragmentComments.start, ...roots, fragmentComments.end)
    } else {
      mountAt.replaceWith(element)
    }
  } else if (rowMount && !rootIsDeferredPlaceholder) {
    connectRowRoot(rowMount, element, roots, fragmentComments, key, keyAttrName, childrenIsGetter)
  } else if (fragmentComments && !rootIsDeferredPlaceholder) {
    // Neither a placeholder nor an ambient row position: the caller owns
    // connecting the result itself (e.g. the compiler's exported
    // `export function Name(props, key) { return createComponent(...) }`
    // shim, called directly with no further composition — the shape
    // `fixture-host.ts`'s `'csr-mount'` boot script uses). Bundle every
    // node in one `DocumentFragment` so a plain `container.append(result)`
    // / `el.replaceWith(result)` moves all of them together —
    // `createComponent`'s docstring covers why this is the one shape that
    // can't return a bare `HTMLElement`.
    bareFragment = document.createDocumentFragment()
    bareFragment.append(fragmentComments.start, ...roots, fragmentComments.end)
  }

  // 8. Set currentScope so provideContext/useContext are element-scoped.
  // This allows context providers in initFn to store context on this element.
  const prevScope = setCurrentScope(element)

  // 8b. Root-level deferred child (dropped-prop fix): a comment-wrapper
  // parent whose entire render is a single deferred child renders as a
  // bare `data-bf-ph` placeholder. The parent's init calls
  // `upsertChild(__scope, ...)` which replaces the placeholder via
  // `replaceWith` — but a detached root node can't replace itself in
  // place. Park it in a throwaway wrapper so the replacement lands
  // somewhere we can recover, then return the materialised child.
  let placeholderWrapper: HTMLElement | null = null
  if (rootIsDeferredPlaceholder) {
    placeholderWrapper = parseHTML('<div></div>').firstChild as HTMLElement
    placeholderWrapper.appendChild(element)
  }

  // 9. Initialize the component (context providers set up here).
  // Pass original props (with getters) for reactivity. For a root
  // deferred placeholder, init's `upsertChild(element, ...)` matches the
  // placeholder element itself and replaces it inside the wrapper.
  initRegistered(name, element, props)

  if (rootIsDeferredPlaceholder && placeholderWrapper) {
    // The deferred child rendered only comment pairs (nothing, or conditional
    // content): they are all of this wrapper, inside a pair of its own.
    if (holdsOnlyPairs(placeholderWrapper)) {
      setCurrentScope(prevScope)
      return mountPairAround(placeholderWrapper.childNodes, commentScopeId ?? mintBrowserScopeId(def?.name ?? name),
        slot, key, keyAttrName, mountAt, rowMount)
    }
    const materialised = placeholderWrapper.firstElementChild as HTMLElement | null
    if (materialised && !materialised.hasAttribute(BF_PLACEHOLDER)) {
      // The deferred child was created in place of the placeholder.
      // `materialised` is the child's OWN element, created via
      // upsertChild -> createComponent, which already marked itself
      // hydrated with its own props. We must NOT re-run this function's
      // own registration steps on it here — that would re-run the
      // *parent's* init on an element whose placeholder is already gone
      // and could not re-materialise. So just restore the scope and
      // return the already-registered child.
      // (Parent-scope effects are unaffected: createEffect ownership lives
      // in the EffectContext tree, not the discarded placeholder element.)
      setCurrentScope(prevScope)
      return materialised
    }
    // Placeholder was not replaced (no init / no matching child): fall
    // through with the original placeholder element detached from wrapper.
    placeholderWrapper.removeChild(element)
  }

  // 10. Evaluate getter children and insert them.
  // Children are evaluated NOW (after initFn) so that context provided by
  // the parent is in the global store when children call useContext().
  if (childrenIsGetter) {
    const children = untrack(() => insertedChildren(props, childrenDescriptor!))
    if (children != null) {
      insertGetterChildren(childrenTarget(element, roots, isRangeRow), children)
    }
  }

  // 11. Restore previous scope
  setCurrentScope(prevScope)

  // 12. Mark element as initialized
  hydratedScopes.add(element)

  // `bareFragment` bundles `element` with its boundary comments for the
  // one shape with no known destination (7b) — everything else returns
  // the real, single element unchanged.
  return bareFragment ?? element
}

/**
 * The value `createComponent` inserts for getter children. Compiled callers add
 * a second getter for plain-text children with reactive slots: the same values
 * between the slot marks the authoring component's effects write through
 * (`insertedChildrenExpr` in the compiler).
 */
function insertedChildren(props: object, children: PropertyDescriptor): unknown {
  return (Object.getOwnPropertyDescriptor(props, Symbol.for('bf.mountChildren')) ?? children).get!()
}

/**
 * The parsed nodes of a template that are the component's own, and the element
 * among them that carries its scope: every node when the component can have
 * several (`all`, or a wrapper of a conditional child), else the first.
 */
function templateRoots(
  parsed: DocumentFragment,
  all: boolean,
  wrapperScopeId: string | null,
): { roots: Node[]; element: HTMLElement | undefined } {
  if (!all && !(wrapperScopeId && wrapsConditionalChild(parsed))) {
    const first = parsed.firstChild as HTMLElement | null
    return { roots: first ? [first] : [], element: first ?? undefined }
  }
  const roots = Array.from(parsed.childNodes)
  return { roots, element: roots.find(node => node.nodeType === Node.ELEMENT_NODE) as HTMLElement | undefined }
}

/**
 * Mount a loop row whose template rendered nodes but no element, or a
 * component that is only conditional content, as its comment pair, and run
 * `init` on the pair's stand-in. Null for any other component.
 */
function mountBareScope(
  rowMount: RowMountPoint | null | undefined,
  mountAt: Element | null | undefined,
  scopeId: string | null,
  slot: CreateComponentSlotInfo | undefined,
  element: Element | undefined,
  roots: Node[],
  key: string | number | undefined,
  keyAttrName: string,
  init: (proxy: Element) => void,
): HTMLElement | DocumentFragment | null {
  if (!scopeId || roots.length === 0) return null
  const host = slot?.parent && slot.mount ? `|h=${slot.parent}|m=${slot.mount}` : ''
  const start = document.createComment(`${BF_SCOPE_COMMENT_PREFIX}${scopeId}${host}`)
  const end = document.createComment(`${BF_SCOPE_COMMENT_END_PREFIX}${scopeId}`)
  const pair = document.createDocumentFragment()
  pair.append(start, ...roots, end)
  // A conditional's element comes and goes, so outside a list row its pair is
  // addressed by a stand-in even while it holds one.
  if (rowMount ? element : !isConditionalContent(start.nextSibling, end)) return null
  if (!rowMount) scopeStandIn(start)
  return mountStandIn(pair, key, keyAttrName, mountAt, rowMount, (proxy) => {
    const prevScope = setCurrentScope(proxy)
    try { init(proxy) } finally { setCurrentScope(prevScope) }
    hydratedScopes.add(proxy)
  })
}

/**
 * Where getter children go: the component's element, or, for a loop row
 * scoped by a comment pair, its first element that is not a conditional's
 * (`bf-c`), which renders them itself. With no such element they go nowhere.
 */
function childrenTarget(element: Element, roots: Node[], isRangeRow: boolean): Node {
  if (!isRangeRow) return element
  const plain = roots.find(node => node instanceof Element && !node.hasAttribute(BF_COND))
  return plain ?? document.createDocumentFragment()
}

/**
 * Connect a loop row's root at the position `mapArray` handed down. The
 * reorder step may move the row afterwards; any position inside the container
 * yields the same ancestor chain, which is all `useContext`'s parentElement
 * walk needs.
 */
function connectRowRoot(
  rowMount: RowMountPoint,
  element: HTMLElement,
  roots: Node[],
  fragmentComments: { start: Comment; end: Comment } | null,
  key: string | number | undefined,
  keyAttrName: string,
  childrenIsGetter: boolean,
): void {
  if (!fragmentComments) {
    rowMount.container.insertBefore(element, rowMount.anchor)
    return
  }
  const { start, end } = fragmentComments
  for (const node of [start, ...roots, end]) rowMount.container.insertBefore(node, rowMount.anchor)
  const range = !!rangeRowEnd(start)
  if (range) {
    claimRowScope(start, end)
    // With getter children the key is left unmarked: a conditional's element
    // must then differ from its branch, which is what renders them.
    if (key !== undefined && !childrenIsGetter) markRowKey(start, end, keyAttrName, String(key))
  }
  // Hand the boundary pair to `mapArray`'s row bookkeeping (map-array.ts's
  // `ItemScope.scopeComments`, #2733) via the same stash-on-the-element
  // convention `__bfExtras` uses for a multi-root loop BODY's extra
  // siblings: `createItemScope` reads and deletes this property right
  // after `renderItem` returns, since there is no other channel back to
  // the caller once `element` is the only thing returned below. Without
  // this, a later reorder/removal of the row moves/removes `element`
  // and leaves the comments behind, orphaned in the container.
  ;(element as unknown as { __bfScopeComments?: { start: Comment; end: Comment; range: boolean } })
    .__bfScopeComments = { start, end, range }
}

/** Run the registered `init` of `name`, if any, on `scope`. */
function initRegistered(name: string, scope: Element, props: Record<string, unknown>): void {
  const initFn = getComponentInit(name)
  if (initFn) runChildInit(scope, () => initFn(scope, props))
}

/**
 * Mount a component that renders nothing as an empty comment scope
 * (spec/compiler.md "Empty scopes"), connected where an element would have
 * been before `init` runs. `html` is what its template rendered.
 *
 * Returns the detached proxy, or, with no destination, a fragment holding the
 * pair (`createComponent`'s shape for a root with no single element). `init`
 * is omitted when the component has already run.
 */
export function mountEmptyScope(
  html: string,
  scopeId: string,
  slot?: CreateComponentSlotInfo,
  key?: string | number,
  keyAttrName: string = BF_KEY,
  mountAt?: Element | null,
  rowMount?: RowMountPoint | null,
  init?: (proxy: Element) => void,
): HTMLElement | DocumentFragment {
  // Exactly one leading sentinel, whether or not the template wrote its own.
  const body = html.trim().replace(/>\s+</g, '><').replace(/^<!--bf-empty-->/, '')
  const host = slot?.parent && slot.mount ? `|h=${slot.parent}|m=${slot.mount}` : ''
  const fragment = parseHTML(`<!--bf-scope:${scopeId}${host}--><!--bf-empty-->${body}<!--bf-/scope:${scopeId}-->`)
  return mountStandIn(fragment, key, keyAttrName, mountAt, rowMount, init)
}

/** Whether a deferred child left comment pairs in place of an element. */
function holdsOnlyPairs(wrapper: Element): boolean {
  return wrapsConditionalChild(wrapper) || isNothingMarkup(wrapper.innerHTML)
}

/**
 * Put a wrapper's own scope pair around its child's comment pairs, moving the
 * nodes themselves so the child keeps its identity, and mount the result.
 */
function mountPairAround(
  nodes: NodeListOf<ChildNode>,
  scopeId: string,
  slot: CreateComponentSlotInfo | undefined,
  key: string | number | undefined,
  keyAttrName: string,
  mountAt: Element | null | undefined,
  rowMount: RowMountPoint | null | undefined,
): HTMLElement | DocumentFragment {
  const host = slot?.parent && slot.mount ? `|h=${slot.parent}|m=${slot.mount}` : ''
  const fragment = parseHTML(`<!--bf-scope:${scopeId}${host}--><!--bf-/scope:${scopeId}-->`)
  const start = fragment.firstChild as Comment
  fragment.lastChild!.before(...nodes)
  if (isConditionalContent(start.nextSibling, fragment.lastChild)) scopeStandIn(start)
  else if (!emptyScopeEnd(start)) start.after(document.createComment('bf-empty'))
  return mountStandIn(fragment, key, keyAttrName, mountAt, rowMount)
}

/**
 * Connect a scope pair that no element identifies, and run `init` on its
 * stand-in. Returns the stand-in, or the pair's fragment with no destination.
 */
function mountStandIn(
  fragment: DocumentFragment,
  key: string | number | undefined,
  keyAttrName: string,
  mountAt: Element | null | undefined,
  rowMount: RowMountPoint | null | undefined,
  init?: (proxy: Element) => void,
): HTMLElement | DocumentFragment {
  const start = fragment.firstChild as Comment
  const end = fragment.lastChild as Comment
  const proxy = (emptyProxyOf(start) ?? claimRowScope(start, end)) as HTMLElement
  if (key !== undefined) proxy.setAttribute(keyAttrName, String(key))

  if (mountAt) {
    mountAt.replaceWith(fragment)
  } else if (rowMount) {
    rowMount.container.insertBefore(fragment, rowMount.anchor)
    ;(proxy as unknown as { __bfScopeComments?: { start: Comment; end: Comment; range: true } })
      .__bfScopeComments = { start, end, range: true }
  }

  if (init) {
    const prevScope = setCurrentScope(proxy)
    try {
      init(proxy)
    } finally {
      setCurrentScope(prevScope)
    }
  }
  hydratedScopes.add(proxy)
  return mountAt || rowMount ? proxy : fragment
}

/**
 * Splice `attrs` (e.g. ` data-key="1"`) onto `html`'s first element's own
 * tag, wherever that tag starts (templates may open with comment markers
 * like `<!--bf-cond-start:...-->` before the first real element). No-op —
 * returns `html` unchanged — if no element tag is found at all.
 */
/**
 * A tag name is not `\\w+`: custom elements are required to contain a
 * hyphen (`<my-widget>`), and `.` and `:` are legal too. Matching only
 * `[A-Za-z0-9_]` spliced attributes into the MIDDLE of such a name
 * (`<my bf-s="…"-widget>`), which the parser then drops entirely — while
 * SSR, which places the same attributes as a compiler-emitted JSX spread,
 * kept emitting them correctly. Anchored on a leading letter so the
 * comment markers a template may open with (`<!--bf-cond-start:…-->`) are
 * still skipped rather than matched.
 */
const FIRST_TAG_PATTERN = /<([a-zA-Z][^\s/>]*)/
const TAG_HEAD_PATTERN = /^(<[a-zA-Z][^\s/>]*)/

function spliceAttrsAfterFirstTag(html: string, attrs: string): string {
  const firstElMatch = html.match(FIRST_TAG_PATTERN)
  if (!firstElMatch) return html
  const insertPos = firstElMatch.index!
  return html.slice(0, insertPos) + html.slice(insertPos).replace(TAG_HEAD_PATTERN, `$1${attrs}`)
}

/** ` data-key="…"` for a row key, or `''` when there is none. */
function rowKeyAttr(key: string | number | undefined): string {
  return key !== undefined ? ` ${BF_KEY}="${key}"` : ''
}

/**
 * Where `renderChild` puts a row key: a `keyRelay` template renders it
 * itself, on the elements SSR renders it on (#4054), so it gets the key and
 * nothing is stamped; any other template gets the key stamped onto its first
 * element.
 */
function rowKeyPlacement(
  def: ComponentDef | undefined,
  key: string | number | undefined,
): { templateKey: string | number | undefined; stampedKeyAttr: string } {
  if (def?.keyRelay === true) return { templateKey: key, stampedKeyAttr: '' }
  return { templateKey: undefined, stampedKeyAttr: rowKeyAttr(key) }
}

/**
 * Render a child component's template to an HTML string.
 * Used by compiler-generated template functions when a stateless component
 * appears inside a conditional branch or loop template.
 *
 * If the component has a registered template, it renders the HTML and injects
 * a bf-s scope attribute. Otherwise, falls back to an empty placeholder.
 *
 * @param name - Component name (e.g., 'Spinner')
 * @param props - Props to pass to the template
 * @param key - Optional key for list reconciliation
 * @param slotSuffix - Slot id in the parent (e.g. 's0') this child was rendered into
 * @param loopItemRoot - True when this child IS a keyed loop's row root
 *   (`IRComponent.loopItemRoot`, #2833): it still gets slot identity
 *   (`bf-h`/`bf-m`, so a pure-CSR mount's static `qsaChildScopes` init can
 *   find it the same way it finds a slotted non-root child) but derives its
 *   OWN scope id rather than the parent's — matching Hono, which stamps
 *   `__bfParent`/`__bfMount` on a loop item root while still letting an
 *   interactive child's own `__scopeId` win over `__bfScope`.
 * @returns HTML string with scope marker
 */
export function renderChild(
  name: string,
  props: Record<string, unknown>,
  key?: string | number,
  slotSuffix?: string,
  loopItemRoot?: boolean
): string {
  const templateFn = getTemplate(name)
  // When inside an insert() branch template with a known parent scope,
  // use the parent scope ID so child scope IDs match the SSR convention
  // (e.g., ~ParentName_parentHash_s5 instead of ~Button_randomHash_s5).
  // This enables $cSingle's getDualScopeIds verification to pass.
  // `name` here is the REGISTRY KEY, which for a non-exported component is
  // file-scoped (`Name__<8hex>`) to stop two private same-named components
  // colliding. That disambiguator must not reach `bf-s`: the scope ID is a
  // documented contract (`Name_abc123`) that the SSR adapters emit and
  // `integrations/shared/e2e/toggle.spec.ts` asserts. The def carries the
  // plain name for exactly this — see `ComponentDef.name`, "Used for scope
  // ID generation" (#2518).
  const def = getRegisteredDef(name)
  const displayName = def?.name ?? name
  const adopted = adoptIndependentRoot(slotSuffix, key)
  if (adopted !== null) return adopted
  // A genuine fragment-root child (#2722) carries NO `bf-s`/`bf-h`/`bf-m`
  // element attributes at all — SSR moves them into a wrapping
  // `<!--bf-scope:-->` comment instead (`wrapWithScopeComment`, hono-
  // adapter.ts). Below, `isFragmentRoot` skips the attribute-splicing path
  // entirely and wraps the child's markup in the same comment shape —
  // otherwise every fragment-root child rendered inline by a PARENT's own
  // template (as opposed to a fresh top-level `createComponent()` mount,
  // `materializeComponent`'s equivalent fix) kept stamping `bf-s` onto an
  // element the SSR/hydrate reference never puts one on.
  const isFragmentRoot = def?.fragmentRoot === true
  // A stateless transparent-root child (`<>{children}</>`, #3355) owns no
  // scope: SSR renders the caller's content with nothing added, so stamping
  // `bf-s` / `bf-h` / `bf-m` here made hydration rewrite the SSR DOM inside a
  // conditional branch and made a CSR mount diverge from SSR. Hoisted
  // children resolve their placeholder against the CALLER's scope, since
  // this child adds no scope level of its own. `data-key` still lands on the
  // first element — it is `mapArray`'s reconciliation contract.
  //
  // A `keyRelay` template renders the key itself, on the elements SSR
  // renders it on (#4054), so the first-element stamp below is skipped for
  // it: its first element can be a child component's root or the caller's
  // content, which SSR leaves unkeyed.
  const { templateKey, stampedKeyAttr } = rowKeyPlacement(def, key)
  if (def?.transparent && templateFn) {
    const html = templateFn(props, templateKey).trim().replace(
      PLACEHOLDER_ATTR_PATTERN,
      _parentScopeId ? ` bf-s="${_parentScopeId}"` : '',
    )
    return spliceAttrsAfterFirstTag(html, stampedKeyAttr)
  }
  // Slot identity (bf-h/bf-m) and scope id (bf-s) are separate questions
  // (#2833): a loop item root has slot identity — `hasSlot` — but, unlike an
  // ordinary slotted child, does not DERIVE its scope id from the parent, so
  // it gets no `_<slotSuffix>` suffix either (Hono's row root is
  // minted from its position as `Name_<suffix>`, not `Name_<suffix>_s0`).
  const hasSlot = !!(_parentScopeId && slotSuffix)
  const derivesFromParent = hasSlot && !loopItemRoot
  const suffix = (slotSuffix && !loopItemRoot) ? `_${slotSuffix}` : ''
  const scopePrefix = derivesFromParent
    ? _parentScopeId
    : mintBrowserScopeId(displayName)
  const scopeId = `${scopePrefix}${suffix}`
  // The no-template fallback below has no template to render the key, so
  // it stamps it whatever the def says.
  const keyAttr = rowKeyAttr(key)
  // Slot-relationship markers — only emitted when both host and slot are
  // known; top-level renders without parent context omit them. Stamped
  // regardless of `loopItemRoot`: a loop item root keeps slot identity even
  // though it doesn't derive its scope id from it (see `hasSlot` above).
  const slotAttrs = hasSlot
    ? ` ${BF_HOST}="${_parentScopeId}" ${BF_AT}="${slotSuffix}"`
    : ''
  const bfsAttr = `${BF_SCOPE}="${scopeId}"`

  if (!templateFn) {
    // No template registered: same empty-shell fallback either way, but a
    // fragment-root child still gets its comment pair instead of `bf-s` —
    // an empty `<div></div>` with no scope marker at all would be
    // unfindable by any later `$c()` lookup.
    return isFragmentRoot
      ? `<!--${BF_SCOPE_COMMENT_PREFIX}${scopeId}--><div></div><!--${BF_SCOPE_COMMENT_END_PREFIX}${scopeId}-->`
      : `<div ${bfsAttr}${slotAttrs}${keyAttr}></div>`
  }

  // Push `_parentScopeId` to THIS child's own derived scope while its
  // `templateFn` evaluates, so a grandchild rendered inside it derives its
  // scope from THIS scope rather than the caller's (#2649). Without this a
  // third composition level collapses onto the second: with `_parentScopeId`
  // left at the caller's id, a grandchild whose slot suffix happens to match
  // this child's OWN slot suffix computes the exact same string as this
  // child's bf-s (`grandchild-composition`'s `test_s0` reused instead of
  // deriving `test_s0_s0`). Restored via `finally` so a sibling rendered
  // after this call (or the caller's own remaining template) sees the
  // original `_parentScopeId`, matching the caller-restore discipline
  // `materializeComponent` already uses around its own `templateFn` call.
  const prevParentScopeId = _parentScopeId
  _parentScopeId = `${scopePrefix}${suffix}`
  let raw: string
  try {
    raw = templateFn(props, templateKey)
  } finally {
    _parentScopeId = prevParentScopeId
  }

  // The placeholder substitution is anchored to the exact `bf-s="…"`
  // shape so user content that contains the sentinel as text survives
  // unchanged. When `_parentScopeId` is null (top-level render) the
  // attribute strips rather than emitting `bf-s=""`. (#1320)
  let html = raw.trim().replace(
    PLACEHOLDER_ATTR_PATTERN,
    _parentScopeId ? ` bf-s="${_parentScopeId}"` : '',
  )

  // A child that renders nothing is only its scope pair (spec/compiler.md
  // "Empty scopes"), around the pairs of its own empty children.
  // Fragment-root child (#2722): wrap the whole rendered markup in the
  // SSR/hydrate boundary-comment shape instead of splicing `bf-s`/`bf-h`/
  // `bf-m` into a first element that, structurally, owns none of them —
  // `wrapWithScopeComment`'s CSR mirror, same as `materializeComponent`'s
  // fix for a top-level mount. A child that renders nothing is that pair
  // alone (spec/compiler.md "Empty scopes").
  if (isFragmentRoot || isNothingMarkup(html) || (def?.comment && wrapsConditionalChild(parseHTML(html)))) {
    return commentScopedMarkup(html, scopeId, hasSlot ? _parentScopeId : null, slotSuffix, stampedKeyAttr)
  }

  // Templates may start with comment markers (e.g. <!--bf-cond-start:...-->)
  // so we find the first element tag rather than assuming index 0.
  const firstElMatch = html.match(FIRST_TAG_PATTERN)
  if (!firstElMatch) return html
  const insertPos = firstElMatch.index!
  // Dedupe `bf-s` only when the template body's root already carries
  // one (the body was itself a renderChild call). Still inject
  // `slotAttrs` / `keyAttr` — `data-key` is the reconciliation
  // contract `mapArray` reads, and `bf-h` / `bf-m` mark child
  // membership in the parent scope. (#1320)
  const afterInsert = html.slice(insertPos)
  const extraAttrs = `${slotAttrs}${stampedKeyAttr}`
  if (ROOT_HAS_BFS_PATTERN.test(afterInsert)) {
    if (!extraAttrs) return html
    return html.slice(0, insertPos) +
      afterInsert.replace(TAG_HEAD_PATTERN, `$1${extraAttrs}`)
  }
  return html.slice(0, insertPos) +
    afterInsert.replace(TAG_HEAD_PATTERN, `$1 ${bfsAttr}${extraAttrs}`)
}

// The leading `\s+` is part of the match so dropping the attribute
// doesn't leave a dangling space; the compiler always emits the
// placeholder preceded by whitespace from an enclosing tag.
const PLACEHOLDER_ATTR_PATTERN = new RegExp(`\\s+bf-s="${BF_PARENT_SCOPE_PLACEHOLDER}"`, 'g')
const ROOT_HAS_BFS_PATTERN = /^<\w+[^>]*\sbf-s="/

/** `renderChild`'s output for a child whose scope is a comment pair. */
function commentScopedMarkup(
  html: string,
  scopeId: string,
  host: string | null | undefined,
  mount: string | undefined,
  keyAttr: string,
): string {
  // A child that renders nothing says so itself, around its own children's pairs.
  const content = isNothingMarkup(html)
    ? (html.startsWith(EMPTY_ROOT_MARKUP) ? html : EMPTY_ROOT_MARKUP + html).replace(/>\s+</g, '><')
    : html
  // #2732: `data-key` for a fragment-root loop row lands on the row's own
  // first element — the same "first element, not first node" convention
  // `IRElement.keyAttr` uses on the SSR side (jsx-to-ir.ts) — not on the
  // comment, which carries scope identity only. This keeps `mapArray`'s
  // `primaryEl` key read (map-array.ts) working for markup `renderChild`
  // pre-builds (the pure-CSR `materializeComponent` template-string path,
  // used when there is no SSR content to hydrate against).
  const keyed = keyAttr ? spliceAttrsAfterFirstTag(content, keyAttr) : content
  const slot = host && mount ? `|h=${host}|m=${mount}` : ''
  return `<!--${BF_SCOPE_COMMENT_PREFIX}${scopeId}${slot}-->${keyed}<!--${BF_SCOPE_COMMENT_END_PREFIX}${scopeId}-->`
}

/**
 * Create a placeholder element when template is not found
 */
function createPlaceholder(name: string, key?: string | number, keyAttrName: string = BF_KEY): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute(BF_SCOPE, `${name}_placeholder`)
  if (key !== undefined) {
    el.setAttribute(keyAttrName, String(key))
  }
  el.textContent = `[${name}]`
  el.style.cssText = 'color: red; border: 1px dashed red; padding: 4px;'
  return el
}

/**
 * Unwrap getter props to plain values for template rendering.
 * Template functions need actual values, not getter functions.
 *
 * @param props - Props object (may contain getters)
 * @param deferChildren - Leave a `children` getter unread and render `''` for
 *   it: its value is inserted after `init`
 * @returns Plain object with unwrapped values
 */
function unwrapPropsForTemplate(
  props: Record<string, unknown>,
  deferChildren = false,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}

  for (const key of Object.keys(props)) {
    if (key === 'children' && deferChildren) {
      result.children = ''
      continue
    }
    const descriptor = Object.getOwnPropertyDescriptor(props, key)

    if (descriptor && typeof descriptor.get === 'function') {
      // It's a getter - call it to get the value
      result[key] = descriptor.get()
    } else {
      // Regular property
      result[key] = props[key]
    }
  }

  // A template reads children as one value, not an array.
  if (Array.isArray(result.children) && !hasDomElements(result.children)) {
    result.children = joinChildren(result.children)
  }

  return result
}

/**
 * Escape ">" inside HTML attribute values to prevent broken parsing.
 * UnoCSS classes like has-[>svg]:shrink-0 contain ">" which terminates
 * the opening tag when parsed via innerHTML. The browser decodes &gt;
 * back to ">" in the DOM attribute value, preserving CSS matching.
 */
/**
 * Escape ">" inside HTML attribute values to prevent broken parsing.
 * UnoCSS classes like has-[>svg]:shrink-0 contain ">" which terminates
 * the opening tag when parsed via innerHTML. The browser decodes &gt;
 * back to ">" in the DOM attribute value, preserving CSS matching.
 */
export function escapeAttrGt(html: string): string {
  return html.replace(/"[^"]*"/g, match => match.replace(/>/g, '&gt;'))
}

/**
 * HTML-escape interpolated **text content** before it is concatenated into
 * a client-rendered template string (the `<!--bf:sN-->…<!--/-->` text
 * slots). The HTML spec only requires `& < >` in text, but the SSR
 * adapters (Hono) escape text with the same set as attribute values
 * (`& " ' < >`), and the fixture-hydrate / CSR-conformance layer requires
 * byte-parity with the server-rendered output — so the escaping delegates
 * to `escapeAttr`. Kept as a distinct export so generated code reads
 * `escapeText(...)` at text sites (self-documenting) and so the two
 * contexts can diverge (as they now do for nullish) without touching call
 * sites.
 *
 * A nullish value renders as empty text — the JSX/Solid semantics the Hono
 * SSR reference follows (`{undefined}` / `{null}` produce no text), and
 * what the reactive text-update path already does (`claim-slots.ts`'s
 * `writeText`/`writeMarkup` and `dynamic-text.ts` all `String(value ?? '')`).
 * Only this initial-render escape site used to stringify `undefined` /
 * `null` into literal "undefined" / "null" text, so a bare `{props.x}` on
 * an absent prop diverged from SSR at first paint (#2137). A boolean renders
 * as empty text too (`{false}` / `{true}` produce no text, #3824 step 5).
 * Any other value (including `0`) keeps its `String()` form, matching the
 * reactive path.
 */
export function escapeText(value: unknown): string {
  // JSX renders no text for a boolean child either (#3824 step 5).
  if (value == null || typeof value === 'boolean') return ''
  // An array child renders its items one after another (`childText`).
  return escapeAttr(Array.isArray(value) ? childText(value) : value)
}

/**
 * The text of a `<style>` / `<script>` element in a client-rendered template
 * string. The HTML parser decodes no character reference in these elements,
 * so the value is NOT HTML-escaped; each `<` that could begin markup and
 * each `&` that could begin a character reference is rewritten to its CSS /
 * JS escape instead (`escapeRawText`,
 * `@barefootjs/shared`), exactly as every SSR adapter writes it.
 *
 * `value` is the element's WHOLE text: the compiler passes the array of its
 * parts (static text and each expression's value). They are joined first
 * and encoded once, because markup can be spelled across parts
 * (`['<', '/style>']`). Nullish and boolean parts render no text and a
 * nested array renders its items in order, as for `escapeText`.
 */
export function escapeRawTextContent(tag: RawTextTag, value: unknown): string {
  return escapeRawText(tag, childText(value))
}

/**
 * Neutralize a value for splicing into an HTML COMMENT (`<!--...-->`), the
 * whole-item loop conditional's `bf-loop-i:<key>` anchor (#1665,
 * `itemAnchorTemplate` in `ir-to-client-js/html-template.ts`) being the one
 * caller today. Standard HTML escaping (`escapeAttr`/`escapeText`) does
 * NOT help here: `-`, `<`, `>` are not special in comment content the way
 * `& < > " '` are in text/attributes — the only thing that terminates a
 * comment early is the literal three-character sequence `-->`, which
 * `escapeAttr` never touches.
 *
 * The key's exact text does not need to round-trip: nothing reads it back
 * out of the DOM (`mapArrayAnchored` matches items positionally on first
 * hydration and by its own JS-computed key afterward, never by re-parsing
 * `Comment.nodeValue`, `map-array.ts`'s `isItemAnchor`/`findItemAnchors`).
 * So replacing every ASCII hyphen with the visually-similar U+2010 HYPHEN
 * is sufficient and simpler than a reversible escape: it makes `-->`
 * unconstructible from the result (a hyphen adjacent to the template's own
 * literal `-->` can no longer complete the sequence), and — because it is
 * a different Unicode character rather than an HTML entity — needs no
 * decoding: HTML comments do not interpret character references at all,
 * so `&#45;` would appear as literal text `&#45;`, not `-`.
 */
export function escapeCommentText(value: unknown): string {
  if (value == null) return ''
  return String(value).replace(/-/g, '‐')
}

/**
 * `escapeText`'s counterpart for a template slot that may hold markup: a
 * claim-plan slot of `kind: 'markup'` (`html-template.ts`'s
 * `spliceChildValue` door, `safe-html.ts`), #2651. Marked markup is spliced
 * as it is; any other value renders as `escapeText` renders it.
 */
export function escapeTextOrMarkup(value: unknown): string {
  return childMarkup(value)
}

/**
 * The bare `{children}` splice (`safe-html.ts`'s `spliceChildValue` door,
 * #2775): the caller's JSX children render as markup, a string or number
 * passed as the `children` attribute renders as text, and absent children
 * render nothing.
 */
export function markupOrEmpty(value: unknown): string {
  return childMarkup(value)
}

/**
 * `escapeTextOrMarkup`'s counterpart for a claimed 'markup' slot's REACTIVE
 * write (slot unification A3 follow-up), where the value may also be a live
 * `Node` (e.g. `{cond && logo(id)}`, a hoisted `renderNode` callback,
 * #1213). `writeMarkup` (`claim-slots.ts`) inserts a string via
 * `<template>.innerHTML =`, so a string must arrive as HTML. A live `Node`
 * passes through untouched: `writeMarkup` splices it in by identity. This is
 * the single call every "dynamic JSX/text slot, value may be a Node"
 * emission site (`emit-reactive.ts`, `stringify/loop-child-arm.ts`,
 * `stringify/insert.ts`) wraps the value in before handing it to a 'markup'
 * writer, NOT the preamble-region case (`stringify/loop.ts`), whose value is
 * already-built HTML from a nested compiled render.
 *
 * A `__slot()` marker (a JSX prop holding a component, e.g. `initChild`'s
 * `get header() { return __slot(...) }`) passes through untouched too, so
 * the writer sees it and keeps the server-rendered DOM.
 */
export function escapeTextOrNode(value: unknown): string | Node | SlotMarker {
  if (isSlotMarker(value)) return value
  if (typeof Node !== 'undefined' && value instanceof Node) return value
  return childMarkup(value)
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const MATHML_NS = 'http://www.w3.org/1998/Math/MathML'

// SVG elements whose children the HTML parser reads as HTML: the HTML
// integration points
// (https://html.spec.whatwg.org/multipage/parsing.html#html-integration-point).
const SVG_HTML_INTEGRATION_POINTS = new Set(['foreignObject', 'desc', 'title'])
// MathML text integration points: their children are HTML except `<mglyph>`
// and `<malignmark>`, which stay MathML
// (https://html.spec.whatwg.org/multipage/parsing.html#tree-construction).
const MATHML_TEXT_INTEGRATION_POINTS = new Set(['mi', 'mo', 'mn', 'ms', 'mtext'])

/**
 * Markup that recreates `parent`'s parsing context, for `parseHTML` to wrap
 * dynamic markup in — or null when `parent`'s children parse as plain HTML.
 *
 * - An HTML parent, an SVG HTML integration point, or `<annotation-xml>`
 *   with an HTML `encoding`: every child is HTML, so no wrapper.
 * - A MathML text integration point: wrapped in `<math>` AND the parent
 *   itself (`<math><mi>…</mi></math>`), so the parser applies the parent's
 *   own token-level rule — HTML children, MathML `<mglyph>`/`<malignmark>`.
 *   A parent-level yes/no cannot express that split.
 * - Any other SVG / MathML parent: `<svg>…</svg>` / `<math>…</math>`.
 */
function foreignParseContext(parent: Element | null | undefined): { open: string; close: string; depth: 1 | 2 } | null {
  if (!parent) return null
  const name = parent.localName
  if (parent.namespaceURI === SVG_NS) {
    return SVG_HTML_INTEGRATION_POINTS.has(name) ? null : { open: '<svg>', close: '</svg>', depth: 1 }
  }
  if (parent.namespaceURI === MATHML_NS) {
    if (name === 'annotation-xml') {
      const encoding = (parent.getAttribute('encoding') ?? '').toLowerCase()
      if (encoding === 'text/html' || encoding === 'application/xhtml+xml') return null
    }
    if (MATHML_TEXT_INTEGRATION_POINTS.has(name)) {
      return { open: `<math><${name}>`, close: `</${name}></math>`, depth: 2 }
    }
    return { open: '<math>', close: '</math>', depth: 1 }
  }
  return null
}

/**
 * The element a component created by `createComponent` will be inserted
 * into, for parsing its template in that element's namespace (#3265): the
 * placeholder's parent for a `mountAt` mount, the loop container for a row
 * `mapArray` creates. Without it a component whose root is an SVG element
 * (`<g>`, `<circle>`, …) added to an `<svg>` after mount parses in the HTML
 * namespace and draws nothing. Rows present at the first render never hit
 * this: the parent's template bakes them into its own `<svg>` markup.
 */
function mountNamespaceParent(
  mountAt: Element | null | undefined,
  rowMount: RowMountPoint | null | undefined,
): Element | null {
  if (mountAt) return mountAt.parentElement
  const container = rowMount?.container
  return container && container.nodeType === Node.ELEMENT_NODE ? (container as Element) : null
}

/**
 * Parse an HTML string into a DocumentFragment, safely escaping ">" in
 * attribute values. All code that sets innerHTML on dynamic HTML should
 * use this instead of raw innerHTML assignment.
 *
 * When `parent` is provided and lives in the SVG or MathML namespace, the
 * markup is parsed in `parent`'s own context by wrapping it in the foreign
 * root (and, for a MathML text integration point, `parent` itself — see
 * `foreignParseContext`); the wrapper's children are
 * moved into the returned fragment so callers see the same shape as the
 * HTML path. Without this, dynamically-inserted SVG/MathML elements (e.g.,
 * a `<path>` in a conditional drag preview, or an `<mrow>` in a dynamic
 * equation) end up as `HTMLUnknownElement` in the xhtml namespace and the
 * SVG/MathML renderer ignores them. Surfaced by the Graph/DAG Editor block
 * (#135); ported to MathML in #1096.
 */
export function parseHTML(html: string, parent?: Element | null): DocumentFragment {
  const tpl = document.createElement('template')
  const escaped = escapeAttrGt(html)
  const context = foreignParseContext(parent)
  if (context) {
    tpl.innerHTML = `${context.open}${escaped}${context.close}`
    let wrapper = tpl.content.firstElementChild
    if (context.depth === 2) wrapper = wrapper?.firstElementChild ?? null
    const frag = document.createDocumentFragment()
    if (wrapper) {
      while (wrapper.firstChild) frag.appendChild(wrapper.firstChild)
    }
    return frag
  }
  tpl.innerHTML = escaped
  return tpl.content
}

/**
 * Check if a value contains DOM elements (HTMLElement instances).
 */
function hasDomElements(value: unknown): boolean {
  if (value instanceof Element) return true
  if (Array.isArray(value)) return value.some(hasDomElements)
  return false
}


/**
 * Insert getter children into an element: a live node by identity, markup
 * (`isBfMarkup`) parsed, a string or number as text, an array item by item.
 * Any other value renders nothing.
 */
function insertGetterChildren(element: Node, children: unknown): void {
  // A `Node`, not only an `Element`: a fragment-root child built by a bare
  // `createComponent(...)` (no `mountAt`, no row mount — the getter's own
  // shape) comes back as a `DocumentFragment` carrying its
  // `<!--bf-scope:-->` boundary comments and every root. An
  // `Element`-only check dropped it whole, so a client-built row of
  // `<Chip><Chip>…</Chip></Chip>` with a fragment-rooted `Chip` rendered
  // its outer chip empty.
  if (children instanceof Node) {
    element.appendChild(children)
  } else if (Array.isArray(children)) {
    for (const child of children) insertGetterChildren(element, child)
  } else if (isBfMarkup(children)) {
    element.appendChild(parseHTML(markupHtml(children)))
  } else if ((typeof children === 'string' && children !== '') || typeof children === 'number') {
    element.appendChild(document.createTextNode(String(children)))
  }
}

/**
 * Create a component instance from a ComponentDef (CSR mode).
 * Does not use the component registry — the def is passed directly.
 */
function createComponentFromDef(
  def: ComponentDef,
  props: Record<string, unknown>,
  key?: string | number,
  mountAt?: Element | null,
  rowMount?: { container: Node; anchor: Node | null } | null,
  keyAttrName: string = BF_KEY,
): HTMLElement | DocumentFragment {
  const template = def.template
  if (!template) {
    throw new Error('[BarefootJS] createComponent with ComponentDef requires a template function')
  }

  // Generate HTML from template
  const unwrappedProps = unwrapPropsForTemplate(props)
  const name = def.name || def.init.name?.replace(/^init/, '') || 'Component'
  const scopeId = mintBrowserScopeId(name)
  // A comment-scoped def names its children after its own scope, as by name.
  const prevParentScopeId = _parentScopeId
  if (def.comment) _parentScopeId = scopeId
  let html: string
  try {
    html = evalTemplateFn(() => template(unwrappedProps, def.keyRelay ? key : undefined))
  } finally {
    _parentScopeId = prevParentScopeId
  }

  // Create DOM element
  if (isNothingMarkup(html)) {
    return mountEmptyScope(html, scopeId, undefined, key, keyAttrName, mountAt, rowMount,
      (proxy) => def.init(proxy, props))
  }
  const parsed = parseHTML(html.trim(), mountNamespaceParent(mountAt, rowMount))
  // Conditional content (a `return null` guard, or a wrapper of one) is its
  // comment pair, as by name: no element of it can carry the scope.
  if (def.comment && (def.fragmentRoot || wrapsConditionalChild(parsed)) && isConditionalContent(parsed.firstChild, null)) {
    return mountBareScope(rowMount, mountAt, scopeId, undefined, undefined, Array.from(parsed.childNodes), key, keyAttrName,
      (proxy) => def.init(proxy, props))!
  }
  const element = parsed.firstChild as HTMLElement

  if (!element) {
    const el = document.createElement('div')
    el.textContent = '[ComponentDef]'
    el.style.cssText = 'color: red; border: 1px dashed red; padding: 4px;'
    return el
  }

  // Set scope ID and key
  element.setAttribute(BF_SCOPE, scopeId)
  if (key !== undefined) {
    element.setAttribute(keyAttrName, String(key))
  }

  // Connect before init, for the same reason the registry path does (see
  // `materializeComponent` step 7b): `def.init` may resolve context by DOM
  // position or measure layout, and neither works detached. Keeps `mountAt`
  // one contract across both modes instead of a registry-only guarantee.
  if (mountAt) {
    mountAt.replaceWith(element)
  } else if (rowMount) {
    rowMount.container.insertBefore(element, rowMount.anchor)
  }

  // Initialize
  def.init(element, props)

  // Mark as initialized
  hydratedScopes.add(element)

  return element
}
