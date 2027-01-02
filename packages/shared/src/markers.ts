/**
 * BarefootJS - Hydration Marker Constants
 *
 * Single source of truth for HTML attribute names used as hydration markers.
 * Referenced by both the compiler (@barefootjs/jsx) and runtime (@barefootjs/client).
 *
 * These are not data-* attributes (like Angular's ng-, Vue's v-, Alpine's x-).
 */

// ---------------------------------------------------------------------------
// Element attributes
// ---------------------------------------------------------------------------

/**
 * Component scope boundary + addressable scope ID.
 *
 *   bf-s="ComponentName_<rand6>"
 *
 * Identity contract (#1249): the *value* of bf-s is NOT load-bearing for slot
 * resolution. Identity of a slot-attached child scope is the (BF_HOST, BF_AT)
 * pair, which is guaranteed unique by construction. bf-s carries
 *   - scope-boundary detection (`closest('[bf-s]')`),
 *   - addressable ID for portal/context references (e.g. bf-po),
 *   - human-readable component name for hydration walker dispatch and devtools.
 */
export const BF_SCOPE = 'bf-s'

/** Slot ID on the host-side slot position marker: `bf="s1"`. Not to be
 *  confused with BF_AT, which is the guest-side counterpart. */
export const BF_SLOT = 'bf'

/**
 * Host scope ID, stamped on every child component scope.
 *
 *   bf-h="App_abc"
 *
 * Together with BF_AT, this is the authoritative identity of a slot-attached
 * child scope. The slot-resolver uses `[bf-h="<host>"][bf-m="<slot>"]` as its
 * sole lookup (no prefix scans, no suffix scans). The previous BF_PARENT name
 * was misleading because "parent" reads as DOM parent; this is the parent
 * component scope, not the DOM ancestor.
 */
export const BF_HOST = 'bf-h'

/**
 * Slot ID inside the host where this child scope is mounted: `bf-m="s35"`.
 *
 * The guest-side counterpart of BF_SLOT: BF_SLOT is on the slot position
 * inside the host's template, BF_AT is on the child scope element that
 * lives there.
 */
export const BF_AT = 'bf-m'

/**
 * The call site an independent root was written at: `bf-call="Gate_ab12cd_s1"`,
 * the id its host would have given it (`<host scope id>_<slot>`). An independent
 * root carries no host link (spec/scope-ids.md "Ownership across units"), so when
 * a host rebuilds the content around it (the first hydration of a conditional) this
 * is what tells the host's template call from the server's node, structurally:
 * both sides derive it from the host's scope id and the call's slot.
 */
export const BF_CALL = 'bf-call'

/**
 * Root-of-client-component marker: `bf-r`. Present (as a boolean attribute)
 * on the SSR root of a stateful component that's the entry point of a
 * client-side island — what Hono's adapter calls `isRootOfClientComponent`.
 *
 * Even when such a root is itself a slot-attached child of an outer
 * page/layout (and therefore carries BF_HOST / BF_AT too), `bf-r` lets
 * test locators and tooling distinguish it from non-root child scopes
 * that share the same bf-s name prefix. Used by e2e locators of the
 * form `[bf-s^="FooDemo_"][bf-r]` so they don't over-match into demo
 * internals after the `~` shape-prefix is removed (#1249 follow-up).
 */
export const BF_ROOT = 'bf-r'

/** Serialized props JSON: `bf-p="..."` */
export const BF_PROPS = 'bf-p'

/** Conditional marker: `bf-c="s0"` */
export const BF_COND = 'bf-c'

/** List item marker: `bf-i` */
export const BF_ITEM = 'bf-i'

// ---------------------------------------------------------------------------
// Portal attributes
// ---------------------------------------------------------------------------

/** Portal ownership: `bf-po="Toggle_h1rn0a"` */
export const BF_PORTAL_OWNER = 'bf-po'

/** Portal ID: `bf-pi="bf-portal-1"` */
export const BF_PORTAL_ID = 'bf-pi'

/** Portal placeholder: `bf-pp="bf-portal-1"` */
export const BF_PORTAL_PLACEHOLDER = 'bf-pp'

