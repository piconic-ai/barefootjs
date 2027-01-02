# @barefootjs/shared

## 0.47.1

### Patch Changes

- 9c72dd6: An attribute written without a value (`<div data-active>`, `<p draggable>`) now renders `="true"` on every template adapter and in client-side rendering, as the Hono reference does. Names in the reference's boolean attribute set (`disabled`, `hidden`, …) still render as the name alone.
  
  This changes browser behaviour to match the reference: a bare `popover` or `alt` now gets the value `"true"`. Write `popover="auto"` or `alt=""` to keep the previous behaviour. Go still renders a bare `<script type>` by name.
- e2d2dac: A number in a `style` object now gets `px` in the browser and on every template adapter, as it does on Hono, so `style={{ width: 3 }}` is `width:3px` instead of the invalid `width:3`.
  
  Custom properties (`--*`) and properties that take a plain number (`lineHeight`, `zIndex`, `opacity`, their vendor-prefixed spellings, and the others React treats as unitless) get no unit, and a string is written as it is. Zero is written `0px`, as Hono writes it. An object-valued `style` in a spread also renders as CSS on Pebble instead of `[object Object]`.

## 0.47.0

No changes in this release.

## 0.46.0

No changes in this release.

## 0.45.0

No changes in this release.

## 0.44.0

No changes in this release.

## 0.43.0

### Minor Changes

- 8438ca4: `findScope` no longer takes a root component's scope element for the scope of a different component when the root's id suffix happens to begin with `s` and a digit (e.g. `Counter_s1x9ab`). A slot-derived scope id must now end in one or more `_s<N>` segments after a `Name_<suffix>` base (`TodoApp_xyz123_s5`, `TodoApp_xyz123_s5_s2`) instead of containing `_s<digit>` anywhere. The rule is `isSlotDerivedScopeId` in `@barefootjs/shared`, used by the client runtime and by the code the compiler's test adapter generates. It scans the id once from the end, in time linear in its length.
- 07f6ae9: An interactive component that Hono renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node, or placed there by a layout) is now an independent root (spec/scope-ids.md "Ownership across units"): no `bf-h` / `bf-m`, a root marker and a `bf-p` of its own, so the router can replace the region or keep the node without asking a host that is gone or already initialized. An instance in the same unit as its host keeps its host link as before. A function, a signal or a memo given to an independent root now throws at render (`TypeError`, naming the component, the prop and the unit, with the ways out) where the compiler marked the call or the callee received a function; BF121 still reports it at build time where the compiler can prove it. `bfScope` takes the host link and the call's unsendable props, and `__bfUnsendable` joins the hydration props a compiled component accepts. Output changes for a child across a unit boundary: it no longer carries `bf-h` / `bf-m`. `@barefootjs/shared` exports `describeScopeUnit`, `ownershipWaysOut` and `unsendableCrossingMessage`, the words both errors use. The callee checks the props the caller passed, before defaults: a handler marked by name that holds `undefined` crosses nothing, and a function that arrives through a spread is refused. An independent root carries `bf-call`, the id its host would have given the call (`<host scope id>_<slot>`); `@barefootjs/shared` exports `BF_CALL`. `@barefootjs/client` keeps a server-rendered independent root when the first hydration rebuilds the conditional that holds it, fragment or element (the node is moved, not rebuilt as a hosted child), matching it to its call by `bf-call` and never by component name or order, and drops the host-link fallback of `$c` / `findCommentChildScope`: a child in another unit carries no host link, so nothing looks it up through one.
- c01c807: `<Region>` works in a hand-written hono/jsx template (a `jsxRenderer` shell or a page rendered with `renderToHtml`), not only in a compiled tree. There it renders through a renderer `@barefootjs/hono` publishes, needs an explicit `id`, and supports `asChild` like the compiled form: `<Region id="nav" asChild><aside>…</aside></Region>` renders `<aside bf-region="nav">`. A missing or invalid id, or `asChild` without exactly one HTML element child, throws at render. `isValidRegionId` in `@barefootjs/shared` is the id rule the compiler and the runtime renderer share. `@barefootjs/hono` now requires `@barefootjs/shared` 0.43.0 or later as a peer, the first release with `isValidRegionId`.
- 1123ef1: Add the reference for deterministic, position-only scope ids (`spec/scope-ids.md`): `fnv1a32`, `rowPath`, `rowKeyText`, `escapeUnitName`, `unitTag`, `asyncTag`, `scopeId`, `scopeIdInput`, `mintScopeId` and `browserScopeId`, with `DOCUMENT_UNIT` and the `ScopePosition`, `ScopeUnit` and `ScopeRowKey` types. An id carries the tag of the unit it was minted in (the document, a region, a permanent node, a fragment), so ids from different units never coincide in a document the router assembles, and the ordinal of each async boundary around it, so ids do not depend on which promise settles first. Nothing uses them yet; the adapters adopt them in later releases.

