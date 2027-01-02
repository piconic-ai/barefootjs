# @barefootjs/router

## 0.47.1

### Patch Changes

- Updated dependencies [9c72dd6]
- Updated dependencies [e2d2dac]
  - @barefootjs/shared@0.47.1

## 0.47.0

### Patch Changes

- @barefootjs/shared@0.47.0

## 0.46.0

### Patch Changes

- @barefootjs/shared@0.46.0

## 0.45.0

### Patch Changes

- @barefootjs/shared@0.45.0

## 0.44.0

### Patch Changes

- @barefootjs/shared@0.44.0

## 0.43.0

### Patch Changes

- 48e38bc: Hono renders no longer put a random suffix in a component's `bf-s`. A compiled component names itself with the new `bfScope` (`@barefootjs/hono/scope-ids`), which mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md): the same page renders to the same ids on every request, whichever async boundary settles first. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element, and an `:n` tag when it renders inside an async component or `BfAsync`. An id a host passes in (`__instanceId`) is used only when it belongs to the instance's own unit. Ids are random only for a compiled component stringified outside every render entry (`renderToHtml`, `renderToStream`, a `jsxRenderer` request). `@barefootjs/shared` exports `BF_PERMANENT` and `permanentKeyOf` (the router and the Hono runtime read a permanent node's key the same way), and `@barefootjs/jsx` exports `containsComponentCall`.
- 34fab54: `data-bf-permanent` nodes are now matched across the whole page on each navigation, not per swapped region. A permanent element that moves from one region to another keeps its live node (and its state and portals) instead of being disposed and recreated, and a permanent nested inside another kept permanent that the next page renders in a different region moves there instead of being duplicated. A live node is reused at most once per key. The placeholder renders fresh where the live node cannot move (it encloses the destination region, or the moves would form a cycle), and for every incoming copy of a key after the first.
- 39e4b11: A region swap now carries portals with the scopes that own them. A portaled element sits outside its owner's region (at the `<BfPortals />` outlet or under `document.body`), so a soft navigation used to leave the outgoing page's portals in the document and drop the incoming page's: after navigating, a dialog either opened nothing or opened the previous page's panel. The swap now moves the outgoing page's portals out with the old region, so they are disposed with their owners, and imports the incoming page's portals. A portaled child component (which names its owner in `bf-h`) is followed like an explicit `<Portal>` wrapper, and so is ownership through a portal (a scope inside a portal that owns another portal). A scope carried by the region element itself stays, with its portals; a morph-preserved `[data-bf-permanent]` node keeps its live portals, and portals owned by the shell are left alone.
  
  The region diff also counts a region's portals as its content, so a navigation that changes only a server-rendered panel behind an unchanged trigger swaps that region instead of keeping the previous page's panel. Portal ids (`bf-po`, `bf-pi`, `bf-pp`) are ignored by the diff, like scope ids.
- 7eda97b: A named region rendered inside a portal is now a boundary in the region diff, like a nested region. A change only inside it swaps that region alone, instead of also swapping the region that owns the portal and importing the inner region's portals twice. When both change, the outer swap carries the portal, and the inner region is not swapped a second time, unless morph keeps the portal (its owner is a matching `data-bf-permanent` node): then the inner region is swapped on its own. Which permanent nodes morph keeps is predicted with morph's own matching rules. A portal owned by a scope on a nested region element itself (directly or inside a portal) stays in the enclosing region's diff.
- ca06ea7: Pass only the outermost committed regions to `rehydrate`. A region inside a morph-kept `data-bf-permanent` node can be committed beside the region enclosing it, and a custom `rehydrate` that scans each subtree used to receive the inner region's freshly inserted nodes twice.
- Updated dependencies [8438ca4]
- Updated dependencies [07f6ae9]
- Updated dependencies [48e38bc]
- Updated dependencies [c01c807]
- Updated dependencies [1123ef1]
- Updated dependencies [a993335]
  - @barefootjs/shared@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [0263c60]
  - @barefootjs/shared@0.42.0

## 0.41.4

### Patch Changes

- Updated dependencies [f057fd4]
- Updated dependencies [16c1114]
- Updated dependencies [c9bc3a6]
  - @barefootjs/shared@0.41.4

## 0.41.3

### Patch Changes

- @barefootjs/shared@0.41.3

## 0.41.2

### Patch Changes

- @barefootjs/shared@0.41.2

## 0.41.1

### Patch Changes

- @barefootjs/shared@0.41.1

## 0.41.0

### Patch Changes

- @barefootjs/shared@0.41.0

## 0.40.2

### Patch Changes

- @barefootjs/shared@0.40.2

## 0.40.1

### Patch Changes

- @barefootjs/shared@0.40.1

## 0.40.0

### Patch Changes

- @barefootjs/shared@0.40.0

## 0.39.9

### Patch Changes

- @barefootjs/shared@0.39.9

## 0.39.8

### Patch Changes

- @barefootjs/shared@0.39.8

## 0.39.7

### Patch Changes

- @barefootjs/shared@0.39.7

## 0.39.6

### Patch Changes

- @barefootjs/shared@0.39.6

## 0.39.5

### Patch Changes

- @barefootjs/shared@0.39.5

## 0.39.4

### Patch Changes

- @barefootjs/shared@0.39.4

## 0.39.3

### Patch Changes

- @barefootjs/shared@0.39.3

## 0.39.2

### Patch Changes

- @barefootjs/shared@0.39.2

## 0.39.1

### Patch Changes

- @barefootjs/shared@0.39.1

## 0.39.0

### Patch Changes

- e8ff400: Add the async layer 0 invalidation bus (`spec/async.md` §7.4): `invalidate(prefixes)` and `onInvalidate(listener)` from `@barefootjs/shared`. The listener set lives on `globalThis` under a `Symbol.for` key, so separately bundled copies of the package share one bus. A running router now evicts its whole page cache on any invalidation, and a background refresh that started before the invalidation no longer writes its snapshot back.
- Updated dependencies [e8ff400]
  - @barefootjs/shared@0.39.0

## 0.38.0

### Patch Changes

- 551ddcc: Hard-navigate instead of swapping when the region id sets diverge and the incoming page's first region is not a root. Previously a live single-region page navigating to a page with sibling regions (e.g. a sidebar-less layout → a layout with a sidebar region) swapped the incoming sidebar's markup into the live page region.
- 283321a: After a swap of several sibling regions, focus now moves to the first swapped region that has a heading (falling back to the first swapped region), instead of always the first in document order. A layout can keep its navigation region before its content region — natural tab and landmark order — and focus still lands on the content's heading after a navigation.
- d47882a: A `popstate` that changes only the URL hash no longer triggers a navigation. Browsers fire `popstate` when a same-page `#anchor` link is followed and on back/forward between such entries; the router treated it as a route change, re-fetched the displayed page, swapped it back in (resetting island state) and scrolled to the top, undoing the anchor jump.
- 589e04c: Scroll to the top after a swap instantly. Under a page's `scroll-behavior: smooth`, `window.scrollTo(0, 0)` animated from the previous scroll position, so a navigation from far down a page first showed the new page from mid-way down.
- @barefootjs/shared@0.38.0

## 0.37.1

### Patch Changes

- @barefootjs/shared@0.37.1

## 0.37.0

### Patch Changes

- @barefootjs/shared@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies [231688e]
  - @barefootjs/shared@0.36.0

## 0.35.8

### Patch Changes

- @barefootjs/shared@0.35.8

## 0.35.7

### Patch Changes

- @barefootjs/shared@0.35.7

## 0.35.6

### Patch Changes

- @barefootjs/shared@0.35.6

## 0.35.5

### Patch Changes

- @barefootjs/shared@0.35.5

## 0.35.4

### Patch Changes

- @barefootjs/shared@0.35.4

## 0.35.3

### Patch Changes

- @barefootjs/shared@0.35.3

## 0.35.2

### Patch Changes

- @barefootjs/shared@0.35.2

## 0.35.1

### Patch Changes

- @barefootjs/shared@0.35.1

## 0.35.0

### Patch Changes

- @barefootjs/shared@0.35.0

## 0.34.0

### Patch Changes

- @barefootjs/shared@0.34.0

## 0.33.6

### Patch Changes

- @barefootjs/shared@0.33.6

## 0.33.5

### Patch Changes

- @barefootjs/shared@0.33.5

## 0.33.4

### Patch Changes

- @barefootjs/shared@0.33.4

## 0.33.3

### Patch Changes

- Updated dependencies [da77d25]
  - @barefootjs/shared@0.33.3

## 0.33.2

### Patch Changes

- @barefootjs/shared@0.33.2

## 0.33.1

### Patch Changes

- @barefootjs/shared@0.33.1

## 0.33.0

### Patch Changes

- @barefootjs/shared@0.33.0

## 0.32.0

### Patch Changes

- @barefootjs/shared@0.32.0

## 0.31.10

### Patch Changes

- @barefootjs/shared@0.31.10

## 0.31.9

### Patch Changes

- @barefootjs/shared@0.31.9

## 0.31.8

### Patch Changes

- @barefootjs/shared@0.31.8

## 0.31.7

### Patch Changes

- @barefootjs/shared@0.31.7

## 0.31.6

### Patch Changes

- @barefootjs/shared@0.31.6

## 0.31.5

### Patch Changes

- @barefootjs/shared@0.31.5

## 0.31.4

### Patch Changes

- @barefootjs/shared@0.31.4

## 0.31.3

### Patch Changes

- @barefootjs/shared@0.31.3

## 0.31.2

### Patch Changes

- @barefootjs/shared@0.31.2

## 0.31.1

### Patch Changes

- @barefootjs/shared@0.31.1

## 0.31.0

### Minor Changes

- 844ce9c: Remove the externals-importmap subsystem — `renderImportMapHtml`, `BfImportMap`, `TemplateAdapter.importMapInjection`

  `BfImportMap`'s built-in default mapped `@barefootjs/client` to
  `<base>/barefoot.js`. After the Vite migration no `barefoot.js` exists in
  any build output — the runtime is a content-hashed shared ESM chunk — so
  the component's default output pointed at a URL that never existed. It had
  zero production callers, and `renderImportMapHtml` had exactly one caller
  (`BfImportMap`) besides its own contract test. Every importmap the repo
  actually emits (`site/core/renderer.tsx`, `site/ui/renderer.tsx`, the CSR
  and xyflow docs examples) is, and always was, hand-written — this subsystem
  was dead weight pointing at broken output.

  This is a **breaking** change, bumped as a MINOR, not a major: BarefootJS is
  pre-1.0 (0.31.x), where a minor is the breaking-change slot under semver's
  §4, and 1.0 is a stability commitment this release does not make.

  ## Removed

  - **`@barefootjs/jsx`**: `renderImportMapHtml`, `ImportMapManifest`,
    `ExternalsManifest`, and the `./import-map` export subpath.
    `TemplateAdapter.importMapInjection`.
  - **`@barefootjs/hono`**: `BfImportMap` and `BfImportMapProps` from
    `@barefootjs/hono/app`. `BfScripts` and `BfDevReload` are unaffected.
  - **`importMapInjection` declarations** on every adapter that had one:
    blade, erb, go-template, hono, jinja, mojolicious, rust, twig, xslate.
    None of them read the field — only the adapter-tests contract test
    (also removed) did.

  ## Corrected alongside it

  `@barefootjs/router`'s `defaultRehydrate` / `defaultDispose` keep
  `'@barefootjs/client/runtime'` in a _variable_ so bundlers cannot resolve it —
  that is what keeps the client runtime an optional peer for a static-shell
  site. The comment there said the browser resolves it "through the page's
  import map", and the error message told users to make sure the runtime was
  "mapped in the page's import map". Neither is actionable: nothing emits such
  a map, and `BfImportMap` would have mapped that specifier to
  `<base>/barefoot.js`, which does not exist. The fallback is unreachable in a
  correctly-wired app anyway — `setupStreaming()` installs the
  `__bf_hydrate_within` / `__bf_dispose_within` seams the code checks first.
  The message now names that call instead.

  ## What to do instead

  An app that deliberately externalizes a dependency
  (`build.rollupOptions.external`) and loads it from a CDN hand-writes its
  own `<script type="importmap">`, the same way every importmap this repo
  actually ships already does. See `docs/core/advanced/xyflow-browser-bundle.md`
  for a worked example, including the two correctness rules that used to live
  only in the deleted `renderImportMapHtml` (escaping `<` inside the importmap
  JSON; `crossorigin` on a cross-origin `modulepreload`) — both now documented
  there, where the hand-written pattern is actually taught.

### Patch Changes

- @barefootjs/shared@0.31.0

## 0.30.6

### Patch Changes

- @barefootjs/shared@0.30.6

## 0.30.5

### Patch Changes

- @barefootjs/shared@0.30.5

## 0.30.4

### Patch Changes

- @barefootjs/shared@0.30.4

## 0.30.2

### Patch Changes

- @barefootjs/shared@0.30.2

## 0.30.1

### Patch Changes

- @barefootjs/shared@0.30.1

## 0.30.0

### Patch Changes

- 70a4923: Mark a region swap in flight with `data-bf-navigating`

  A swap commits the incoming markup and only _then_ re-hydrates it — and
  `defaultRehydrate`'s fallback reaches the runtime through
  `await import('@barefootjs/client/runtime')`. So "the element is in the DOM" and
  "the element is interactive" are two different moments, separated by a dynamic
  import, and nothing observable distinguished them.

  The consequence is a lost click. Wait for a swapped-in island to appear, click
  it, and on a loaded machine the handler is not attached yet: the event lands on
  server markup and vanishes with no error. The `hono` blog e2e was written
  exactly that way (`waitForSelector` then `click`) and failed intermittently on
  CI while passing locally — the failure looked like a flaky assertion and was
  actually this gap.

  `data-bf-navigating` on `<html>` now spans the whole swap sequence — dispose,
  module load, history, re-hydrate, focus — and is cleared in its `finally`. Only
  the CURRENT navigation clears it: a superseded one reaches its `finally` while
  the successor is still mid-swap, and clearing there would announce
  "interactive" over content still being rebuilt. Query-only navigations return
  before the sequence and never set it, because they re-render nothing.

  `NAVIGATING_ATTR` is exported so callers need not hard-code the string. Beyond
  tests it is the hook a loading indicator wants.

  - @barefootjs/shared@0.30.0

## 0.29.0

### Minor Changes

- 08d74c1: Reconcile `<head>` page metadata across a soft navigation

  A swap used to write `document.title` and nothing else in `<head>` — and only
  because the route announcement reads it. So a soft navigation left the previous
  route's `<meta name="description">`, `og:`/`twitter:` cards, and
  `<link rel="canonical">` in place: wrongness you cannot see in development,
  unlike the tab title.

  A swap now brings a **closed allowlist** of page metadata in line with the
  incoming document. It always runs — there is no flag to disable it. Present in
  both → replaced
  (skipped when the nodes are already equal, so metadata shared across routes
  causes no DOM churn); only incoming → added; only current → removed, so nothing
  leaks forward into later routes.

  | head node                                                                  | key                               |
  | -------------------------------------------------------------------------- | --------------------------------- |
  | `<meta name="description \| keywords \| robots \| author \| theme-color">` | `name`                            |
  | `<meta property="og:*">` / `<meta name="twitter:*">`                       | `name` or `property`              |
  | `<link rel="canonical \| alternate \| prev \| next">`                      | `rel` + `hreflang`/`type`/`media` |

  Anything outside that table is never read, replaced, or removed — runtime-
  injected analytics tags, CSP `<meta http-equiv>`, `<link rel=preconnect>`, and a
  multi-token `rel="alternate stylesheet"` are all safe by construction. Opt a
  node out with `data-bf-head="false"`.

  Head **resources** (`<link rel="stylesheet">`, `<script>`, `<style>`) remain
  untouched: a resource's lifetime isn't derivable from the incoming document, so
  route-scoped CSS belongs inside the region, where it enters and leaves with the
  swap.

### Patch Changes

- @barefootjs/shared@0.29.0

## 0.28.1

### Patch Changes

- @barefootjs/shared@0.28.1

## 0.28.0

### Patch Changes

- @barefootjs/shared@0.28.0

## 0.27.0

### Patch Changes

- @barefootjs/shared@0.27.0

## 0.26.4

### Patch Changes

- @barefootjs/shared@0.26.4

## 0.26.3

### Patch Changes

- @barefootjs/shared@0.26.3

## 0.26.2

### Patch Changes

- @barefootjs/shared@0.26.2

## 0.26.1

### Patch Changes

- @barefootjs/shared@0.26.1

## 0.26.0

### Patch Changes

- @barefootjs/shared@0.26.0

## 0.25.0

### Patch Changes

- @barefootjs/shared@0.25.0

## 0.24.1

### Patch Changes

- @barefootjs/shared@0.24.1

## 0.24.0

### Patch Changes

- @barefootjs/shared@0.24.0

## 0.23.0

### Patch Changes

- @barefootjs/shared@0.23.0

## 0.22.0

### Patch Changes

- @barefootjs/shared@0.22.0

## 0.21.4

### Patch Changes

- @barefootjs/shared@0.21.4

## 0.21.3

### Patch Changes

- @barefootjs/shared@0.21.3

## 0.21.2

### Patch Changes

- @barefootjs/shared@0.21.2

## 0.21.1

### Patch Changes

- @barefootjs/shared@0.21.1

## 0.21.0

### Patch Changes

- ea50cdc: Fix #2289: a fragment-rooted child component (`'use client'` component returning `<>…</>`) now hydrates with its parent's live props — callbacks and reactive getters included — instead of silently losing every function-valued prop.

  - `@barefootjs/client`: `$c` / `findSsrScopeBySlotIn` gain a comment-scope fallback (`findCommentChildScope`) that resolves a child declared by a `<!--bf-scope:<parentId>_<slotId>|h=…|m=…-->` marker, registers its proxy element, and hands it to `initChild` — so the child's init runs with the parent's real prop object rather than never running at all (the props JSON in the marker only ever carried the JSON-safe subset). `getCommentScopeBoundary` now honours a paired `<!--bf-/scope:<scopeId>-->` end marker so a fragment scope's queries stop at its real last root instead of leaking onto later parent-owned siblings (the reported misattached-aria symptom); HTML without the end marker falls back to the old heuristic.
  - `@barefootjs/shared`: new `BF_SCOPE_COMMENT_END_PREFIX` constant.
  - `@barefootjs/hono`, `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/twig`, `@barefootjs/xslate`, `@barefootjs/mojolicious`, `@barefootjs/blade`, `@barefootjs/rust`, `@barefootjs/php`, `@barefootjs/perl`: fragment-rooted templates emit the paired `bf-/scope` end marker after the fragment's last root.
  - `@barefootjs/router`: region diffing normalizes the new end marker's volatile scope id.

- Updated dependencies [ea50cdc]
  - @barefootjs/shared@0.21.0

## 0.20.0

### Patch Changes

- @barefootjs/shared@0.20.0

## 0.19.1

### Patch Changes

- @barefootjs/shared@0.19.1

## 0.19.0

### Patch Changes

- @barefootjs/shared@0.19.0

## 0.18.7

### Patch Changes

- @barefootjs/shared@0.18.7

## 0.18.6

### Patch Changes

- @barefootjs/shared@0.18.6

## 0.18.5

### Patch Changes

- Updated dependencies [7bd1762]
  - @barefootjs/shared@0.18.5

## 0.18.4

### Patch Changes

- Updated dependencies [23cc4dc]
  - @barefootjs/shared@0.18.4

## 0.18.3

### Patch Changes

- @barefootjs/shared@0.18.3

## 0.18.2

### Patch Changes

- @barefootjs/shared@0.18.2

## 0.18.1

### Patch Changes

- @barefootjs/shared@0.18.1

## 0.18.0

### Patch Changes

- @barefootjs/shared@0.18.0

## 0.17.1

### Patch Changes

- @barefootjs/shared@0.17.1

## 0.17.0

### Patch Changes

- Updated dependencies [c8c7d50]
  - @barefootjs/shared@0.17.0

## 0.16.0

### Patch Changes

- @barefootjs/shared@0.16.0

## 0.15.2

### Patch Changes

- @barefootjs/shared@0.15.2

## 0.15.1

### Patch Changes

- @barefootjs/shared@0.15.1

## 0.15.0

### Minor Changes

- 34e8613: New package `@barefootjs/router` — a backend-agnostic, progressively-enhanced partial-navigation router (spec/router.md **v0**). `startRouter()` intercepts same-origin navigations, fetches the ordinary full-page HTML any backend already returns (no protocol header), and swaps only the `[bf-region]` subtree — disposing and re-hydrating just the islands inside it while the shell stays mounted.

  - **Correct by default.** The client runtime is an optional peer; a static shell ships zero of it. When islands are present, `dispose`/`rehydrate` degrade through the same fallback chain (`window.__bf_*` seams → `@barefootjs/client/runtime`'s `disposeScope`/`rehydrateScope`) and never silently no-op — no opt-in setup step.
  - **Resilient navigation.** Last-wins across overlapping navigations; an SWR + LRU snapshot cache (promise-based, so a prefetch and click share one request; aging entries serve instantly and revalidate in the background; failures aren't cached); module-aware import-before-hydrate, deduped across navigations; redirect-aware history commits; `history.state` preserved on replace.
  - **Prefetch** on hover (dwell) / focus / pointerdown with `<link rel=modulepreload>`.
  - **Accessibility on swap**: focus moves into the new region (its first heading) and the route is announced via a polite live region.

  Scope is the v0 floor — a single authored region (the broadest `[bf-region]` match), "never worse than an MPA". `searchParams()` (v0.5) and compiler-derived nested regions (v2) build on this.

- 4da5c80: Persistence within a region (spec/router.md **v1**): `data-bf-permanent`. An element marked `<div data-bf-permanent="player">` keeps its **live** DOM node across a navigation — its state, media playback, scroll position, and already-hydrated reactive scope survive — instead of being disposed and recreated. (Focus is not among them: with the default `manageFocus: true` the router moves focus to the swapped region's heading after the swap, overriding focus inside a preserved node.) The live node is moved into the incoming tree (before the dispose walk, so it is spared) at the position of the matching marked element, keyed by the `data-bf-permanent` value (falling back to `id`) so the same logical element is recognised across the two page documents — idiomorph's id-keyed node reuse, scoped to the nodes the author marks.

  On by default and a no-op when nothing is marked (then a swap is exactly the previous `replaceChildren`); pass `morph: false` to force a plain swap.

- cdf428b: Compiler-derived nested / sibling regions (spec/router.md **v2**). When a fetched page exposes the same `bf-region` ids as the live document, the router now swaps only the **deepest regions whose owned content differs** instead of always replacing the single broadest region:

  - **Nested** `<Region>…<Region/>…</Region>` — a change confined to an inner region swaps only that inner region; the outer shell (and its island state, scroll, focus) persists. A change to the outer region's own content rebuilds it, and its nested regions ride along.
  - **Sibling** `<><Region/><Region/></>` — independent regions (master–detail): the region that changed swaps while the other keeps its live DOM/state. Both can swap in one navigation when both differ.

  A region's _owned_ content is compared with its nested `[bf-region]` subtrees masked out, so an outer region is left mounted when only an inner region changed. The match is keyed by the compiler's stable `bf-region="<file scope>:<index>"` id, so the same logical region is recognised across page documents. When the two documents' region-id sets don't line up (or an id collides), the router falls back to the single broadest-region swap — the v0 behaviour, never worse than before. All swaps remain synchronous-before-`await` (last-wins safe) and compose with `data-bf-permanent` morphing (v1).

### Patch Changes

- f90d05c: Normalize the random `scopeID` inside the Go template adapter's `bf-p` props attribute when diffing regions.

  The router already blanks the per-render scope id in `bf-s` / `bf-h` and the JS adapters' `bf-scope:` comment so a region isn't flagged as changed just because its island re-randomized its id. The Go template adapter instead carries props (including `scopeID`) in a `bf-p` attribute, which was left untouched — so a persistent sibling region whose island sits _inside_ the region element (e.g. a hand-authored `<aside bf-region>` sidebar) compared unequal on every navigation and got swapped, resetting its state. `ownedContentKey` now blanks the `scopeID` field in `bf-p` too (keeping every other prop, so a real prop change is still detected). No effect on the JS adapters, which don't emit `bf-p`.

- Updated dependencies [071a1a3]
  - @barefootjs/shared@0.15.0