// ---------------------------------------------------------------------------
// Value prefixes
// ---------------------------------------------------------------------------

// NOTE: the legacy `~` prefix on bf-s values (for "this is a parent-owned
// child scope") was removed in #1249. Child-scope-ness is now signalled by
// the presence of BF_HOST, which is both more local and unambiguous.

/** Parent-owned slot prefix in bf value: `bf="^s3"` */
export const BF_PARENT_OWNED_PREFIX = '^'

// ---------------------------------------------------------------------------
// Comment markers
// ---------------------------------------------------------------------------

/** Comment-based scope marker prefix: `<!--bf-scope:ComponentName_abc123-->` */
export const BF_SCOPE_COMMENT_PREFIX = 'bf-scope:'

/**
 * Comment-based scope END marker prefix: `<!--bf-/scope:ComponentName_abc123-->`.
 *
 * Paired with BF_SCOPE_COMMENT_PREFIX: emitted after a fragment root's last
 * top-level node, carrying the same scope id as the opening marker. Without
 * it a fragment scope's DOM range has no lower bound — it runs to the next
 * `bf-scope:` comment or the end of the parent element — so queries from a
 * fragment-rooted child could match unrelated later siblings owned by the
 * parent (#2289). Follows the `bf-loop` / `bf-/loop` pairing convention.
 *
 * The runtime treats the end marker as optional (SSR HTML rendered by an
 * older adapter runtime falls back to the unbounded-range heuristic), so
 * adapters can adopt it independently.
 */
export const BF_SCOPE_COMMENT_END_PREFIX = 'bf-/scope:'

/**
 * Start prefix of the scope declared around content passed to a component:
 * `<!--bf-children:<scopeId>-->`, where `<scopeId>` is the scope of the
 * component that wrote the content. See spec/children-scope.md.
 */
export const BF_CHILDREN_START_PREFIX = 'bf-children:'

/** End prefix of that declaration: `<!--bf-/children:<scopeId>-->`. */
export const BF_CHILDREN_END_PREFIX = 'bf-/children:'

/** Loop boundary start prefix: comments are `<!--bf-loop:<markerId>-->`. */
export const BF_LOOP_START = 'bf-loop'

/** Loop boundary end prefix: comments are `<!--bf-/loop:<markerId>-->`. */
export const BF_LOOP_END = 'bf-/loop'

/**
 * Per-item start marker inside a loop range: `<!--bf-loop-i-->`.
 *
 * Emitted by the compiler only when the loop body is multi-root (a JSX
 * Fragment with two or more top-level elements). Each item's range runs
 * from this marker until the next `<!--bf-loop-i-->` or the loop end
 * marker. mapArray uses these to pair an item's key with all of its DOM
 * nodes (#1212).
 */
export const BF_LOOP_ITEM = 'bf-loop-i'

/**
 * Build the per-item anchor comment value for a loop item: `bf-loop-i:<key>`.
 *
 * The key is embedded in the comment value (comments cannot carry
 * attributes) so an item's identity survives SSR → hydration and so a
 * range-scoped `insert()` can anchor a whole-item conditional to it
 * without a wrapper element. An item's range runs from this anchor until
 * the next `bf-loop-i:*` anchor or the loop end marker.
 */
export function loopItemMarker(key: string): string {
  return `${BF_LOOP_ITEM}:${key}`
}

/** Build the start-marker comment value for a loop. */
export function loopStartMarker(markerId: string): string {
  return `${BF_LOOP_START}:${markerId}`
}

/** Build the end-marker comment value for a loop. */
export function loopEndMarker(markerId: string): string {
  return `${BF_LOOP_END}:${markerId}`
}

// ---------------------------------------------------------------------------
// Data attributes
// ---------------------------------------------------------------------------

/** Key attribute for list reconciliation: `data-key="1"` */
export const BF_KEY = 'data-key'

/** Nested loop key attribute prefix: `data-key-1`, `data-key-2` */
export const BF_KEY_PREFIX = 'data-key-'