### Patch Changes

- 48e38bc: Hono renders no longer put a random suffix in a component's `bf-s`. A compiled component names itself with the new `bfScope` (`@barefootjs/hono/scope-ids`), which mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md): the same page renders to the same ids on every request, whichever async boundary settles first. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element, and an `:n` tag when it renders inside an async component or `BfAsync`. An id a host passes in (`__instanceId`) is used only when it belongs to the instance's own unit. Ids are random only for a compiled component stringified outside every render entry (`renderToHtml`, `renderToStream`, a `jsxRenderer` request). `@barefootjs/shared` exports `BF_PERMANENT` and `permanentKeyOf` (the router and the Hono runtime read a permanent node's key the same way), and `@barefootjs/jsx` exports `containsComponentCall`.
- a993335: The compiler's file scope, and so a `<Region>`'s `bf-region` id, a private component's client registry key and every server scope id that names a region, is now a hash of the source path relative to the project root, no longer of the absolute path of the checkout that built it. `compileJSX` takes a new `projectRoot` option and `computeFileScope(path, projectRoot?)` a second argument; `@barefootjs/vite` passes Vite's resolved `config.root`. One source tree now builds to the same bytes at any checkout path, so a committed generated file that embeds a region id (the Go integrations' `components.go`) stops changing with where it was built.
  
  Breaking, once: region ids and private-component registry keys change for every project built through `@barefootjs/vite`, because their input changes from an absolute to a relative path. Ids written by an earlier build do not match a new build's (a page cached across the upgrade swaps its regions once). A file outside the root hashes its `..` path from the root; a compile with no `projectRoot` hashes the path as given, as before.

## 0.42.0

### Patch Changes

- 0263c60: An attribute written after an open spread now overrides the spread's value for that attribute when the bag holds it under a React-style key: `<label {...rest} htmlFor="y">` with `rest.htmlFor` set renders one `for="y"` on Hono, where it rendered `for="f" for="y"` before. This also applies to the other keys Hono renames in a spread (`httpEquiv`, `crossOrigin`, `itemProp`, `fetchPriority`, `noModule`, `formAction`) to a key that spells the attribute in another letter case (`tabIndex` beside a later `tabIndex={3}`, `viewbox` beside a later SVG `viewBox`), and to a spread of a props object whose type admits undeclared keys (`props: Record<string, unknown>`). A spread written after the attribute still wins over it, on the server, at hydration and after a prop update. Hydration no longer re-applies the bag's value over the later attribute, and the client template renders the attribute once. A later expression that evaluates to `undefined` now removes the bag's value, as JSX does. The template adapters still render both values for an open bag; that case is tracked in the known-limitation registry.

## 0.41.4

### Patch Changes

- f057fd4: The text of an HTML `<style>` or `<script>` element is no longer HTML-escaped. The HTML parser decodes no character reference in these elements, so `<style>{'a[href="x"] > b { color: red }'}</style>` used to reach the CSS parser as `a[href=&quot;x&quot;] &gt; b`, on the server render, in the client template and after a reactive update alike. A static or dynamic child now prints as written on every adapter. Each `<` that could begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each `&` that could begin a character reference (one followed by an ASCII letter or `#`) is rewritten to an escape CSS and JavaScript / JSON read back as the same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a `<script>`. The rewrite is applied to the element's whole text in one call, after its text and expression children are joined, so a value cannot close the element or open a tag after it, whether the sequence sits in one child, is spelled across children (`<style>{'<'}{value}</style>`), or the element ends up in SVG / MathML content, where its text is parsed as markup and character references are decoded. `<textarea>` and `<title>` decode references and keep the HTML escape. A backslash already in front of such a character is honoured: `"\<b"` stays the string `<b` (the escape replaces the backslash and the character together; after an even run of backslashes it is inserted).
  
  A `<` or `&` used as an operator directly before a letter outside a string (`i<n`, `a&&b`) is rewritten too; write it with a space (`i < n`, `a && b`). Code that must be emitted byte for byte goes through `dangerouslySetInnerHTML`. A data block that holds markup (`<script type="text/template">`) cannot be written through a child; use `dangerouslySetInnerHTML`.
  
  The IR lists that text as `IRElement.rawTextContent` (decided once in `raw-text-host.ts`), `@barefootjs/shared` exports the encoder as `escapeRawText`, and each backend runtime gains the matching `raw_text(tag, parts)` helper, so a compiled template needs the runtime released with it. go-template prints literal text this way and still refuses a dynamic child of these elements (BF101).
  
  Reading the component's `children` in a `<style>` / `<script>` (`<style>{children}</style>`) is now refused with BF101: the children arrive as rendered, HTML-escaped markup, which cannot be turned back into the text they were written as. Pass the text as a prop instead.
- 16c1114: A spread bag key now renders with the attribute name the Hono reference gives it. Pebble's `spread_attrs` renamed no key, so an open rest bag's `className` rendered as `className="..."`; it now renames the same eight React-style keys Hono does (`className` → `class`, `htmlFor` → `for`, `crossOrigin`, `httpEquiv`, `itemProp`, `fetchPriority`, `noModule`, `formAction`) and writes every other key as it is. On every template adapter, a closed rest spread (`{...rest}` whose keys come from the props type) or a local object const spread rendered `htmlFor` (and the other six names) as written, renaming only `className`; the expanded keys now go through the same shared table (`SPREAD_KEY_ATTR_NAMES` in `@barefootjs/shared`).
  
  The last write of a renamed key now wins exactly once in the shapes below. A literal written before an open spread (`<label htmlFor="x" {...rest}>`) is dropped when the bag carries `htmlFor` (also `className`, `httpEquiv`, and on Pebble, whose spread helper renames all eight, `crossOrigin` and the rest; adapters declare this as `TemplateAdapter.spreadKeyRenames`), instead of rendering two `for` attributes of which a browser keeps the literal; the same guard applies to a literal folded into a closed rest spread's key before an open spread, and reads a bag that may be omitted nullish-safely (`bag?.title`). A literal written after a closed rest spread (`<label {...rest} htmlFor="x">`, also `className`) drops that key from the spread's expansion, so the element renders `for="x"` once; a client-only (`/* @client */`) attribute after the spread leaves the rest's value in place.
- c9bc3a6: A literal attribute before a spread whose bag carries the same attribute under another JSX key now renders once, with the spread's value, as JS spread order requires. On Hono and Pebble this covers a key that spells the attribute in another letter case (`<p tabIndex="1" {...rest}>` with `rest.tabIndex`), which a browser takes for the same attribute; on Hono it also covers a key the spread renames (`htmlFor` beside `for`, `crossOrigin` beside `crossorigin`), which rendered twice before. A literal that spells a closed rest's key in another letter case (`tabindex="1"` beside a rest declaring `tabIndex`) is now merged with it on every adapter, before or after the spread. Names are compared as the HTML tokenizer compares them, folding only the ASCII letters, and only where the attribute a key renders as is certain: a boolean attribute (`hidden`, `readonly`) and an SVG key the reference kebab-cases (`strokeWidth`) keep matching by their exact name, and two keys of one closed rest that differ only in case stay separate writes. A later open bag that writes the attribute now replaces a closed rest's key whether the caller passed it or the literal fallback applies.

## 0.41.3

No changes in this release.

## 0.41.2

No changes in this release.

## 0.41.1

No changes in this release.

## 0.41.0

No changes in this release.

## 0.40.2

No changes in this release.

## 0.40.1

No changes in this release.

## 0.40.0

No changes in this release.

## 0.39.9

No changes in this release.

## 0.39.8

No changes in this release.

## 0.39.7

No changes in this release.

## 0.39.6

No changes in this release.

## 0.39.5

No changes in this release.

## 0.39.4

No changes in this release.

## 0.39.3

No changes in this release.

## 0.39.2

No changes in this release.

## 0.39.1

No changes in this release.

## 0.39.0

### Minor Changes

- e8ff400: Add the async layer 0 invalidation bus (`spec/async.md` §7.4): `invalidate(prefixes)` and `onInvalidate(listener)` from `@barefootjs/shared`. The listener set lives on `globalThis` under a `Symbol.for` key, so separately bundled copies of the package share one bus. A running router now evicts its whole page cache on any invalidation, and a background refresh that started before the invalidation no longer writes its snapshot back.

## 0.38.0

No changes in this release.

## 0.37.1

No changes in this release.

## 0.37.0

No changes in this release.

## 0.36.0

### Patch Changes

- 231688e: Tag every public export of the documented surfaces with `@since` / `@stability` / `@example` JSDoc tags (or `@internal`), the source of the new generated API reference (`docs/core/advanced/api-reference.md`, `scripts/generate-api-reference.ts`) — one linkable section per API with its example.
  
  The `beta` tier is scoped to what a component author actually writes, measured against authored call sites in `ui/` / `site/` / `integrations/`: `@barefootjs/client`'s `provideContext`, `forwardProps` and `unwrap` are compiler ABI (emitted from `@barefootjs/client/runtime`, zero authored imports) and are now `@internal`; `createRoot`, `createSelector` and `splitProps` are `alpha`; the three portal helpers `isSSRPortal`, `findSiblingSlot` and `cleanupPortalPlaceholder` are `beta`, since `createPortal` is unusable in an SSR app without the first and the other two have authored call sites in six `ui/` components and a docs page respectively. No export was added or removed.
  
  The reference also covers the two APIs an app calls itself on the browser-only `@barefootjs/client/runtime` entry — `render` (CSR) and `setupStreaming` — which are now tagged `beta`. They stay on that entry rather than moving to `@barefootjs/client`, whose root must remain safe to import from a server bundle.
  
  `@barefootjs/jsx` additionally exports the compiler's two directive spellings as constants (`USE_CLIENT_DIRECTIVE`, `CLIENT_EXPRESSION_DIRECTIVE`) from a new `directives.ts` that every detection site now reads instead of repeating the literal. Comments and docs only — no behavior change.

## 0.35.8

No changes in this release.

## 0.35.7

No changes in this release.

## 0.35.6

No changes in this release.

## 0.35.5

No changes in this release.

## 0.35.4

No changes in this release.

## 0.35.3

No changes in this release.

## 0.35.2

No changes in this release.

## 0.35.1

No changes in this release.

## 0.35.0

No changes in this release.

## 0.34.0

No changes in this release.

## 0.33.6

No changes in this release.

## 0.33.5

No changes in this release.

## 0.33.4

## 0.33.3

### Patch Changes

- da77d25: Collapse the row-key attribute (`data-key` / `data-key-N`) onto one IR-resolved field, `IRElement.keyAttr`, fixing #2753's two measured shapes: the client runtime stamping a positional-index `data-key` onto an unkeyed loop's rows that SSR never emits (Shape A), and the client stamping a second, plain `data-key` alongside SSR's depth-suffixed `data-key-N` on a nested loop's rows (Shape B).
  
  `IRElement.keyAttr` replaces the `carriesDataKey` boolean (#2732/#2744) and is now the single decision every adapter and the client runtime reads, resolved once in `jsx-to-ir.ts`:
  
  - Mechanism 1 (`applyLoopKeyAttr`): an element directly inside a `.map()` this component compiles inline gets `{ name: keyAttrName(loop.depth), value: <the key expression> }` — absent entirely for an unkeyed loop.
  - Mechanism 2 (`resolveRootKeyAttr` + the existing `markDataKeyCarrier`): one of this component's own possible render roots (a plain element/if-statement-branch root, or a `needsScopeComment` fragment's first eligible element) gets `{ name: 'data-key' }` (no local value) to relay a key its OWN caller supplies at runtime.
  
  All 9 SSR adapters now emit from `element.keyAttr` alone. Deleted per-adapter duplication this replaces: Hono's `loopKeyStack` (a mutated stack of loop keys) and its parallel `carriesDataKey`/`__dataKey` branch; every one of the other 8 adapters' `currentLoopKeyDepth` field (Go template: `loopKeyDepthStack`) and their `attr.name === 'key'` rewrite in `renderAttributes`; and the `rootScopeNodes`/`collectRootScopeNodes` duplication (byte-identical across 8 `lib/ir-scope.ts` copies) that fed each adapter's own `carriesDataKey` gate — that walk now lives once, in `jsx-to-ir.ts`'s `resolveRootKeyAttr`.
  
  On the client runtime side (`map-array.ts`, `map-array-lazy.ts`, `component.ts`), every `data-key` stamp is now gated on the loop actually being keyed (`getKey` non-null) and reads/writes the SAME compiler-resolved attribute NAME (a new `keyAttrName` parameter, defaulting to `'data-key'` so every depth-0 call site is unchanged) instead of a hardcoded `BF_KEY`. An unkeyed loop's rows are never touched at all — `mapArray` keeps positional identity in its own `scopes` Map. The stale hydration-detection check this replaced (`!existingRanges[0]?.primaryEl.hasAttribute('data-key') || scopes.size === 0`) was already vacuous (`scopes` is always empty the one time that line runs); the new signal is simply `existingRanges.length > 0`.

## 0.33.2

## 0.33.1

## 0.33.0

## 0.32.0

## 0.31.10

## 0.31.9

## 0.31.8

## 0.31.7

## 0.31.6

## 0.31.5

## 0.31.4

## 0.31.3

## 0.31.2

## 0.31.1

## 0.31.0

## 0.30.6

## 0.30.5

## 0.30.4

## 0.30.2

## 0.30.1

## 0.30.0

## 0.29.0

## 0.28.1

## 0.28.0

## 0.27.0

## 0.26.4

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

## 0.25.0

## 0.24.1

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.4

## 0.21.3

## 0.21.2

## 0.21.1

## 0.21.0

### Patch Changes

- ea50cdc: Fix #2289: a fragment-rooted child component (`'use client'` component returning `<>…</>`) now hydrates with its parent's live props — callbacks and reactive getters included — instead of silently losing every function-valued prop.

  - `@barefootjs/client`: `$c` / `findSsrScopeBySlotIn` gain a comment-scope fallback (`findCommentChildScope`) that resolves a child declared by a `<!--bf-scope:<parentId>_<slotId>|h=…|m=…-->` marker, registers its proxy element, and hands it to `initChild` — so the child's init runs with the parent's real prop object rather than never running at all (the props JSON in the marker only ever carried the JSON-safe subset). `getCommentScopeBoundary` now honours a paired `<!--bf-/scope:<scopeId>-->` end marker so a fragment scope's queries stop at its real last root instead of leaking onto later parent-owned siblings (the reported misattached-aria symptom); HTML without the end marker falls back to the old heuristic.
  - `@barefootjs/shared`: new `BF_SCOPE_COMMENT_END_PREFIX` constant.
  - `@barefootjs/hono`, `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/twig`, `@barefootjs/xslate`, `@barefootjs/mojolicious`, `@barefootjs/blade`, `@barefootjs/rust`, `@barefootjs/php`, `@barefootjs/perl`: fragment-rooted templates emit the paired `bf-/scope` end marker after the fragment's last root.
  - `@barefootjs/router`: region diffing normalizes the new end marker's volatile scope id.

## 0.20.0

## 0.19.1

## 0.19.0

## 0.18.7

## 0.18.6

## 0.18.5

### Patch Changes

- 7bd1762: Decode JSX character references in Phase 1 and escape static content on emit. JSX defines `&copy;` in literal text (and in quoted attribute values) as the character `©` — Babel, esbuild, and TypeScript's JSX emit all decode at parse time — but the compiler carried the RAW source text through the IR, so every template adapter re-emitted the undecoded entity (`html-entity-text` divergence) and none escaped HTML metacharacters in static attribute values (`static-attr-escape`: `title="Fish & Chips"` reached the output unescaped). Phase 1 now decodes via the new `decodeEntities` (`@barefootjs/shared`; numeric references fully, named references from a curated table — unknown names degrade consistently on every backend), so `IRText.value` and static attribute values carry the semantics. Emission escapes per context: the eight template adapters and the client-JS `innerHTML` template builders route static text and attribute values through the shared `escapeHtml` (`& < > "`), and the Hono adapter re-encodes for JSX source (adding `{`/`}`). Both fixtures graduate from all eight adapters' `renderDivergences` declarations and from the CSR conformance skip list.

## 0.18.4

### Patch Changes

- 23cc4dc: Normalize intrinsic-element attribute names ONCE in Phase 1: `IRAttribute.name` now carries the HTML/SVG attribute name, so every adapter emits it verbatim. The shared `dom-prop` classifier grows an `HTML_CAMEL_ALIASES` table (React-style camelCase → HTML: `tabIndex` → `tabindex`, `maxLength` → `maxlength`, `autoComplete` → `autocomplete`, `readOnly` → the boolean `readonly`, `spellCheck` → the enumerated `spellcheck`, …) consulted by both `toHTMLAttrName` (now applied in `jsx-to-ir`'s `processAttributes`) and `toHTMLAttrNameRuntime` (spread paths). Previously each adapter mapped at most `className` → `class` itself and every other alias leaked into the emitted HTML as an unknown attribute the browser ignores — `htmlFor` never became `for` (broken label association on template backends), `readOnly` rendered as `readOnly="true"` vs bare presence depending on backend, and SVG `strokeWidth`/`strokeLinecap` passed through unmapped. Component props (`IRProp`) keep the user's API names; unknown names (`data-*`, custom-element attributes, `viewBox`-style case-sensitive SVG XML names) pass through unchanged. The `camelcase-attributes`, `svg-icon`, and `boolean-attr-literals` fixtures graduate from every adapter's `renderDivergences` declaration and the CSR skip list.

## 0.18.3

## 0.18.2

## 0.18.1

## 0.18.0

## 0.17.1

## 0.17.0

### Patch Changes

- c8c7d50: Recognize the `searchParams` env signal structurally via `createSearchParams()` (#2057, part 1).

  The request-scoped query env signal is now a `createSignal`-shaped factory the compiler recognizes by structure, removing the `searchParams` name allow-list from the compiler core:

  ```tsx
  // before
  import { searchParams } from "@barefootjs/client";
  searchParams().get("sort");

  // after
  import { createSearchParams } from "@barefootjs/client";
  const [searchParams, setSearchParams] = createSearchParams();
  searchParams().get("sort"); // reactive read
  setSearchParams({ sort: "price" }); // single imperative navigation path
  ```

  Because `searchParams` is now a real signal getter, it lands in the fold purity oracle and reactive-getter set structurally — the clean fix for the fold-oracle special-casing (superseding the reverted #2055) with no name allow-list.

  - `@barefootjs/client`: **breaking** — the bare `searchParams` export is replaced by `createSearchParams()`, which returns a `[getter, setter]` tuple. The getter is the request-scoped query reader (unchanged SSR + client resolution); `setSearchParams(next)` is the single imperative navigation path (soft same-route nav via the router seam, hard-nav fallback otherwise), replacing the confusing mutable-`URLSearchParams` write path. `SearchParamsInit` accepts a query string, `URLSearchParams`, or a record.
  - `@barefootjs/jsx`: `createSearchParams` is a recognized signal primitive tagged with an `envReader` key on `SignalInfo`; `CLIENT_EXPORTS` swaps `searchParams` for `createSearchParams`; env-signal recognition flows from IR structure, not import names. Codegen keeps env signals out of normal value/field emission while leaving them in the reactivity graph.
  - `@barefootjs/shared`: new `BF_SEAM_NAV_SEARCH` seam for imperative query navigation.
  - Adapters (`go-template`, `hono`, `mojolicious`, `xslate`): env-signal reader lowering keys off signal structure instead of the import name; the per-request reader binding (`bf.SearchParams` / `$searchParams`) is unchanged.

  Migration: replace `import { searchParams } from '@barefootjs/client'` + `searchParams()` with `import { createSearchParams } from '@barefootjs/client'` + `const [searchParams] = createSearchParams()`, and use `setSearchParams(...)` for imperative query navigation.

## 0.16.0

## 0.15.2

## 0.15.1

## 0.15.0

### Minor Changes

- 071a1a3: `<Region>` now lowers to a `bf-region` page-lifecycle boundary (spec/router.md), the smallest end-to-end proof for the router RFC's compiler-derived nested regions. Following the `<Async>` built-in precedent, the compiler recognises `<Region>` (and its self-closing form) by tag name and lowers it to a wrapper `<div>` carrying a deterministic `bf-region="<file scope>:<index>"` id — the `computeFileScope` FNV hash of the source path plus a per-file structural index. Because a layout compiles to one shared partial, every page composing it emits the _same_ id, which is what a client router matches a region on across page documents.

  The id is a static string, so all four adapters (Hono, Go template, Mojolicious, Xslate) emit byte-identical `bf-region="<id>"` markers — no per-adapter template interpolation. Covered by a cross-adapter conformance fixture (`region-boundary`) in addition to the Hono-only emit assertion in `packages/jsx`.

  Recognition is by capitalized tag name; import-scoped disambiguation, a runtime `<Region>` export, nested/sibling runtime diffing, and the scope-ownership dispose/rehydrate path are follow-ups.

## 0.14.0

## 0.13.0

## 0.12.0

## 0.11.0

### Minor Changes

- 07b95ad: Add the SR2 event collector and SR4 IR join for `bf debug profile` (#1690).

  - **`@barefootjs/shared`**: `ProfilerEvent` / `ProfilerEventType` — the
    normalized event wire contract shared by the runtime producer and the jsx
    consumer. It lives in `shared` (built first, depended on by both) so the
    jsx↔client peer relationship stays free of a build-order cycle.
  - **`@barefootjs/client`**: `createRecordingSink()` (SR2) — turns the raw
    `ProfilerEventSink` callbacks (SR1) into a flat, ordered, **turn-stamped**
    event log. It tracks the `beginTurn`/`endTurn` stack (SR3) and stamps every
    event with the handler id in scope, so per-turn metrics need no microtask
    guesswork.
  - **`@barefootjs/jsx`**: `buildIdIndex(graph)` + `joinProfilerEvents(events,
index)` (SR4) — resolve each event's compiler-assigned id to its source-mapped
    IR node (signals/memos/effects, including controlled-signal sync effects).
    Unresolved ids are surfaced as coverage gaps, never dropped (SR4 invariant).

  These are the substrate the v1 analyses (hot subscribers / wasted re-runs /
  batch advisor) consume next. Dev-only; no effect on production builds (SR8).

- 7079ca0: Count turn _invocations_, not handler ids, in profiler metrics (#1690).

  Dogfooding a list whose rows share one `onClick` revealed that firing the same
  handler N times (clicking N rows) collapsed into a single "turn" — because
  events were keyed by the handler-id string. That inflated `runsPerTurn` and
  batch-advisor savings (N interactions summed into one turn).

  `ProfilerEvent` now carries `turnSeq` (a unique per-invocation counter the
  recording sink stamps at each `beginTurn`). The analyses count distinct turns by
  `turnSeq`: hot-subscribers `runsPerTurn` divides by real invocations, the batch
  advisor evaluates each invocation separately (reporting the worst per handler),
  and `report.turns` reflects interactions while `coverage.handlersFired` still
  counts distinct handlers. A 3-row list now reads `turns: 3, handlers: 1/1`
  (was `turns: 1`).

- 1919a0c: Add the wasted-re-runs analysis — v1 (#1690, §4.2.2).

  A reactive effect/memo that re-ran but produced output identical to its
  previous run did removable work — the complement to hot subscribers (where the
  cost is, vs. how much of it is removable).

  - **Fingerprint (SR1, dev-only/SR8):** new optional `effectOutput(id, changed)`
    sink method on the SR2 stream. The runtime aggregates a per-run output verdict
    via `__bfReportOutput` (flushed once at run exit): memos compare the recomputed
    value by `Object.is`; text bindings (`__bfText`) compare the written string —
    and a stale-element cleanup counts as a real DOM change. A run with no
    fingerprint emits no event and isn't counted. `effectOutput` is optional on the
    exported `ProfilerEventSink`, so a pre-existing custom sink stays valid.
  - **Analysis (SR2 + SR4):** `analyzeWastedReReruns` / `formatWastedReReruns`,
    `wasted = wastedRuns / totalRuns`, joined to IR source loc and ranked by
    removable cost then ratio (deterministic). Surfaced in `buildProfileReport` /
    `formatProfileReport` (text + `--json`) behind the new `--wasted-pct` flag
    (default 50%).

## 0.10.1

## 0.10.0

## 0.9.6

## 0.9.5

## 0.9.4

## 0.9.3

## 0.9.2

## 0.9.1

## 0.9.0

## 0.8.0

## 0.7.0

## 0.6.1

## 0.6.0

## 0.5.3

### Patch Changes

- d87144d: Handle `dangerouslySetInnerHTML` arriving through a spread/rest object in the runtime spread helpers (follow-up to the explicit-attribute support in #1704). `classifyDOMProp` now classifies it as a dedicated `innerHTML` kind; `spreadAttrs` skips it (so a spread carrying it no longer serialises a bogus `dangerouslySetInnerHTML="[object Object]"` attribute), and `applyRestAttrs` assigns the raw `el.innerHTML = value.__html` (the escape hatch) instead of `setAttribute`.

## 0.5.2

## 0.5.1

### Patch Changes

- 113a17c: Reactive whole-item conditionals in loops (#1665).

  `arr.map(t => cond(t) && <li/>)` (and `cond ? <li/> : null`, `expr || <li/>`,
  `expr ?? <li/>`) makes the conditional the entire loop item, so an item renders
  0-or-1 element per pass. Previously this either threw at hydration (the loop's
  children stayed empty and the whole `.map(...)` was emitted verbatim as
  reactive text — uncompiled inline JSX, undeclared module-level helpers) or, once
  compiled, crashed at runtime (`firstElementChild.cloneNode` on a null element)
  or froze at its server-rendered value.

  This is now fully reactive, with identical behaviour whether the array is a
  `const` or a `signal()`:

  - **Runtime** — new `mapArrayAnchored` tracks each item by an always-present
    `<!--bf-loop-i:KEY-->` anchor comment (not a root element, which the item may
    not have); content lives between the anchor and the next anchor / loop end and
    is derived from the live DOM range each pass. `insert()` accepts the anchor as
    its scope so a whole-item conditional toggles range-scoped to its own item.
  - **Compiler** — detect the whole-item conditional, hoist the key from the
    rendering branch, emit per-item anchors plus a `mapArrayAnchored` renderItem;
    static-array bodies route through the same path. Logical (`&&`/`||`/`??`) and
    ternary JSX-helper map bodies are inlined, and BF023 now requires a key on
    those bodies.
  - **SSR adapters** — Hono, Go, and Mojo emit the per-item `bf-loop-i:KEY` anchor
    so server-rendered lists hydrate. Hono also emits `data-key` on the
    conditional branch's loop-item root, matching Go / CSR.

  Both-branch-element ternaries (`cond ? <A/> : <B/>`) render exactly one element
  and keep their existing `mapArray` path.

## 0.5.0

## 0.4.0

## 0.3.0

## 0.2.0

### Patch Changes

- 2313724: Fix classifyDOMProp review issues: strict event detection, boolean attr DOM property handling, immutable BOOLEAN_ATTRS export
- bac95e6: Extract classifyDOMProp as single source of truth for DOM attribute vs JSX prop classification

## 0.1.3

## 0.1.2

## 0.1.1

### Patch Changes

- c896b8b: Fix published packages: resolve workspace:\* and point exports to dist/