/**
 * The row-key attribute NAME for a `.map()` nested `loopDepth` levels deep
 * (0 = outermost): `data-key` at depth 0, `data-key-N` at depth N > 0.
 *
 * Single source of truth for a derivation that used to be re-implemented at
 * every emission site — the CSR codegen path (`ir-to-client-js/utils.ts`,
 * pre-existing re-export), IR-build time (`IRElement.keyAttr`,
 * `jsx-to-ir.ts`), and — before that consolidation — independently again by
 * each of the 9 SSR adapters (a mutable stack in Hono, a `currentLoopKeyDepth`
 * field in every DSL adapter) and by the client runtime's `mapArray`, which
 * used to skip depth entirely and always write plain `data-key` (#2753 Shape
 * B). Living here, in the one package every one of those consumers already
 * depends on, is what makes "compute it once" possible instead of aspirational.
 */
export function keyAttrName(loopDepth: number): string {
  return loopDepth > 0 ? `${BF_KEY_PREFIX}${loopDepth}` : BF_KEY
}

/** Component placeholder in loop templates: `data-bf-ph="s5"` */
export const BF_PLACEHOLDER = 'data-bf-ph'

// ---------------------------------------------------------------------------
// Streaming (Out-of-Order SSR)
// ---------------------------------------------------------------------------

/** Async boundary placeholder: `bf-async="a0"` */
export const BF_ASYNC = 'bf-async'

/** Async resolve template: `<template bf-async-resolve="a0">` */
export const BF_ASYNC_RESOLVE = 'bf-async-resolve'

// ---------------------------------------------------------------------------
// Region (page-lifecycle boundary, spec/router.md)
// ---------------------------------------------------------------------------

/**
 * Page-lifecycle boundary emitted for an authored `<Region>`:
 *   `bf-region="<file scope>:<index>"`
 *
 * Everything outside a `[bf-region]` persists across a client navigation;
 * everything inside is the unit the router disposes, re-loads, and
 * re-hydrates. The value is deterministic (the `computeFileScope` hash of the
 * layout file's project-relative path + a per-file index), so a layout that
 * compiles to one shared partial emits the *same* id across every page —
 * which is what the router matches on.
 */
export const BF_REGION = 'bf-region'

/**
 * Whether `id` may be an authored region id: letters, digits, `_ . : -`.
 * Adapters write the id into the `bf-region` attribute verbatim, so it holds
 * nothing an attribute or a template language would treat specially. The one
 * rule both the compiler (`<Region id>`, BF028) and an adapter's runtime
 * `<Region>` (hand-written templates) apply.
 */
export function isValidRegionId(id: string): boolean {
  return /^[A-Za-z0-9_.:-]+$/.test(id)
}

/** The attribute that marks a node the router keeps alive across navigations. */
export const BF_PERMANENT = 'data-bf-permanent'

/**
 * The key of a permanent node: the value of `data-bf-permanent`, else the
 * node's `id`; `null` when neither is set, which the router reads as ordinary
 * content. The one rule the router (`permanentKey`) and a server render's
 * scope-id units apply (spec/scope-ids.md "Units").
 */
export function permanentKeyOf(marker: string | null | undefined, id: string | null | undefined): string | null {
  if (marker) return marker
  if (id) return id
  return null
}

/**
 * Whether `scopeId` is a slot-derived child scope id: a parent scope id
 * (`Name_<suffix>`) followed by one or more `_s<N>` slot segments
 * (`TodoApp_xyz123_s5`, `TodoApp_xyz123_s5_s2`). The slot segments must end
 * the id and a `Name_<suffix>` base must precede them, so a root id whose
 * suffix merely begins with `s<digit>` (`Counter_s1x9ab`, `Counter_s12345`) is
 * not mistaken for one.
 *
 * This is a check of the id's shape only, and the shape is ambiguous: a root
 * id whose component name itself contains `_` and whose suffix is `s` plus
 * digits (`My_Comp_s12345`) reads the same as base `My_Comp` plus slot
 * segment `_s12345`, and passes. A `true` result means "has the shape of a
 * slot-derived id", not "was minted from a slot". In `findScope` a positive
 * result makes the parent element itself count as the requested child's
 * scope, so such a root id can still be taken for a different component's
 * scope there; this check narrows that case, it does not close it.
 *
 * A single backwards scan, linear in the id's length: ids come from the
 * document, and a backtracking regex for this shape is polynomial. The
 * function is self-contained (no outer references) because the compiler's test
 * adapter emits its source into generated code.
 */
export function isSlotDerivedScopeId(scopeId: string): boolean {
  let end = scopeId.length
  let segments = 0
  for (;;) {
    let i = end - 1
    while (i >= 0 && scopeId.charCodeAt(i) >= 48 && scopeId.charCodeAt(i) <= 57) i--
    if (i === end - 1 || i < 1 || scopeId[i] !== 's' || scopeId[i - 1] !== '_') break
    end = i - 1
    segments++
  }
  if (segments === 0 || end === 0) return false
  // `Name_<suffix>`: an underscore with something on both sides. When more
  // than one slot segment was stripped, the innermost one can serve as the
  // base's suffix instead (`X_s1_s2` reads as base `X_s1` plus `_s2`).
  const underscore = scopeId.lastIndexOf('_', end - 1)
  return (underscore > 0 && underscore < end - 1) || segments >= 2
}

// ---------------------------------------------------------------------------
// Hoisted-children scope placeholder (#1320)
// ---------------------------------------------------------------------------

/**
 * Sentinel value embedded by the compiler on hoisted JSX children that
 * need a `bf-s` scope marker. The runtime `renderChild` substitutes the
 * value with the current `_parentScopeId` — i.e. the scope of the
 * call site that wrote `<Box children={<jsx/>} />` — at render time.
 *
 * The placeholder is the literal `bf-s` attribute value (not just a
 * textual marker), so substitution regexes anchor to
 * `bf-s="<this>"` to avoid rewriting user content that happens to
 * contain the sentinel as text.
 *
 * Single source of truth shared between:
 *   - emit (`@barefootjs/jsx/ir-to-client-js/html-template.ts`)
 *   - production runtime (`@barefootjs/client/runtime/component.ts`)
 *   - CSR conformance harness (`@barefootjs/adapter-tests/src/csr-render.ts`)
 */
export const BF_PARENT_SCOPE_PLACEHOLDER = '__BF_PARENT_SCOPE__'

// ---------------------------------------------------------------------------
// Client-runtime seam names (router ↔ client `window` bridge)
// ---------------------------------------------------------------------------
//
// The optional client router (`@barefootjs/router`) reaches the client runtime
// through a few `window.__bf_*` function properties. The runtime *installs*
// them (`@barefootjs/client/runtime/streaming.ts`, `@barefootjs/client`'s
// `createSearchParams`) and the router *reads* them (`@barefootjs/router/seams.ts`),
// in different packages — so the names live here as the single source of truth.
// A rename is then a compile error on both sides instead of a silently-broken
// seam (the router would otherwise fall back to a dynamic import and mask the
// mismatch).

/** Re-hydrate the whole document. `window[BF_SEAM_HYDRATE]()`. */
export const BF_SEAM_HYDRATE = '__bf_hydrate'
/** Re-hydrate only a swapped subtree. `window[BF_SEAM_HYDRATE_WITHIN](root)`. */
export const BF_SEAM_HYDRATE_WITHIN = '__bf_hydrate_within'
/** Dispose the islands in a subtree. `window[BF_SEAM_DISPOSE_WITHIN](root)`. */
export const BF_SEAM_DISPOSE_WITHIN = '__bf_dispose_within'
/** Push a new query string into the env-signal getter returned by
 *  `createSearchParams()`. `window[BF_SEAM_PUSH_SEARCH](search)`. */
export const BF_SEAM_PUSH_SEARCH = '__bf_pushSearch'
/**
 * Imperative query-only navigation for `setSearchParams(...)`
 * (`createSearchParams()`, router v0.5). `window[BF_SEAM_NAV_SEARCH](search)`.
 *
 * The client's `setSearchParams` writes the new query through this seam so the
 * router can perform a soft, same-route navigation (history push + region
 * re-render) without `@barefootjs/client` importing the router. When no router
 * has installed the seam, `setSearchParams` falls back to a hard navigation —
 * "never worse than an MPA" — so the imperative write is correct standalone.
 */
export const BF_SEAM_NAV_SEARCH = '__bf_navSearch'
