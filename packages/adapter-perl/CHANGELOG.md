# @barefootjs/perl

## 0.47.1

### Patch Changes

- 7caf76b: `Math.round` now matches JavaScript on the template adapters. Go rounded a negative half away from zero (`Math.round(-2.5)` rendered `-3`, now `-2`). Every runtime now rounds `0.49999999999999994` down and leaves odd integers above 2^52 unchanged, and the Perl, Ruby, Python, PHP, Java and Rust runtimes keep the sign of a zero result, so `1 / Math.round(-0.4)` renders `-Infinity`.
- 17224ee: `.replace` and `.replaceAll` with a string pattern now expand `$` patterns in the replacement on the template adapters, as JavaScript and Hono do. `$$` becomes `$`, `$&` the match, `` $` `` the text before it and `$'` the text after it; `$1` and `$<name>` stay literal, since a string pattern has no captures.
  
  **Breaking.** These sequences were rendered literally before. To keep a literal `$` before `$`, `&`, a backquote or an apostrophe, write it as `$$` (`'$$&'` renders `$&`).
- 1e122c7: An object-valued `style` in a spread, and in the browser every `style` object, now applies the same property-name and string-value checks as Hono, leaving out the declarations those checks reject. The other declarations are written as before. This is parity with Hono, not a general guarantee for untrusted CSS values.
- e2d2dac: A number in a `style` object now gets `px` in the browser and on every template adapter, as it does on Hono, so `style={{ width: 3 }}` is `width:3px` instead of the invalid `width:3`.
  
  Custom properties (`--*`) and properties that take a plain number (`lineHeight`, `zIndex`, `opacity`, their vendor-prefixed spellings, and the others React treats as unitless) get no unit, and a string is written as it is. Zero is written `0px`, as Hono writes it. An object-valued `style` in a spread also renders as CSS on Pebble instead of `[object Object]`.
- 8d64b0a: Server-rendered `toFixed()` now shows the same digits as JavaScript. Some values just below a midpoint were rounded up (`(0.015).toFixed(2)` rendered "0.02", JavaScript says "0.01"), negative midpoints rounded the wrong way (`(-2.5).toFixed(0)` rendered "-2", not "-3"), and a negative value rounding to zero lost its sign.

## 0.47.0

### Patch Changes

- d94b051: Attribute values are now escaped consistently, including JSX a component receives as a prop or as `children` and then uses in an attribute.
  
  Rebuild your templates and update the runtime in the same step: compiled templates call a new runtime helper, `attr_value`. JSX rendered as element content is unchanged. On Twig, Blade and Pebble, a template literal or `+` over received JSX now reads its HTML, where it printed `[object Object]` or stopped the render.

## 0.46.0

No changes in this release.

## 0.45.0

No changes in this release.

## 0.44.0

### Patch Changes

- e186027: A spread bag key that is not one attribute name is no longer written into the HTML on the Mojolicious, Xslate, Blade, Twig, ERB, Jinja, Rust (minijinja) and Pebble runtimes.
  
  Before, a key such as `x onmouseover=alert(1)` became an attribute of its own, and `a b` or `q"` broke the markup, when a bag (`{...rest}`, a record prop, a signal getter) was built from untrusted input. Now such a key is dropped and the bag's valid keys still render, as in Hono, Go templates and the client runtime. A key is dropped when its attribute name has whitespace, `"`, `'`, `<`, `>`, `/` or `=`, or is empty.

## 0.43.0

### Minor Changes

- 74598e9: Mojolicious and Xslate renders no longer put a random suffix in a component's `bf-s`. The Perl runtime (`BarefootJS`) mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md; `BarefootJS::ScopeId`, held to the shared golden vectors by `t/scope_id_vectors.t`): a component placed by a compiled parent takes its host's slot scope and the row path of the loops around the call, a root nothing compiled placed (the page's own component, an `island`) takes an empty call path, and a per-render used-set settles repeats, so the same page renders to the same ids on every request. Ids equal the Hono reference's, including roots. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element.
  
  An interactive component that renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node) is now an independent root, as on Hono: no `bf-h` / `bf-m`, a root marker, a `bf-p` of its own and `bf-call` naming the call site. A signal, a memo or a value read from one given to an independent root raises an error at render; the compiler still reports BF121 where it can prove the crossing. The Text::Xslate backend (`BarefootJS::Backend::Xslate`) now fails a render when a method call dies instead of warning and rendering an empty value, so this error (and a missing child renderer) is raised under Xslate as it is under Mojolicious; an app that passes its own `xslate` instance sets a `warn_handler` that does the same. A loop row's root component now carries `bf-h` / `bf-m`, as on Hono. The index of a `.filter().map()` row (its explicit index parameter and the index it hashes into a component's scope id) is its place among the kept rows, not in the source array, as in JS.
  
  **Breaking, host API.** The runtime always mints; a host can no longer name a scope id. `BarefootJS::scope_id_suffix()` is removed, and so are the `rand_suffix()` helpers in a host's child renderers; `$bf->_scope_id(...)` is for the runtime and tests only. The Mojolicious plugin's `before_render` hook no longer mints an id, and a host that wires `bf` up by hand now says so with the stash key `bf.auto_init_done` (it used to set `_scope_id`). Upgrade the Perl runtime together with the compiler: compiled templates now start with `bf->client_root('Name'[, unit])` or `bf->server_root('Name'[, unit])` (Kolon: `$bf.client_root(...)`), after their seeds, and wrap component loops in `row_push(key)` / `row_pop`. A host's own child renderer calls the new `$bf->child_of($caller, $props)`, which places the child (host scope and slot, row path, unit, JSX `key`) and shares the render's script / preload / portal collectors, renderer registry and used-set, instead of building a `BarefootJS` and setting `_scope_id`, `_is_child`, `_bf_parent` and `_bf_mount` by hand; `register_components_from_manifest` does this already. A host that builds an island by hand shares the page's collectors with `$root->share_with($island)`. The Mojolicious and Xslate example apps show the new shape.
  
  `@barefootjs/cli`: the `xslate` app scaffold no longer defines `rand_suffix()` or sets `_scope_id`; the component template mints its own root id.
- f1e9ef3: Mojolicious and Text::Xslate: a component without `"use client"` no longer sends its props to the browser, as on Hono. Its template emits no `bf-p` and no `bf-r`, no client JS is built for it, and each `"use client"` component it renders is a hydration root of its own that carries only the props passed to it.
  
  **Breaking.** A server component can no longer contain a function prop to a client component (`BF004`), an event handler or `ref` (`BF005`), a `/* @client */` expression (`BF006`) or a `Context.Provider` (`BF007`). Each error names the fix; adding `"use client"` to the file fixes all four.
  
  Upgrade `BarefootJS.pm` together with the compiler: compiled templates now call `bf->client_root(...)` and `bf->render_from_server(...)`. A child renderer registered with `register_child_renderer` needs no change.
  
  `scope_comment` writes `<` and `>` in its props JSON as `\u003c` / `\u003e`, so a prop value containing `-->` can no longer end the comment of a fragment-rooted component.

### Patch Changes

- 922ef25: The packages on native registries now ship their release notes, taken from the package's `CHANGELOG.md` that the release PR writes. The CPAN dists (`BarefootJS`, `Mojolicious::Plugin::BarefootJS`, `BarefootJS::Backend::Xslate`) fill each `Changes` entry from it, and every earlier release that shipped with an empty entry is backfilled. The `barefoot_js` gem includes `CHANGELOG.md` and links it as `changelog_uri`, the `barefootjs` PyPI project links it as `Changelog`, and the `barefootjs/twig` and `barefootjs/blade` Packagist mirrors carry it (`barefootjs/php` already did).
- 8459ecd: Write a non-finite number prop as `null` in the hydration payload on every runtime.
  
  The payload (`bf-p`, and the JSON of a fragment root's `<!--bf-scope:…-->` comment) is `JSON.stringify` of the props on the Hono reference, where `NaN`, `Infinity` and `-Infinity` are `null` at any depth.
  
  - **Perl** (Mojolicious, Text::Xslate): the number went to the host's encoder as it was. `Mojo::JSON` wrote it as a string in Perl's own spelling (`"Inf"`, `"NaN"`), so the client hydrated with a string where the server printed a number, and `JSON::PP` wrote a bare `Inf` / `NaN`, which is not JSON, so the payload did not parse.
  - **Ruby** (ERB): `JSON.generate` raised on the float, which aborted the render.
  - **Go**: a non-finite float in a struct-typed prop (`range: { min: number; max: number }`) failed the render with `json: unsupported value: +Inf`, for a server-only component too. Top-level props, slices and maps already wrote `null`. The `JSON.stringify` helper takes the same encoding. A struct with an embedded field is not rebuilt and still reports the float.
  - **Go**: a value of a recursive container type (`type Tree []Tree`, or `type A []B` with `type B []A`) overflowed the stack in `JSON` and the hydration payload, an empty one included. It is now written as the encoder writes it.
  - **Python** (Jinja): the default encoder already wrote `null`; a host's own `json_encoder` now never receives the float.
  
  A string that spells such a number (`'Infinity'`, `'nan'`) stays a string. The server HTML still prints the number as JS does (`Infinity`, `-Infinity`, `NaN`).
- 490f0f8: Resolve every export of a `ui/<name>/index` manifest entry, scoped by its export name.
  
  - `register_components_from_manifest` (Python, Ruby, PHP, Rust) registered such an entry only under its directory name, so a compiled template's `bf.render_child('toggle_group', ...)` for `ui/toggle-group/index` (and any second export of the module) failed with "no renderer registered". Each export in the entry's `components` map is now also registered under the snake_case key compiled templates call, with its own template and `ssrDefaults`, as the Perl runtime and Java `ManifestLoader` already did. An export key wins over another module's directory key whatever order the manifest lists them, and a renderer registered under a key before the bulk registration runs (by the host, or by an earlier registration the first `island` call repeats) is kept.
  - A slotless child (a loop row's root) minted its scope id from its template path (`ui/badge/Badge_<suffix>`) or, in Java, from the directory name (`badge_<suffix>`). It is now scoped by its export name (`Badge_<suffix>`), the `<Name>_<suffix>` form every other render path emits; a build whose manifest has no `components` map keeps the template name.

## 0.42.0

### Minor Changes

- 93ccd4c: Add `island(name, props)` to the Perl runtime: render a compiled component as a self-contained island inside a template the host app already renders (partial adoption). Each call assigns a fresh scope id, records the props for `bf-p`, seeds the component's `ssrDefaults` from the build manifest, and shares the request's script / preload / portal collectors, so one `scripts` in the layout emits each asset once. It returns the engine's raw-HTML value, so `<%= bf->island('LikeButton', id => 1) %>` (Mojolicious) and `<: $bf.island('LikeButton', { id => 1 }) :>` (Kolon) work from a host template with no app-side helper. `Mojolicious::Plugin::BarefootJS` supplies the manifest to the `bf` helper; an Xslate/PSGI host passes `manifest => $hashref` to `BarefootJS->new`.
  
  The Ruby (`BarefootJS::Context#island`, returning an `html_safe?` string so a Rails view emits it as-is) and Python (`BarefootJS.island`, returning `Markup`) runtimes gain the same operation; pass the parsed manifest as `Context.new(backend, manifest: ...)` / `BarefootJS(None, {"backend": ..., "manifest": ...})`.
  
  The PHP runtime (`BarefootJS::island`) returns Twig `Markup` / Blade `HtmlString`; pass the decoded manifest as `new BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest])`. The first island promotes the page's script / preload / portal collectors to `ArrayObject`, so they are shared by reference without the host seeding them.
  
  The Go runtime gains `bf.Islands` (`NewIslands`, `ScriptTags`, `PortalTags`), `Renderer.Island(name, props, islands)` and a `bf_island` function in `TemplateFuncMap(root)`: `{{bf_island "LikeButton" .Like $.Islands}}` renders a copy of the component's Props (built with its generated constructor, which seeds defaults and the `bf-p` payload) as its own hydration root into the request's shared collectors.
  
  The Rust runtime gains `bf.island(name, props)` as a template method: give the request's `RenderSession` the manifest with `session.set_manifest(Arc<JsValue>)` (and optionally `set_request_query`), and the island renders into the session's shared collectors.
  
  The Java runtime gains `Bf.island(name[, props])`, returning a Pebble `SafeString`: `{{ bf.island('LikeButton', {'id': 1}) }}` renders the component as its own hydration root through `Bf.newRoot`, sharing the page's collectors, with `ssrDefaults` from the manifest passed to `new Bf(scopeId, engine, manifest)`.
  
  In every runtime that resolves islands against the build manifest, the first island of a request registers every component the manifest lists as a child renderer (each export's own `components` row: template and `ssrDefaults`), so an island whose template calls `render_child` for a component from its own source file (`ToggleItem` in `Toggle.tsx`) or one imported from another file renders without hand-registering it. A renderer the request already holds under that name is kept. Rust's `register_components_from_manifest` and Java's `ManifestLoader.loadFromBuildManifest` now read the row named after each entry instead of the file's first export, and Java's `ChildMeta` carries the build's template path (`ui/button/Button`), so `island` and `render_child` load the file Vite wrote rather than a snake_case alias. Ruby accepts a manifest parsed without `symbolize_names`.
  
  Go's `Island` renders a deep copy of the props under a fresh scope id on every call and re-identifies every instance in it: ids the generated constructor derived from an ancestor follow it, ids it minted on its own (loop rows) are minted again, so one Props value rendered twice gives two hydration roots that share no scope id. A manifest-registered child without a slot id is scoped by its export name (`Chip_<suffix>`), not its template path, so the client hydrates it.

## 0.41.4

### Patch Changes

- f057fd4: The text of an HTML `<style>` or `<script>` element is no longer HTML-escaped. The HTML parser decodes no character reference in these elements, so `<style>{'a[href="x"] > b { color: red }'}</style>` used to reach the CSS parser as `a[href=&quot;x&quot;] &gt; b`, on the server render, in the client template and after a reactive update alike. A static or dynamic child now prints as written on every adapter. Each `<` that could begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each `&` that could begin a character reference (one followed by an ASCII letter or `#`) is rewritten to an escape CSS and JavaScript / JSON read back as the same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a `<script>`. The rewrite is applied to the element's whole text in one call, after its text and expression children are joined, so a value cannot close the element or open a tag after it, whether the sequence sits in one child, is spelled across children (`<style>{'<'}{value}</style>`), or the element ends up in SVG / MathML content, where its text is parsed as markup and character references are decoded. `<textarea>` and `<title>` decode references and keep the HTML escape. A backslash already in front of such a character is honoured: `"\<b"` stays the string `<b` (the escape replaces the backslash and the character together; after an even run of backslashes it is inserted).
  
  A `<` or `&` used as an operator directly before a letter outside a string (`i<n`, `a&&b`) is rewritten too; write it with a space (`i < n`, `a && b`). Code that must be emitted byte for byte goes through `dangerouslySetInnerHTML`. A data block that holds markup (`<script type="text/template">`) cannot be written through a child; use `dangerouslySetInnerHTML`.
  
  The IR lists that text as `IRElement.rawTextContent` (decided once in `raw-text-host.ts`), `@barefootjs/shared` exports the encoder as `escapeRawText`, and each backend runtime gains the matching `raw_text(tag, parts)` helper, so a compiled template needs the runtime released with it. go-template prints literal text this way and still refuses a dynamic child of these elements (BF101).
  
  Reading the component's `children` in a `<style>` / `<script>` (`<style>{children}</style>`) is now refused with BF101: the children arrive as rendered, HTML-escaped markup, which cannot be turned back into the text they were written as. Pass the text as a prop instead.

## 0.41.3

No changes in this release.

## 0.41.2

No changes in this release.

## 0.41.1

### Patch Changes

- 1743cac: `t/template_primitives.t` passes on a perl built with `-Duselongdouble` or `-Dusequadmath` (#3872). Two `json` number cases built their input with Perl's own `0.1 + 0.2`, which on such a perl is the wider NV nearest 0.3 and rounds to the double `0.3`, so the test fed `json` a different number than JS computes. The inputs now come from the evaluator's arithmetic (`BarefootJS::Evaluator::_binary`), which works in doubles as JS does. The runtime itself is unchanged.
- 77f1dca: The Mojolicious and Xslate adapters print the result of a number-returning builtin (`Number(x)`, `Math.abs` / `min` / `max` / `floor` / `ceil` / `round`) as JS does, in text, attributes, memos and loop rows (#3872). `isNumberValuedExpr` now counts these calls as number-valued, so their output goes through the runtime's `Number::toString` helper (`bf->string`) rather than Perl's own stringification. Before this change, Perl's `%.15g` dropped digits (`Math.max(0.1 + 0.2, 0)` rendered `0.3`, JS `0.30000000000000004`), and a perl built with `-Duselongdouble` added them (`Math.abs(-7.6)` rendered `7.59999999999999964`). `t/template_primitives.t` in the `BarefootJS` CPAN dist now compares the `abs` results as doubles, so it passes on a `-Duselongdouble` perl.

## 0.41.0

### Minor Changes

- 619062d: The Mojolicious and Xslate adapters and their shared Perl runtime (the `BarefootJS` CPAN dist) now carry JS `undefined` apart from `null` (`spec/js-undefined-value.md`, rollout step U5). Perl's `undef` is JS `null`; JS `undefined` is `$BarefootJS::UNDEF` (new `BarefootJS::Undefined`), a singleton that is false in boolean context, prints as `''`, numifies to NaN, and is `defined` in Perl's sense. A missing key, an out-of-range index, `.at()` / `.find()` with no result, the `undefined` identifier (`bf->undefined` / `$bf.undefined()` in a template), `?.` over a nullish receiver (`bf->get_opt`), an optional or untyped field read (`bf->get`) and an omitted declared prop read as `UNDEF`. `String()` / template literals / `+` print it as `"undefined"` (`null` as `"null"`), `Number()` and arithmetic read it as `NaN` (`null` as `0`; `subtract` / `multiply` / `divide` / `mod` coerce through JS ToNumber), `x === null` / `x === undefined` are strict tests (`is_null` / `is_undefined`; `x == null` is `is_nullish`), `??` coalesces both (`keep_nonnil`), `JSON.stringify` and the `bf-p` / scope-comment payloads drop an `undefined` member and write an `undefined` element as `null` (the walk runs before JSON::PP / Mojo::JSON, so the encoder never sees `UNDEF`), `includes` / `indexOf` tell the two apart, a sort puts `undefined` last, and an optional method argument (`slice` end, `join` / `split` separator, `padStart` pad, `at` index, …) takes its default only when it is omitted or `undefined`. A destructure default now applies only to an absent or `undefined` prop: an explicit `undef` keeps `null` (`BarefootJS::_derive_stash_from_defaults`, and the Mojolicious plugin's root seed). The runtime adds `BarefootJS::Undefined::is_undefined` / `is_null` / `is_nullish` and, on the `bf` object, `undefined`, `is_undefined` / `is_null` / `is_nullish`, `get_opt` and `keep_nonnil`.
  
  Migration: a host that passed `undef` to mean "unset" now gets JS `null` semantics (`'btn ' + c` renders `btn null`, and a destructure default no longer applies). To leave a prop unset, leave its key out of the props hash or stash; to pass a prop that is present and `undefined`, pass `$BarefootJS::UNDEF`. `UNDEF` is `defined` and `//` keeps it: host code that tests a value it got back from the runtime should use `BarefootJS::Undefined::is_nullish` rather than `defined` / `//`.

### Patch Changes

- 3746839: Completes the JS `undefined` rollout (spec/js-undefined-value.md, step U9). Every template runtime carries `undefined` apart from `null`, so the `carriesUndefined` flag is removed from `NativeSafeTable`, which is now the native-operator claims alone (a claim over the `unproven` proof is excluded by the type), together with `collapsesNil` and the collapsed branches of the plan. The numeric / scalar `either` BF101 (#3700) is gone with it: `arithmeticCoercionOrRefuse`, `targetArithmeticCoercion`, `refuseAmbiguousNilArithmetic`, `refuseAmbiguousNilMemoArithmetic`, `AmbiguousNilArithmeticSink`, `arithmeticOperandNilIsAmbiguous` and `ambiguousNilArithmeticOperands` are no longer exported, and `arithmeticOperandCoercion` returns `null` for an operand whose nil may be either, which the runtime's helper reads exactly. `rewriteNilReadings` / `rewriteNilReadingsDeep` no longer take a target, `NilReadingSite` no longer has `target`, and `collectNullableOptionalProps` no longer takes one. Compiled output of these is unchanged.
  
  Three fixes ride along. An attribute bound to a signal seeded from an object prop's optional or nullable field (`createSignal(initial.label)`) is omitted when the field is `undefined` or `null`, instead of rendering `title=""`, on every DSL adapter. A static seed carries JS `undefined` through the SSR manifest: `extractSsrDefaults` writes an `undefined` array element or object member as the vector sentinel `{"$undef": true}` instead of `null` (and gives each of the seed's own `$`-prefixed object keys one more `$`, so data shaped like the sentinel, such as `{ payload: { $undef: true } }`, stays data), and every runtime's seed (`_derive_stash_from_defaults` and its ports; the new `decode_undefined` / `BarefootJS.decode_undefined` / `BarefootJS::Undefined::decode_undefined` / `Undefined::decode` / `manifest::decode_undefined` helpers, Java's existing `JsonDecode.materialize`) decodes it to the runtime's undefined value, so `createSignal([undefined, 'x'])` reads `undefined` at index 0 and `createSignal({ b: undefined })` keeps `b` as a present key holding `undefined`. Go bakes such an element or map member as `bf.Undefined`. `@barefootjs/jsx` exports `encodeUndefinedMembers`, `decodeUndefinedMembers` and `UNDEFINED_SENTINEL`, and `deriveStashFromDefaults` decodes the sentinel. A destructured object prop whose type has a `T | null` / `T | undefined` field (`{ initial }: { initial: { label?: string | null } }`) is typed like its `props`-object form instead of `unknown`, so Go no longer refuses a signal seeded from that field.
- 5128394: Adds the `carriesUndefined` declaration to `NativeSafeTable`: every template adapter now declares whether its runtime carries JS `undefined` apart from `null` (all `false` for now; nothing reads it yet, so compiled output is unchanged). The conformance vectors gain the `{"$undef": true}` encoding for JS `undefined` in arguments, expectations and evaluator environments, with new `undefined` cases and optional-argument twins; each runtime's harness decodes it, and the cases a runtime does not pass yet are listed in the expected-failure ledgers (including the new `eval-expected-failures.json`) or pinned as helper divergences, naming the rollout step that fixes them (spec/js-undefined-value.md).

## 0.40.2

### Patch Changes

- 7b7f84b: A falsy value that `&&`, `||` or `??` returns now reaches an output as JS renders it.
  
  - An attribute bound to `&&` or a ternary branch whose value is an absent optional prop (`data-x={props.on && 'y'}`) is omitted, as Hono omits an `undefined` attribute, on every template adapter. It rendered `data-x=""` (Go: `data-x="false"` / `"0"`).
  - Mojolicious and Xslate print a comparison that `&&` / `||` / `??` returns as `true` / `false` in an attribute, a template literal and string concatenation (`data-x={items.length > 0 && 'y'}` rendered `data-x=""`, a template literal `0`), and write a boolean inside the array `JSON.stringify` writes as a JSON boolean (`[1,true,false]`, not `[1,1,0]`). The Perl runtime gains `boolean`, which returns a JSON boolean.
  - Go templates keep the left operand of `??` when it can never be nullish: a required `boolean` / `string` / `number` prop holding `false` / `''` / `0`, or a comparison. They took the fallback.
  - Jinja tests the left operand of `??` as a whole when it is a comparison or arithmetic (`(n > 1) ?? 'y'` tested `1` and took the fallback).
- c4a28d5: A JS boolean now renders as it does in JSX on every template adapter and in the client runtime (#3824 step 5).
  
  - A text child whose value is a boolean renders nothing, as JSX renders no `true` / `false` child (#3789). The shared plan decides it from the types: a child proven a boolean (or nil) renders only its markers, and a child that may be a boolean among other types goes through the new runtime helper `display` (`bf_display` in Go), which blanks a boolean. The client runtime's text writes (`escapeText`, `textOrNode`, the 'text' slot writer and `__bfText`) render a boolean as no text too, and a loop row's text slot is written through `textOrNode` instead of `String`.
  - Mojolicious and Xslate pass a boolean that leaves the expression as a JSON boolean (`boolean`), so it prints `true` / `false`, not Perl's `1` / `''` / `0`: a child prop (#3808), a signal seed, memo or loop-row local, a `JSON.stringify` element, a displayed text child, an inlined boolean `const`, a `createContext` default and a bare `<Child flag />`. A comparison concatenated to a string (`'c=' + (n > 1)`) prints `true` / `false` too. A test (`if`, `?:`, `!`) keeps Perl's own truthiness.
  - A signal or local constant initialized with a comparison or `!` is typed `boolean`, so its tests are native where the target's table allows it.
- 8a160ed: An index read (`a[k]`, `obj['a.b']`, `rows[1.1]`) now gives the JS answer on every template adapter and in every runtime's callback evaluator, decided once by the shared primitive plan (#3824 step 2).
  
  - An array, and a string, are read only through a canonical array index: `1`, `'1'` and `-0` read an element; `'01'`, `'1e0'`, `'-0'`, `1.1` and `-1` read nothing. A string reads one UTF-16 code unit (`'a😀b'[3]` is `'b'`). An object reads its own key by the key's string (`o[1]` reads `o['1']`, `o[null]` reads `o['null']`).
  - The template helper `get` (PHP's `index`) and the callback evaluator's index read are one implementation on every runtime. The evaluators of Ruby, Perl, Java and Go no longer convert a list key with ToNumber, so `rows.map(r => r[k])` reads nothing for `k = '01'` (#3802).
  - Jinja and MiniJinja spell their native `[]` only for a loop index on a proven array, and `bf.get` otherwise, so the string key `'1'` reads element 1 (#3802).
  - Go reads a literal key through `bf_get` instead of a field derived from the key, so `obj['a.b']`, `obj['*']` and `rows[1.1]` render (#3795). Go filter predicates accept an index read.
  - Blade reads a literal identifier key (`obj['id']`) through `$bf->index` like every other literal key.
- 92238dd: Number literals and unary `-` now compute and print as in JS on every template adapter (#3824 step 6).
  
  - A number literal is spelled from the shared primitive plan. A safe integer stays a host literal. Any other literal (`1e21`, `1e-7`, `1e20`, `0.1`, `9007199254740993`) is the runtime's `number` over its JS spelling, so Go no longer panics with `integer overflow`, Pebble and Xslate parse exponent literals, and Perl prints `1e-7`, not `1e-07` (#3814). A `-0` literal is `neg(0)`, so `1 / -0` is `-Infinity` (#3819). This also covers module and local scalar consts (`const NZ = -0`, `const BIG = 1e21`) and the Go constructor's literal child props and seeds.
  - A unary minus over a non-zero literal folds into the literal. Over any other operand it calls the runtime's `neg`, which is JS `-ToNumber(x)` and keeps the sign of zero. `neg` now coerces a numeric string on Go and Java, and returns `-0` for a zero operand on Go, Perl, Ruby and Java.
- 4a3b84c: Binary `+`, template literals and the nil reading of an omitted prop now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 4a).
  
  - A `+` is the host's `+` only over two proven numbers, the host's concatenation only when one operand is a proven string (the other through the runtime's JS ToString, `to_string`), and the runtime's JS `+` (`plus`) otherwise. A `+` over operands Phase 1 cannot type no longer adds a string as `0` (Go, Perl) or raises (Python, Ruby, PHP).
  - A template-literal part prints through `to_string` unless it is a proven string: `null` prints `null`, a number with `Number::toString`, an array joined with `,`.
  - An omitted optional prop (`s?: string`, `n?: number`) is read as `undefined` wherever its coercion is static, in every position: `props.s + '!'` is `undefined!`, `props.n + 1` and `props.n * 2` are `NaN`, `` `${props.n}` `` is `undefined`, and `props.n < 1` is false. This now also holds in `.filter()` predicates, body destructures, memos the Go adapter evaluates, Go child props, and Go attribute ternaries (#3740, #3750). An optional string row field under `+ number` concatenates when present and is `NaN` when omitted.
  - Every runtime's JS ToString joins an array with `,` and spells an object `[object Object]`, and `+` over an array concatenates. Ruby's `plus` rounds a sum past 2^53 as a double; the native `+` over two proven numbers keeps the host's exact integer sum there on PHP (an accepted gap, `plus-beyond-safe-integer`).
  - Go: an optional prop (a primitive or a literal union, `size?: '' | 'large'`) that a `+`, a template literal or a numeric operator reads by its nil, directly, behind a local constant, in a memo or in an attribute ternary, now has a nillable `interface{}` field in its component's `Input` and `Props` structs instead of a concrete `string` / `float64` / `bool`, so a supplied `''` / `0` / `false` is told from an omitted prop. Host code that sets such a field keeps compiling when it assigns a value; code that reads the field as a concrete type must type-assert. For example the integrations' `PostArticle` `PrevSlug` / `NextSlug` (read in a template literal) are now `interface{}`. An optional row field read the same way is refused with BF101 on Go: the row struct holds it as a concrete value.
  - Unchanged until the runtimes carry `undefined` (#3848): a string prop typed `?: string | null`, a `+` whose other operand is untyped, and an untyped nil in a template literal (pinned by `awaits-undefined-plus-shapes`); arithmetic over `?: number | null` stays a BF101 refusal.
- ef72707: Each template runtime gains the JS primitive helpers it was missing (`to_number`, `to_string`, `plus`, `lt` / `le` / `gt` / `ge`, `strict_eq`, `neg`, and `truthy` on Perl). Each one calls the callback evaluator's implementation of the same operation, so a template that calls it and a callback body give the same answer. No compiled template calls them yet, so rendered output does not change. A runtime keeps its existing name where it has one: Go `bf_eq` / `bf_lt` / `bf_neg`, PHP and Java `eq`, Java `neg`.
- 280a54e: The relational operators `<` `<=` `>` `>=` and unary `+` now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 3).
  
  - A comparison is native only when Phase 1 proves both operands are numbers (a declared `number` prop counts; the host must pass JSON-typed values). Any other comparison calls the runtime's `lt` / `le` / `gt` / `ge`, JS Abstract Relational Comparison: two strings compare by UTF-16 code unit (`'10' < '9'` is true), anything else through ToNumber (`'10' < 9` is false, `' 3 ' < 4` is true, `null < 1` is true), and `NaN` makes every comparison false. ERB, Jinja and Pebble no longer raise on a string compared with a number, and MiniJinja no longer compares it as strings (#3805). An omitted optional number prop reads as `undefined` there, so it compares false.
  - MiniJinja always calls the helper: its own comparison orders `NaN` above every number.
  - A unary `+` over anything but a proven number calls the runtime's `to_number` (JS ToNumber) instead of being dropped or spelled natively.
  - The helpers and each runtime's callback evaluator share one relational implementation. The evaluators of Python, Ruby, Perl, PHP, Go and Rust compare strings by UTF-16 code unit instead of code point (`'😀' < '｡'` is true), and Java holds `-0` and `0` equal.
  - Each runtime's JS ToNumber (`to_number`, and the evaluator's) reads `0x10`, `0o17` and `0b11` as their values and the lower-case `infinity` as `NaN`; Perl reads `'-0'` as `-0`. The display helper `number` keeps its documented divergences.
- bbd7cf3: `JSON.stringify` writes numbers as JS does, at any depth: an integral float without `.0` (`[-2,-0.5]`, not `[-2.0,-0.5]`), JS exponent notation (`-4e-8`, `-400000000000000000000`, `-4e+21`, not `-4e-08`, `-4.0e-8` or `-4e+20`), the shortest round-trip digits (`0.30000000000000004`, not `0.3`), and `Infinity`, `-Infinity` and `NaN` as `null`. Before, Jinja and ERB wrote `-2.0`; Blade, Twig, Rust, Mojolicious, Xslate and ERB used their host language's exponent spelling; Mojolicious and Xslate rounded to 15 significant digits and wrote a non-finite number as `"-Inf"` or `-Inf`; ERB failed to render a non-finite number, and go-template one inside an array. On Rust the same spelling also applies to the props JSON written for hydration.
- a387250: `JSON.stringify` keeps a string prop quoted on Mojolicious and Xslate after the template compared it with a number (`'1e5' < 0` no longer makes `JSON.stringify('1e5')` render `100000`). On go-template a self-referencing map or slice passed to `JSON.stringify` aborts the render with a cycle error again, instead of overflowing the stack.
- 934d844: A value-position `a && b` / `a || b` renders each operand once, so a chain such as `p.v0 || p.v1 || … || p.v15` grows the template linearly instead of doubling it at every link (a 16-operand chain was 0.9 to 2 MB of template). The operand JS yields, its JS truthiness and the short circuit are kept.
  
  - Go, Jinja, MiniJinja, Blade, ERB, Mojolicious and Xslate box the left operand by its JS test with the new runtime helpers `keep_truthy` / `keep_falsy` (`bf_keep_truthy` / `bf_keep_falsy` in Go) and pick it with the language's own short-circuiting `or` / `?:` / `||`.
  - Twig spells them as `(l)|bf_js_or((__bf_lazy) => r)` / `bf_js_and`, filters from the new `Barefoot\BarefootExtension`, because Twig compiles its own `?:` / `??` to PHP that repeats the left operand. `TwigBackend` adds the extension to the Environment it builds or is given; a pre-built Environment must not have rendered before it is passed in.
  - Pebble spells them with `||` / `&&` operators from the runtime's new `JsLogicalExtension`, which `Main` registers beside `SetBlockExtension`. An application that builds its own `PebbleEngine` must register it too.

## 0.40.1

### Patch Changes

- 369501b: Mojolicious: `===` / `!==` between operands whose type the compiler cannot tell (an `.at()` result, an array element, a prop typed as a union) now compares by the values' JS types through the new runtime helper `strict_eq`. Before, it lowered to Perl's numeric `==`, which reads two different non-numeric strings as equal (`'p' === 'q'` rendered as true). A comparison with a string operand still uses `eq` / `ne`, and one with a number or boolean operand still uses `==` / `!=`.
  
  An object or array compared with `===` / `!==` (in a template, an evaluated callback, or `includes`) now compares by reference on the Perl runtime: a value equals itself, and two distinct structures with the same contents are not equal. Before, `strict_eq` and the evaluator's `===` treated every object or array as unequal, even to itself.
- c27a758: Perl runtime: `json` now writes a negative zero as `0`, matching JS `JSON.stringify(-0)`. Newer Perl / Mojo::JSON combinations spelled the `-0.0` remainder of a negative dividend as `-0.0` (#3698).
- 837fd72: A `{...props}` spread onto a child component now carries a key its caller passed as `null` or `undefined` on the template adapters, as it does in JS (#3701). `<Tag label="first" {...props} />` called with `{ label: null }` used to keep `"first"` on every template adapter except Hono, because a template reads an omitted prop and a `null` one as the same nil. Each runtime now records the keys the caller passed (`render_child` for a child, `_props` for the root) and answers `bf.passed(name, fallback)` from them; the spread carries a param only when it was passed, so an omitted one still keeps the earlier prop, and a spread that forwards the props object to a child no longer hands it keys the caller left out. With no record (a root rendered without `_props`), the old "not nil" test decides. Templates compiled by this version call `bf.passed`, so they need the runtime of the same version. The Go template adapter still keeps the earlier prop (its Input struct has no record of the passed keys).

## 0.40.0

No changes in this release.

## 0.39.9

### Patch Changes

- a500cb2: Print a loop row's `data-key` as JS `String(key)` does, so a boolean row used as the key renders `data-key="true"` / `"false"` instead of `"1"` / `"0"` on Mojolicious and Xslate.
- e153d4e: `.indexOf`, `.lastIndexOf` and `.at` on a string now work in the template runtimes, counting positions in UTF-16 code units as JS does (#3613). They used to handle only arrays, so a string rendered `-1`, `-1` and an empty value: `'日本語'.indexOf('本')` rendered `-1` instead of `1`, and `'日本語'.at(-1)` rendered nothing instead of `語`. An astral character counts as two units, so `'a😀b'.indexOf('b')` is `3`. The position argument of `.startsWith` / `.endsWith` is now a UTF-16 position too: Go read it as a byte offset, and Perl, Python, Ruby, PHP and Rust read it as a code point offset. An index or position is read with `ToIntegerOrInfinity`, so `'abc'.at(NaN)` is `'a'` and `at(Infinity)` is empty instead of throwing (Python raised `ValueError`, Ruby `FloatDomainError`) or, on PHP, reading `Infinity` as `0`. When `.at` lands on half of a surrogate pair, JS returns a lone surrogate; these runtimes return U+FFFD instead, which differs from JS when the result is compared or concatenated (`${w.at(1)}${w.at(2)}` renders `��`, not the emoji). That gap is declared as the `string-at-lone-surrogate` limitation on every adapter except Pebble. Pebble's runtime already used Java's native UTF-16 strings and needed no change. A separate gap that shows up when the value is empty is now declared on every template adapter (`dataPointDivergences`, limitation `undefined-method-result-attr`): an attribute bound to a method call that returns `undefined`, such as `data-last={word.at(-1)}` with `word: ''`, renders `data-last=""` where JS omits the attribute. `@barefootjs/xslate` now exports `dataPointDivergences` like the other adapters.

## 0.39.8

### Patch Changes

- 173a327: `%` renders JS's remainder on every template adapter. The result takes the sign of the dividend (`-7 % 2` is `-1`, `7 % -2` is `1`), keeps a fraction (`7.5 % 2` is `1.5`), and is `NaN` for a zero divisor or a `NaN` dividend. Before, ERB, Jinja, Mojolicious, Xslate and MiniJinja took the divisor's sign, Blade, Twig, Xslate and Go truncated the operands to integers, and an integer zero divisor raised on Pebble and MiniJinja and gave `0` on Go. `@barefootjs/jsx` exports `arithmeticHelper`, which routes `%` to the runtime's `mod` helper; each adapter only spells the call. The Ruby runtime gains `bf.mod` and the Perl runtime `mod`, both shared with their evaluator's `%`. Go's `bf_mod` computes the JS remainder and keeps an `int` result for two `int` operands, and the Python runtime's `mod` keeps an `int` result for two `int` operands. A zero remainder of a negative dividend is JS's `-0`, so `1 / (-4 % 2)` is `-Infinity`: Ruby and Go give the float `-0.0` there, which still indexes a list as `0` and prints `0`, and the Python runtime an `int` `0` that converts to `-0.0`. The PHP runtime's `mod` gives the `int` `0` for a zero remainder of two `int` operands, since Blade's `data_get` reads the float `-0.0` as the key `"-0"`; that keeps the index and drops the sign. The Python and PHP evaluators sign an infinity by a negative-zero divisor (`1 / -0` is `-Infinity`).

## 0.39.7

No changes in this release.

## 0.39.6

### Patch Changes

- dd5603e: A boolean stringified in a template (`String(flag)`, a template literal, a boolean loop key) now renders `true` / `false` instead of Perl's `1` / `0`. The runtime's `string` helper prints a JSON boolean as JS does, and template-literal substitutions go through it.
- 0be5498: `bf->length` on a hash ref now returns its own `length` property (undef when it has none) instead of `0`, so an object row's `length` field read in a filter predicate (`rows().filter(r => r.length > 2)`) keeps the matching rows.
- f7beddf: The evaluator computes and prints numbers as IEEE doubles on a perl built with `-Duselongdouble` or `-Dusequadmath`. Such a perl keeps a wider NV, so `0.1 + 0.2` printed `0.3` instead of JS's `0.30000000000000004` and `t/evaluator.t` failed there (#3445). Numbers are now rounded to a double where they enter the evaluator, after each arithmetic step, and before formatting; with an 8-byte NV this changes nothing.
- 555f308: Mojolicious and Xslate templates compute `+ - * /` through new runtime helpers (`bf->add` / `subtract` / `multiply` / `divide`) instead of Perl's native operators, so the result is the IEEE double JS computes: an integer sum past 2**53 rounds as a double, a perl built with `-Duselongdouble` or `-Dusequadmath` no longer keeps extra precision (`0.1 + 0.2` is `0.30000000000000004` there too), and dividing by zero yields `Infinity` / `NaN` instead of dying. `bf->to_fixed` scales at double precision, so `(1.005).toFixed(2)` is `1.00` on such perls as well.

## 0.39.5

### Patch Changes

- d5fc999: Mojolicious and Xslate now print an arithmetic result the way JavaScript does (#3380). The Perl runtime's `string` formats a number with JS `Number::toString`, where it used to use Perl's `%.15g`. `%.15g` padded a small exponent (`1.23456789e-06`) and dropped digits past 15 (`0.1 + 0.2` printed `0.3`). Both adapters route a top-level arithmetic output, in text or in an attribute, through that helper. This closes the `number-exponent-boundary-spelling` limitation on every adapter.

## 0.39.4

No changes in this release.

## 0.39.3

No changes in this release.

## 0.39.2

### Patch Changes

- 2f65656: Render literal computed members through index/key lookup, preserving optional numeric indices and punctuation-containing object keys in values, conditions, and filter predicates. Keep absent optional nested Go objects distinct from present zero-valued objects, and prevent Mojolicious strict literal comparisons from matching an absent lookup to false or zero. Graduate the corresponding silent limitations while retaining their conformance fixtures as regression coverage.

## 0.39.1

No changes in this release.

## 0.39.0

No changes in this release.

## 0.38.0

### Patch Changes

- a619a92: An `ssrPortalOwnerScope`-flagged element (the `ref`-callback SSR-portal pattern the dialog-style primitives use — `DialogOverlay`/`DialogContent`, `DropdownMenuContent`, `PopoverContent`, and the `<Portal>` component) now stamps `bf-po` on its own tag and renders at a `<%== bf->portals %>` outlet instead of inline at its source position — matching the Hono reference adapter's `<BfPortals />` contract, so hydration no longer moves the DOM after the fact.
  
  `BarefootJS::register_portal_element` / `portals` land on the shared, engine-agnostic `@barefootjs/perl` core (`BarefootJS.pm`), used by both the Mojolicious and Text::Xslate backends, mirroring `register_script`/`scripts`'s existing shape. `_portal_elements` propagates through the same arrayref-for-reference-semantics mechanism `_scripts`/`_preloads` already rely on — `_register_manifest_child`'s child-renderer closures always close over the page's own root `BarefootJS` instance, so the collector reaches any "use client" nesting depth the same way scripts already do, with no Go-style manual recursive-propagation helper needed.
  
  The Mojo adapter (`wrapSsrPortalElement`, `mojo-adapter.ts`) captures the flagged element's already-rendered markup via Mojo's own `begin %>…<% end` block-capture — the same mechanism `renderComponent` already uses to forward JSX children — then hands the materialized `Mojo::ByteStream` to `register_portal_element` through a pure-statement `<% ... %>` tag, so nothing prints at the source position.
  
  The Mojolicious example integration's own `render_component` helper (which registers child renderers by hand rather than through `register_components_from_manifest`, and renders the `PortalExample` fixture) now propagates `_portal_elements` the same way, and its `layouts/default.html.ep` layout gains a `<%== bf->portals %>` outlet next to the existing `bf->scripts` call.
  
  Verified against real Perl (Mojolicious 9.49) for the `dialog` (two "use client" boundaries deep — `DialogContent` inside `Dialog`), `dropdown-menu`, `popover`, and `portal` fixtures, matching Hono's `bf-po` values and full `normalizeHTML`-canonicalized output exactly.
  
  Graduates the `dialog`/`dropdown-menu`/`popover`/`portal` fixtures off the Mojolicious adapter's `ref-callback-portal-content-inline-at-ssr` render-divergence pins (the shared known-limitation entry stays open for the other adapters that still exhibit it — including the Xslate adapter, which shares this same `@barefootjs/perl` core fix but needs its own Kolon-syntax `wrapSsrPortalElement` equivalent).
- bb75008: Generate the random part of a Perl-side scope id (`<Template>_<suffix>`) as six digits. The old form stringified `rand()` and stripped its leading `0.`, which failed whenever Perl printed a small value in exponent form (`3.2247e-05`), so an id could come out as `TableRow_3.2247` with a `.` in it. The runtime, the Mojolicious plugin and both Perl test harnesses now share `BarefootJS::scope_id_suffix()`.

## 0.37.1

No changes in this release.

## 0.37.0

No changes in this release.

## 0.36.0

No changes in this release.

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

### Patch Changes

- 728bb10: Fix the SSR-side twin of #2795's client-JS anchor-comment escape gap: the whole-item-conditional loop's `<!--bf-loop-i:KEY-->` anchor (#1665) spliced its user-controlled key raw into every adapter's own `comment(text)`/`bfComment` runtime primitive (`<!--bf-${text}-->`, no escaping of its own), so a key containing `-->` could close the comment early on initial server render, not just in the hydration template. The identical gap existed independently in all 7 distinct runtimes behind these 11 packages (PHP is shared by Blade + Twig; Perl is shared by Mojolicious + Xslate). Each gets a new `escape_comment_key` helper (Hono: `escapeCommentKey`) that stringifies the key with the runtime's existing JS-`String()`-equivalent and replaces every `-` with the visually-similar U+2010, the same reasoning and the same lossy, no-decode-needed substitution as the client-side `escapeCommentText` this PR's earlier commit added — nothing reads the key back out of the DOM on the SSR side either. Proven end-to-end: `loop-item-conditional`'s conformance fixture now uses a hyphenated key, with `expectedHtml` verified against the Hono reference adapter's actual (now-escaped) output.

## 0.34.0

No changes in this release.

## 0.33.6

No changes in this release.

## 0.33.5

No changes in this release.

## 0.33.4

## 0.33.3

## 0.33.2

## 0.33.1

## 0.33.0

### Patch Changes

- af82c38: #2696 Step 2: object-literal spread (`{ ...t, editing: false }`) is admitted at value position; `todo-app`/`todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters.
  
  `ObjectLiteralProperty` (expression-parser.ts) becomes an order-preserving discriminated union — `{ kind: 'prop'; key; keyKind; shorthand; value }` alongside a new `{ kind: 'spread'; expr }` — instead of a flat `{ key; shorthand; value }` shape. Order is significant (`{...t, k: v}` and `{k: v, ...t}` differ in which value wins a shared key), so spread and prop entries share one list rather than splitting into parallel arrays. `convertNode` now converts a `SpreadAssignment` into a `spread` entry instead of falling through to `unsupported` (a computed key, method, or getter/setter still refuses). `checkSupport`'s `object-literal` arm (value position) now checks a spread entry's source expression the same way it checks a prop's value. Every direct consumer of `properties` — `toEvalNode`, `freeVarsInBody`/`freeIdentifiers`, `inlineBinding`, `materializeGetterCalls`, the rewrite walkers, adapter `objectLiteralTo*` helpers, Go's static-literal bakers — is exhaustive over the new `kind` discriminant, so this PR is the complete TS-side fallout of the type change (drift defence: a missed site is a compile error, not a runtime gap).
  
  **Runtime evaluator** (Go `eval.go`, shared Perl `Evaluator.pm`, Python `evaluator.py`, Ruby `evaluator.rb`, PHP `Evaluator.php`, Rust `evaluator.rs`) — all six backends now decode a `spread` entry in an `object-literal` node (the SAME `kind`-tagged shape `toEvalNode` emits for a compiled `*_eval` payload and the raw `ParsedExpr` the `eval-vectors.json` golden corpus carries) by evaluating its source and shallow-merging the result's own keys; a non-object result (including a null/undefined JS spread source) is a no-op. Later entries win on a shared key, in source order, matching JS object-spread exactly — pinned by six new `eval-vectors.json` cases (spread-then-override, override-then-spread, double-spread, the todo-app shape, and two null/undefined-spread no-op cases), proven isomorphic across all six language harnesses.
  
  **Direct value-position lowering** (the 7 template-stash adapters' `objectLiteral` `ParsedExprEmitter` case, for an object-literal spread reached OUTSIDE any evaluator-serialized callback body): each adapter's own merge idiom, folding an order-preserving list of segments (a maximal run of `prop` entries collapses into one native literal; each `spread` entry contributes its own emitted source) — Blade/Twig via a new shared `BarefootJS.php::merge(...$args)` (NOT PHP's own `array_merge()` / Twig's `merge` filter, neither of which accepts the `stdClass` representation a `json_decode()`-sourced object prop uses), ERB via chained `Hash#merge`, real-Perl Mojolicious via a single flattened hashref literal (`{ %{$t}, 'k' => v }`, relying on Perl's own last-write-wins list-to-hash construction), Kolon/Xslate via chained `.merge()`, real Jinja2 via chained `dict(acc, **seg)`, and Go via a new variadic `bf_merge` runtime helper (`bf_map`'s sibling, `runtime/eval.go`) — null-safe (skips a non-map argument) for consistency with the evaluator's semantics. minijinja (Rust) has no `**expr` call-site unpacking (only the power operator), so its builtin `dict(value, **kwargs)` can only express a spread as the FIRST entry followed by identifier-keyed props; any other arrangement self-reports BF101 rather than silently dropping keys (`groupObjectLiteralSegments`, exported from `@barefootjs/jsx`'s `parsed-expr-emitter.ts`, is the one backend-neutral helper every non-Go adapter above builds its fold on; Go reuses it too).
  
  `todo-app` / `todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters: their `todos` signal seeds from `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))`, and the spread inside that `.map()` callback body now resolves through the runtime evaluator instead of refusing — `computeSsrSeedPlan` classifies the signal `derived`, closing the null-seed gap `#2696` tracked. New fixture `signal-object-spread-init` pins the DIRECT (non-`.map()`) value-position spread with an override (`{ ...base, done: true }`), passing on all 7 template-stash adapters plus Hono — except Go, where it surfaces a PRE-EXISTING, unrelated gap (a `derived` OBJECT-typed signal/memo has no live-template-expression lowering on Go at all, spread or not — every other backend can emit `{% set merged = dict(...) %}`-equivalent live template code, but Go always bakes an object-typed signal/memo field into Go SOURCE at `NewXxxProps` time, and that baker is static-only), pinned in Go's own `renderDivergences` with the reproduction (identical failure with the spread removed).
  
  Also fixes a latent `ssr-seed-plan.ts` bug this step's own fixture exposed: `classify()`'s signal path re-parsed `signal.initialValue` WITHOUT the paren-wrap `analyzer.ts`'s own `signal.parsed` pass already applies, so a bare object-literal initializer (`createSignal({ ...base, done: true })`) misread as a block statement and silently opaqued instead of classifying `derived` — invisible before object-literal could classify `derived` at all. Now prefers the analyzer's already-parenthesised `signal.parsed` (falling back to a parenthesised re-parse, not the bare string).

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

### Patch Changes

- eeab76b: Ship the full test suite in the Perl CPAN tarballs.

  Only MANIFEST-listed files are packaged, and `make test` runs `t/*.t` off the
  working tree — so a test missing from MANIFEST passes in CI forever while never
  once running for a CPAN tester. Seven had accumulated in the `BarefootJS` dist
  (`eval_vectors`, `evaluator`, `omit`, `props_attr`, `query`, `render_child`,
  `scope_comment`) and one in `Mojolicious-Plugin-BarefootJS` (`scope_comment`).
  All eight are now listed.

  Each was checked against what a CPAN tester actually has: every dependency is
  either core or already declared in the dist's `cpanfile`, and no test reads a
  monorepo path at runtime. `t/eval_vectors.t` reads golden vectors from
  `packages/adapter-tests/`, which is monorepo-only, but guards them with
  `plan skip_all` exactly as the already-shipped `t/helper_vectors.t` does.
  `Mojolicious-Plugin-BarefootJS`'s `t/scope_comment.t` carries a
  `use lib "$Bin/../../adapter-perl/lib"` for monorepo runs; a missing directory
  is a no-op for `lib.pm`, and `requires 'BarefootJS'` resolves the module from
  `@INC` instead.

  Two CI checks in `ci-perl-dist.yml` keep this true. One fails if any `t/*.t` is
  absent from its dist's MANIFEST. The other extracts each built tarball outside
  the checkout and runs its suite there — the working-tree run has the whole
  monorepo on disk, so a shipped test that reaches outside its own dist passes
  there and only fails for a real user.

## 0.30.1

### Patch Changes

- 43eb782: Fix `BarefootJS::Date` dropping out of the CPAN index.

  `BarefootJS-0.30.0` was the first release to ship META `provides` (built by
  `Module::Metadata` in `Makefile.PL`). A dist with `provides` makes PAUSE index
  from META instead of scanning the `.pm` files, and the two disagree about
  inline packages: the file scanner hands every package in a file that file's
  `$VERSION`, while `Module::Metadata` reports each package's _own_ `$VERSION`.
  `BarefootJS::Date`, declared inline in `lib/BarefootJS.pm`, has none — so it
  reached PAUSE with a version of `undef`, which compares as _lower_ than the
  `0.029000` indexed from 0.29.0 and was rejected with "Decreasing version
  number". It would have stayed pinned at 0.29.0 through every future release.

  `BarefootJS::Date` now carries its own literal `$VERSION`, and
  `scripts/sync-perl-versions.ts` bumps every `our $VERSION` line in a module
  rather than only the first, so a file holding more than one package stays in
  lockstep. That rewrite now also runs unconditionally: it used to sit behind a
  skip that reads only the primary module's _first_ `$VERSION`, which would have
  let a drifted line hide behind an in-sync one indefinitely. The skip now gates
  only the once-per-release bookkeeping (the `Changes` entry and the `cpanfile`
  pin). A `t/meta_provides.t` in each of the three Perl dists asserts that every
  package in META `provides` declares a version and that they all match.

## 0.30.0

### Patch Changes

- 0dfec18: Fix CPANTS Kwalitee issues flagged on the published CPAN dists (cpants.cpanauthors.org):

  - `no_pod_errors` — `BarefootJS::DevReload`'s POD used an em dash before
    declaring `=encoding utf8`, which `Test::Pod`/CPANTS parse as a raw
    non-ASCII byte in POD. Added the missing `=encoding utf8`.
  - `consistent_version` — `BarefootJS::Evaluator` and `BarefootJS::SearchParams`
    were stuck at `0.14.0` because `scripts/sync-perl-versions.ts` only listed
    `BarefootJS.pm` and `DevReload.pm` for the `packages/adapter-perl` dist, so
    releases never bumped their `$VERSION`. Both are now synced with the rest of
    the distribution, and the script tracks them going forward.
  - `meta_yml_has_provides` — plain `ExtUtils::MakeMaker` (unlike Module::Build
    or Dist::Zilla) does not auto-populate META's `provides`. Each `Makefile.PL`
    now builds it via `Module::Metadata->provides`.
  - `has_security_doc` / `security_doc_contains_contact` / `has_contributing_doc`
    — the repository's root `SECURITY.md`/`CONTRIBUTING.md` were never part of
    the packaged CPAN tarballs (only files listed in each dist's `MANIFEST` are
    shipped). Copied both into each Perl dist directory, same as the existing
    `LICENSE` copies, and added them to `MANIFEST`.

## 0.29.0

## 0.28.1

## 0.28.0

## 0.27.0

## 0.26.4

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Minor Changes

- 050513c: `formatDate` / `format_date` timeZone widens to canonical IANA zone IDs (#2344): `'Asia/Tokyo'`-style zones resolve through each backend's tzdata at the instant being formatted (DST-aware, seconds-precision LMT included), and the literal-locale `toLocaleDateString` sugar admits a named-zone literal the build machine's Intl probe verifies. Breaking contract change: an unresolvable timeZone (unknown zone, non-canonical spelling, malformed or out-of-range offset) now raises the backend's native error instead of silently normalizing to UTC. New runtime dependencies: tzinfo (Ruby), DateTime + DateTime::TimeZone (Perl — the generated zone modules load OlsonDB, which needs DateTime::Duration), chrono-tz (Rust), tzdata (Python, fallback only).

## 0.25.0

## 0.24.1

## 0.24.0

### Patch Changes

- f7f955a: Month/weekday name tokens for date formatting (#2334). `formatDate` gains an explicit `names` table argument (flat 38-slot layout; the `format_date` helper's canonical arity is now 4) and the `MMMM`/`MMM`/`dddd`/`ddd` tokens. The `toLocaleDateString` sugar now admits ANY literal options bag — `{ dateStyle: 'long', timeZone: 'UTC' }`, `{ weekday: 'short', … }` — probing it at build time and shipping the derived pattern plus the name table into the compiled output as an ordinary array argument, so backends stay locale-data-free (type-only) and no runtime ICU/CLDR exists anywhere. Unreproducible forms (era, dayPeriod, 2-digit year, narrow names, non-latn digits) keep refusing loudly per the fidelity rule: reproduce the user's TSX exactly or decline, never approximate.

## 0.23.0

## 0.22.0

### Patch Changes

- fdc5b3e: Add `formatDate(date, pattern, timeZone)` (#2324): a pure-function date formatter with explicit inputs — pattern tokens `YYYY`/`MM`/`M`/`DD`/`D`, timezone `'UTC'` or a fixed `±HH:MM` offset — exported from `@barefootjs/client` and catalogued as the backend-neutral `format_date` template helper. SSR adapters lower the call through the builtin lowering-plugin registry and render it natively on every backend (Go, Ruby, Perl, PHP, Python, Rust) with byte-identical, golden-vector-pinned output; no locale, timezone database, or ICU data is consulted anywhere.

## 0.21.4

## 0.21.3

## 0.21.2

## 0.21.1

## 0.21.0

### Patch Changes

- 495a18f: Add #2274: a `date` catalogue entry lowering a zero-arg `Date.prototype` method call on a `Date`-typed prop (`createdAt.toISOString()`, `updatedAt.getUTCFullYear()`, …) to a backend-neutral `helper-call` LoweringNode instead of refusing it as an uncatalogued rich-type method call (#2273's `checkRichTypeMethodCalls` now exempts it).

  - `@barefootjs/jsx`: `date-lowering.ts` registers the `date` builtin lowering plugin recognizing `getUTCFullYear` / `getUTCMonth` / `getUTCDate` / `getUTCHours` / `getUTCMinutes` / `getUTCSeconds` / `getTime` / `toISOString`; the analyzer widens a destructured `Date`-typed prop's rich-type evidence so the plugin (and the #2273 refusal) can see through the destructure.
  - `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/php`, `@barefootjs/perl`, `@barefootjs/rust`: each runtime gains a `date(recv, op)` helper (`bf_date` / `bf.date` / `BarefootJS::Date` / `barefootjs.date`) accepting either the backend's own native date/time value or an ISO-8601 string, normalizing both to the same instant before dispatching `op` — pinned against the JS-normative golden vectors (epoch 0, a pre-1970 instant, a leap day, and the four-digit-year boundary). `getUTCMonth` is 0-based, matching JS; every accessor and `getTime` render as an integer; `toISOString` always renders millisecond precision, UTC.

  The Rust runtime additionally gains a hand-rolled proleptic-Gregorian calendar (`date.rs`, Hinnant's `civil_from_days`/`days_from_civil`) and a `JsValue::Date`/`minijinja::Value` native receiver shape — no new crate dependency.

- ea50cdc: Fix #2289: a fragment-rooted child component (`'use client'` component returning `<>…</>`) now hydrates with its parent's live props — callbacks and reactive getters included — instead of silently losing every function-valued prop.

  - `@barefootjs/client`: `$c` / `findSsrScopeBySlotIn` gain a comment-scope fallback (`findCommentChildScope`) that resolves a child declared by a `<!--bf-scope:<parentId>_<slotId>|h=…|m=…-->` marker, registers its proxy element, and hands it to `initChild` — so the child's init runs with the parent's real prop object rather than never running at all (the props JSON in the marker only ever carried the JSON-safe subset). `getCommentScopeBoundary` now honours a paired `<!--bf-/scope:<scopeId>-->` end marker so a fragment scope's queries stop at its real last root instead of leaking onto later parent-owned siblings (the reported misattached-aria symptom); HTML without the end marker falls back to the old heuristic.
  - `@barefootjs/shared`: new `BF_SCOPE_COMMENT_END_PREFIX` constant.
  - `@barefootjs/hono`, `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/twig`, `@barefootjs/xslate`, `@barefootjs/mojolicious`, `@barefootjs/blade`, `@barefootjs/rust`, `@barefootjs/php`, `@barefootjs/perl`: fragment-rooted templates emit the paired `bf-/scope` end marker after the fragment's last root.
  - `@barefootjs/router`: region diffing normalizes the new end marker's volatile scope id.

## 0.20.0

### Patch Changes

- 39a82a9: Fix #2272: graduate the remaining catalogue pins on Blade, Twig, Xslate, and Mojolicious.

  - **#2260** (controlled/derived boolean SSR seeds) — Blade and Twig (PHP) and Xslate and Mojolicious (Perl, via the shared `BarefootJS.pm` runtime) already picked up the shared-layer `freeIdentifiers()` fix from the original #2260 landing; their `toggle`/`switch`/`checkbox` `skipDataPoints` pins were simply never removed. Verified against real conformance runs — no code changes needed for this part.
  - **#2261** (dynamic style value sanitization) — Xslate's `style-object-dynamic` pin was likewise a leftover: the adapter and shared Perl runtime were already fixed when #2261 landed across all 8 adapters, but this one pin was missed.
  - **#2262** (`.flat(dynamicDepth)` stringification) — Mojolicious's `.join()` lowering called Perl's native `join()` builtin directly on the dereferenced array, bypassing the shared runtime's `join` method entirely; a nested-array element (e.g. `.flat(0)`'s shallow copy) stringified to its Perl memory address (`ARRAY(0x...)`) instead of JS's recursive comma-join. Now routes through `bf->join(...)`, matching Xslate's existing `$bf.join(...)` routing. The shared Perl runtime's own `string()`/`join()` methods also gained the same recursive-array-stringification fix Go/ERB already had (`.flat`'s shallow copy stringified via `Array.prototype.toString`'s `join(',')` semantics, applied recursively), since neither previously handled a nested ARRAY-ref element at all.

  Removes every remaining `toggle:gen:pressed:true` / `switch:gen:checked:true` / `checkbox:gen:checked:true` / `style-object-dynamic:gen:color:markup` / `array-flat-dynamic-depth:gen:depth:zero` / `array-flat-dynamic-depth:gen:depth:negative` pin across the four adapters — all four `skipDataPoints` sets are now empty.

## 0.19.1

### Patch Changes

- cff038f: Fix #2261: dynamic `style={{ … }}` object-literal values that could break out of a CSS declaration now match Hono's oracle behavior — the unsafe `key:value` pair is dropped entirely — instead of being kept (merely HTML-escaped) as every non-Hono adapter previously did.

  Hono's own `hasUnsafeStyleValue` guard (`hono/jsx/utils.ts`) is a hand-rolled structural scan for characters that could escape a CSS declaration (unbalanced quotes/brackets, bare `;`/`{`/`}`, unterminated comments) — NOT real CSSOM property validation. It is the contract every adapter's SSR output must match byte-for-byte.

  Each adapter gains a single `style_object`/`bf_style_object`/`StyleObjectToCSS` runtime helper (ported byte-for-byte from Hono's scan) that builds the whole CSS string at once: unsafe pairs are omitted, safe values are still HTML-escaped afterward (a structurally "safe" value can still carry a literal `"`/`'`/`&`). `tryLowerStyleObject` in each adapter now emits a single call to this helper instead of per-pair string interpolation.

  - Go: `hasUnsafeStyleValue` + `StyleObjectToCSS` in `bf.go`, registered as `bf_style_object`.
  - ERB/Rust/Jinja/Twig/Blade/Xslate/Mojolicious: analogous `style_object` runtime methods (Rust and PHP and Perl runtimes are each shared across two adapters — minijinja, Twig+Blade, and Xslate+Mojolicious respectively).

  Removes the `style-object-dynamic:gen:color:markup` `skipDataPoints` pin from all eight adapters' conformance tests.

## 0.19.0

## 0.18.7

## 0.18.6

### Patch Changes

- 8a313ff: Fix `.length` on strings in the ParsedExpr evaluator (`BarefootJS::Evaluator`, shared by the Mojolicious and Xslate adapters) to count Unicode codepoints instead of UTF-8 bytes. Perl previously counted raw bytes, diverging from JS on any non-ASCII string (e.g. `"café".length` was `5` instead of `4`); it now agrees with JS — and with the Go/Ruby/Python/PHP evaluators, which already counted codepoints — for any BMP-only string. Astral characters (emoji, CJK extension ideographs) still diverge from JS's UTF-16 code-unit count on every backend, a separate, documented, and still-open limitation (#2196 Level 2).

## 0.18.5

### Patch Changes

- 73927ab: Support a JSX element passed as a non-`children` prop (`<Card header={<strong>Title</strong>}>`, the slot / render-prop-lite pattern) on all 8 template adapters. Every adapter already had a mechanism to forward the reserved `children` slot from a parent template into a child render (a captured buffer slice, a `{% set %}` block, a Kolon macro, a Go struct field, ...); named JSX-valued props reuse that exact same mechanism, keyed by the prop's own name instead of `children`, rather than inventing a new shared capture path.

  - **Go**: bakes the value the same way real children are baked (`extractTextChildren` / `extractHtmlChildren`, falling back to `extractScopedHtmlChildren` when the root needs the parent's runtime scope id) and emits it as its own struct field.
  - **Jinja / Twig / Rust (minijinja)**: a `{% set captureName %}...{% endset %}` block per named slot, passed as a dict/hash entry.
  - **Text::Xslate**: a Kolon `macro NAME -> () { ... }` per named slot, called immediately in the hash literal.
  - **Blade**: a PHP output-buffering capture (`ob_start()` / `ob_get_clean()`), wrapped in `$bf->backend->mark_raw(...)` so the child's `{{ }}` doesn't re-escape it.
  - **Mojolicious / Text::Xslate (Perl)**: a `begin %>...<% end` capture (Mojo) / immediate macro call (Xslate) passed into `render_child`'s named-arg list. The shared `BarefootJS.pm` runtime's `render_child` now materializes _every_ prop value (previously only the reserved `children` key) — a no-op for any value that isn't a captured CODE ref, so this generalizes safely to both backends.
  - **ERB**: the same output-buffer-slice capture already used for `children`, but ERB's `<%=` (unlike every other adapter's template tag) has no built-in "safe string" wrapper it can bypass escaping on for a read-back, so the runtime gains one: a new `BarefootJS::SafeString` marker class, returned by `Backend::Erb#mark_raw` (previously an identity no-op) and recognized by `Context#h` to skip re-escaping already-finished HTML forwarded across a parent/child template boundary.

  `jsx-element-prop` graduates from a render divergence to a passing render on all 8 template adapters.

- e5814a3: Support `Math.min(a, b)` / `Math.max(a, b)` / `Math.abs(v)` over a signal on all 8 template adapters. `Math.floor`/`Math.ceil`/`Math.round` were already registered in each adapter's `templatePrimitives` map (the per-adapter "identifier-path callees rendered in template scope" registry — the shared parser already recognized all six `Math.*` methods uniformly), but `min`/`max`/`abs` were missing entries, so calling them over a signal silently rendered empty.

  Added `Math.min` (arity 2), `Math.max` (arity 2), and `Math.abs` (arity 1) to each adapter's `templatePrimitives` constants table, backed by a runtime helper per language: Go's new `Abs` (`bf.go`, alongside the existing `Min`/`Max`), the shared Perl runtime's `min`/`max`/`abs` (Mojolicious + Text::Xslate, `CORE::abs` to avoid an ambiguous-call warning against the package's own `abs` sub), Python's `min`/`max`/`abs` (native `min`/`max`/`abs`-shaped logic with explicit NaN guards), Ruby's `min`/`max`/`abs` (guarding `#nan?` calls the way `finite_number?` already does, since `number()` can return a plain Integer), the shared PHP runtime's `min`/`max`/`abs` (Twig + Blade), and Rust's `js_min`/`js_max`/`js_abs` (`num.rs`) wired into the minijinja adapter's method dispatch.

  Every `min`/`max` implementation propagates NaN explicitly rather than relying on native comparison operators or built-ins: JS `Math.min(NaN, 5)` is `NaN`, but a native `<`/`>` comparison against NaN is always false in IEEE-754 (silently picking the non-NaN operand), and Rust's `f64::min`/`f64::max` specifically follow IEEE-754 `minNum`/`maxNum` semantics (return the non-NaN operand when only one side is NaN) rather than JS's either-NaN-wins-NaN rule. Fixed a related, previously-uncaught bug this exposed in Go's **existing** `Min`/`Max` (predating this PR, only surfaced once these methods gained golden-vector coverage): they converted operands via `toFloat64`, which silently coerces an unrecognized type (e.g. a non-numeric string) to `0` instead of `NaN` — switched to `Number` plus explicit `math.IsNaN` guards.

  New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) cover order-independence, negative operands, and NaN propagation for `min`/`max`, plus negative/positive/zero/NaN for `abs`, run against Go, Perl, Python, Ruby, and PHP via the shared cross-language harness, with a matching Rust vector test. Hand-written unit test coverage added to each runtime's `template_primitives`-style suite (Perl, Python) mirroring the same cases.

  `math-methods` graduates from a render divergence to a passing render on 7 of 8 template adapters. Go alone keeps the divergence, now with an updated, accurate reason: the fixture's fractional signal value (`-7.6`) is typed as Go `int` (zero value) rather than `float64` — the same root cause already tracked as the separate `number-tofixed` divergence (`typeInfoToGo`'s `kind: 'primitive'` branch hard-codes any TS `number` to Go `int`, never consulting the literal value), not a registry gap; `Math.min`/`Math.max`/`Math.abs` are now correctly registered and lowered on Go.

- be2b48d: Support `String.prototype.replaceAll(pattern, replacement)` with a string pattern. Previously refused at compile time with BF101 (no lowering existed); the string-pattern form now lowers through a new `replaceAll` `ArrayMethod` IR member — parsed with the same arity/regex/object-literal gates as `.replace` (a regex-literal pattern stays refused, matching `.replace`'s deferred-form treatment) — to a dedicated all-occurrences helper on every backend: Go `bf_replace_all` (`strings.ReplaceAll`), the shared Perl runtime's `replace_all` (Mojolicious + Text::Xslate, index/substr loop keeping the replacement literal), Python's `bf.replace_all` (native `str.replace`, already global by default), Ruby's `bf.replace_all` (an index/splice loop — deliberately not `String#gsub`, which interprets `\1`/`\&` backreferences in the replacement even for a literal pattern), the shared PHP runtime's `replace_all` (`str_replace`, with the empty-pattern case hand-rolled since PHP's `str_replace("")` is a no-op unlike JS), and Rust's `bf.replace_all` (native `str::replace`, already global by default).

  A dedicated helper, not the existing `.replace` lowering with a flag — reusing the first-occurrence helper would have silently truncated the replacement to one match. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) mirror `.replace`'s cases with a multi-occurrence receiver as the flagship, catching that exact swapped-lowering bug on every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP) plus a matching Rust vector. The `string-replaceall` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- 56241b8: Dispatch `.slice()` to a string branch in every backend's runtime helper. `word.slice(0, 4)` on a `string` prop rendered empty (Go/Ruby/Perl/PHP/Rust) or `[]` (Python/Perl EP text) instead of the substring — the adapter can't disambiguate a string receiver from an array receiver at compile time (both lower through the same `bf_slice`/`bf.slice` call), so the compiled template already emits the correct polymorphic call; only the runtime helper itself needed a string branch, the same way `.includes()` already dispatches on the runtime value's type. Negative start (`slice(-4)`), an absent end (`slice(4)`), out-of-range clamping, and multi-byte characters (indexed by code point, not byte offset) all match the JS reference. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts`) pin the string-receiver shape across every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP), plus a matching Rust test. The `string-slice` fixture graduates from all eight template adapters' `renderDivergences` declarations.
- 9b3707a: Support `String.prototype.trimStart()` / `.trimEnd()`. Previously refused at compile time with BF101 (no lowering existed); each now lowers through a dedicated `trimStart` / `trimEnd` `ArrayMethod` IR member — separate members, not a shared `trim` member with a `side` flag, matching the existing `padStart`/`padEnd` and `startsWith`/`endsWith` precedent — to a dedicated one-sided helper on every backend: Go `bf_trim_start` / `bf_trim_end` (`strings.TrimLeftFunc` / `TrimRightFunc` with `unicode.IsSpace`), the shared Perl runtime's `trim_start` / `trim_end` (Mojolicious + Text::Xslate, one-sided `\s` regex), Python's `bf.trim_start` / `bf.trim_end` (native `str.lstrip()` / `rstrip()`), Ruby's `bf.trim_start` / `bf.trim_end` (one-sided `\p{Space}` regex), the shared PHP runtime's `trim_start` / `trim_end` (one-sided `preg_replace`), and Rust's `bf.trim_start` / `bf.trim_end` (native `str::trim_start()` / `trim_end()`).

  Neither has an array equivalent, so unlike `.slice()` there's no receiver-type ambiguity to resolve — each is a plain new method with runtime-type dispatch shared with `.trim()`. Dedicated one-sided helpers, not the existing `.trim()` lowering with a flag — reusing the both-sides helper would have silently stripped whitespace from the wrong side. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) and hand-written runtime unit tests mirror `.trim()`'s cases with a both-sided-whitespace receiver as the flagship, catching that exact swapped-lowering bug on every runtime. The `string-trim-sided` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

## 0.18.4

## 0.18.3

## 0.18.2

## 0.18.1

## 0.18.0

### Minor Changes

- 477406d: Dynamic `.flat(depth)` and a widened `ParsedExpr` runtime evaluator, across all six runtime implementations (#2094, refs #2069).

  - **Dynamic `.flat(depth)`**: a non-literal depth expression (a numeric prop, signal read, arithmetic, …) that itself resolves to a supported `ParsedExpr` is now accepted instead of refusing with BF101 — the depth is coerced at render time per JS `ToIntegerOrInfinity` (truncate toward zero; NaN / negative → `0`; `Infinity` / a huge finite value → flatten fully). The `array-method`/`flat` IR node gains an optional `depthExpr`; the shared `flatMethod` emitter interface widens to `FlatDepth | { expr: ParsedExpr }`. Every runtime routes a dynamic depth through a NEW `flat_dynamic`-family helper (Go `bf_flat_dynamic`/`FlatDynamicDepth`, Perl `bf->flat_dynamic`, Ruby/Python/PHP `flat_dynamic`, Rust `bf.flat_dynamic`) — deliberately separate from the existing `flat` helper (whose `-1` argument is a compile-time sentinel meaning "flatten fully", the opposite of what a genuinely dynamic `-1` means per JS). Coercion parity is pinned by new `flat_dynamic` golden helper vectors run by every backend.
  - **Evaluator nested-callback widening**: the higher-order-callback runtime evaluator (`serializeParsedExpr`/`toEvalNode`) now serializes `.map(cb)` / `.filter(cb)` (1- or 2-param arrows, recursively — nesting is unbounded) and `.join(sep?)` instead of refusing them, so a predicate/projection body like `x => x.tags.filter(t => t.active).length > 0` or `posts.flatMap(p => p.tags.map(t => '#' + t)).join(' ')` now lowers on every template adapter instead of surfacing BF101. `.map`/`.filter` reuse the ordinary `call`/`member`/`arrow` node shape (not a bespoke wrapper), matching the shape the `eval-vectors.json` golden corpus already carries. A nested `.some`/`.find`/`.every`/`.sort`/`.reduce`/`.flat`/`.flatMap` inside a callback body is still refused. All six runtime evaluators implement the new node shapes (Go `eval.go` as the reference, ported to Perl `BarefootJS::Evaluator` — shared by Mojolicious and Xslate — plus Ruby, Python, PHP, and Rust), with 11 new golden eval-vector cases pinning cross-backend parity (join semantics incl. null→`''`, 2-param arrows, the `.length` composition, and a doubly-nested map+join).
  - **`.flatMap(fn, thisArg)`**: the already-correct 2-arg form (the parser has always kept `thisArg`, and every adapter has always ignored it — arrows ignore `this`) is now pinned by a conformance fixture.

  New conformance fixtures (`array-flat-dynamic-depth`, `array-flatmap-nested-map`, `array-flatmap-nested-filter-join`, `array-flatmap-thisarg`) run on every adapter.

- 36fec0e: Lower array-index / nested / rest destructure `.map()` callback params on all template adapters (#2087, refs #2069).

  `LoopParamBinding` gains a structured `segments` path (field/index steps with `isIdent` classification) and the shared gate — renamed `isLowerableLoopDestructure`, old name kept as a deprecated alias — now admits fixed bindings at any path depth (`([k, v])`, `{ cells: [head] }`, `{ user: { name } }`), array-rest (`[first, ...tail]`, lowered as the exact slice), and object-rest used as member access or as a `{...rest}` spread onto an intrinsic element (lowered as a true residual bag via a new per-adapter `omit` runtime helper feeding the existing `spread_attrs` pipeline; ERB uses native `Hash#except`).

  The `rest-destructure-{object-spread,array,nested}-in-map` conformance fixtures graduate from BF104 pins to real-engine HTML comparison on all seven template adapters, alongside the new `destructure-array-index-in-map` / `destructure-nested-object-in-map` fixtures. Still refused (BF104): bare value uses of an object-rest name, spreads onto components/providers, `.filter().map(destructure)` chains, and `__bf_`-prefixed binding names.

  Collateral hardening: `static-array-from-props(-with-component)`'s destructure no longer trips BF104, which exposed an orthogonal gap — a loop array bound to a computed function-scope const would silently render empty. Template adapters now raise a narrow BF101 for that shape instead.

- fa03384: Fix multi-component registry modules (Toast/Dialog/Tabs/DropdownMenu) 500ing on the Perl (mojo) adapter (#2132). A registry module exporting several components from one file compiles to one EP template per component, but the build manifest carried a single `markedTemplate` per entry, so `register_components_from_manifest` never registered the sub-components and every `render_child('toast_provider')` died with "No renderer registered".

  - **`@barefootjs/cli`**: for `templatesPerComponent` adapters, each manifest entry now carries a `components` map — one row per exported component with its own `markedTemplate` and `ssrDefaults`, keyed by the component name. The key comes from the compiler's new structural `componentName` stamp, not the template basename (a single-component file's template is named after the source file, e.g. `index.html.ep`). Additive: every runtime parses manifest entries key-by-key, so older runtimes ignore the new field.
  - **`@barefootjs/jsx`**: `FileOutput` gains an optional `componentName`, set on `markedTemplate` / `ssrDefaults` outputs so the build pipeline can pair them per component without basename guessing.
  - **`@barefootjs/perl`**: `register_components_from_manifest` registers one child renderer per `components` row under the snake_cased component name the compiled templates call (`toast_provider`, `toast_title`, …), seeding each child from its own per-component `ssrDefaults`. Per-component registrations win over the directory-name key — for `ui/toast/index` the key `toast` now resolves to Toast's own template instead of the module's first template (ToastProvider). Manifests from older builds (no `components` map) keep the directory-name behaviour.
  - **`@barefootjs/mojolicious`** (`BarefootJS::Backend::Mojo`): `render_named` now dies when `render_to_string` returns undef (missing template) instead of letting the calling template's `<%==` silently render the child subtree as an empty string, and the active `bf.instance` swap is `local`ized so it's restored when a nested render dies.

### Patch Changes

- 8cb982c: Fix `props_attr` truncating the `bf-p` hydration payload: the encoded props JSON is embedded in a single-quoted attribute, so a raw `'` inside any string value (e.g. a blog paragraph) terminated the attribute early and the client hydrated from broken JSON (island text bound to props rendered empty). The JSON is now attribute-escaped with each runtime's existing HTML escape (`&#34;`/`&#39;`, matching the Go and JS adapters' behavior); the browser entity-decodes the attribute, so the client's `JSON.parse` sees the original text. Same fix applied to the Perl, Python, Ruby, and Rust runtimes, each with a new `props_attr` round-trip test.

## 0.17.1

### Patch Changes

- 6b3bba3: Lower value-producing `.map(cb)` on the template-string adapters via the #2018 runtime evaluator (#2073). A `.map()` whose callback returns a value (the blog-showcase shape `` p.tags.map((t) => `#${t}`).join(' ') ``) previously refused with BF101 on Go / Mojo / Xslate; `map` now joins `CALLBACK_METHODS`, the projection body serializes per element through the new `map_eval` helpers (`bf->map_eval` / `$bf.map_eval` / `bf_map_eval` + `BarefootJS::Evaluator::map_json` / Go `MapEval`), one result per element with no flatten, composing through the existing `.join` lowering. The JSX-returning `.map` is an IRLoop upstream and unaffected; the fall-throughs (a bare `arr.map` reference or a function-reference callback) still refuse loudly.
- 882847c: SSR-compute memos derived from the `createSearchParams()` env signal (#2075), building on the #1922 per-request readers — including LIST-valued filter memos on Go. Env-signal handling is now open-closed: a new `ENV_SIGNAL_READERS` registry in `@barefootjs/jsx` (`envSignalReaderFor` / `envSignalLocalNames`) supplies the canonical reader name and method set, so a future env signal registers once instead of growing per-adapter branches. Mojo/Xslate seed derived memos in-template from the registry-resolved canonical reader (aliased getters canonicalise), with the seed-availability check allowing lowering-internal bindings (arrow/lambda params, Perl's `$_`, Kolon's `$bf`). Go lowers scalar derived memos (`get('k')` bare and `?? '<lit>'` defaulted) and list-filter memos (`props.items.filter(p => …tag()…)` → `bf.FilterEval` with the predicate's getter calls materialized into the env) in the generated constructor, typing filter memos `[]any`. The runtime evaluator gains its first `array-method` — `.includes` (array SameValueZero membership / string substring) — implemented isomorphically in Go and Perl and pinned by new golden vectors; `.every`/`.some` predicates using `.includes` now route through the evaluator on the Perl adapters too. The pre-existing template-position helpers (`bf_includes`, `$bf->includes`) now share the same SameValueZero equality — previously Go used `reflect.DeepEqual` (int/float64 never matched, `[NaN].includes(NaN)` was false) and Perl used stringy `eq` (`[2].includes("2")` was wrongly true) — so `.includes` returns the JS answer regardless of position.

## 0.17.0

### Minor Changes

- 59b4efc: `queryHref` SSR parity for the Mojolicious and Xslate adapters (#2042).

  `queryHref(base, { … })` now lowers to a `query` runtime helper on the Perl adapters, matching the go-template `bf_query` lowering shipped in #2044:

  - **Mojolicious** lowers it to `bf->query(base, …)`, **Xslate** to `$bf.query(base, …)`. Each object property becomes a `(guard, key, value)` triple; the helper includes a pair iff its guard is truthy AND its value is a non-empty string — so a plain `key: v` passes guard `1`, and a conditional `key: cond ? v : undefined` passes the lowered condition (mirroring the client's `if (value)`).
  - A new `query` helper in the shared Perl runtime (`BarefootJS.pm`) builds the URL with `URLSearchParams.set` overwrite semantics and `application/x-www-form-urlencoded` encoding (space → `+`, UTF-8 byte-wise), so the rendered query string equals the browser / Hono render byte-for-byte.
  - `@barefootjs/jsx` gains a backend-neutral `matchQueryHrefCall` / `queryHrefArgs` helper shared by the SSR adapters' lowering.

  Recognition handles aliased imports and both the `@barefootjs/client` and `@barefootjs/client/runtime` entry points. A non-literal params object falls back to the generic lowering.

- caba215: `queryHref` now accepts an **array value** for multi-value query keys (#2048, the Q4 follow-up to #2042): `queryHref(base, { tag: ['a', 'b'] })` → `?tag=a&tag=b`, i.e. `URLSearchParams.append` rather than `set`. Empty / falsy members are skipped (same truthy-omit as a scalar), so an empty — or all-empty — array contributes nothing. `QueryParamValue` becomes `string | string[] | null | undefined`.

  This works across the client and all SSR adapters byte-for-byte:

  - **`@barefootjs/client`**: `queryHref` appends each non-empty array member.
  - **`@barefootjs/perl`** (Mojolicious + Xslate via the shared `query` helper): an array ref appends one pair per non-empty member.
  - **`@barefootjs/go-template`**: `bf_query` appends each non-empty member of a `[]string` (or `[]any`) value. To support this, the value-emptiness check moved from the lowering into the `bf_query` helper itself — a plain `key: v` now lowers to a `(true)` include and a conditional to `(cond)`, and the helper drops an included-but-empty value. This matches the client and Perl exactly (it also removes the previous Go-only divergence where an explicitly-included empty value was kept as `k=`); rendered output for existing scalar usage is unchanged.

  The `query` helper's array behaviour is conformance-tested across the Go and Perl backends via the shared golden helper vectors.

### Patch Changes

- b57ed47: Lower `.flatMap(proj)` through the runtime evaluator (#2018, P3). The projection
  body serializes to a ParsedExpr JSON blob and `bf_flat_map_eval` /
  `bf->flat_map_eval` / `$bf.flat_map_eval` projects each element then flattens
  one level, generalizing the structured self / field / tuple
  (`bf_flat_map` / `bf_flat_map_tuple`) catalogue to any pure projection. A
  projection the evaluator can't model falls back to the structured helper. The
  shared runtime gains `BarefootJS::Evaluator::flat_map` / `flat_map_json` and a
  `flat_map_eval` controller helper (Go `FlatMapEval`, registered as
  `bf_flat_map_eval`). Rendered HTML is unchanged; only the emitted template text
  moves to the evaluator helper. (`.flat(depth?)` is a non-callback array method
  and stays folded.)
- 39fc2ea: Lower standalone `.sort(cmp)` / `.reduce(fn, init)` on the Mojolicious and
  Xslate adapters through the runtime evaluator (#2018, P1 — the Perl half of the
  Go change). The comparator / reducer body is serialized to a ParsedExpr JSON
  blob and evaluated per element by the new `bf->sort_eval` / `bf->reduce_eval`
  (`$bf.sort_eval` / `$bf.reduce_eval` in Xslate) helpers, with captured free
  variables threaded as a `base_env` hashref — generalizing the fixed `bf->sort` /
  `bf->reduce` catalogues to any pure comparator / reducer body. A comparator the
  evaluator can't model (e.g. `localeCompare`) falls back to the legacy `bf->sort`
  path, so behavior there is unchanged. The shared Perl runtime gains
  `BarefootJS::Evaluator::fold_json` / `sort_by_json` (the JSON-string seam the
  templates emit into) and the `sort_eval` / `reduce_eval` controller helpers.
  Rendered HTML is unchanged; only the emitted template text moves to the
  evaluator helpers. The chained `.sort().map()` / `.filter().map()` loop-hoist
  keeps the legacy path until its own phase (P3).
- 6147144: Lower higher-order methods (`.filter` / `.find` / `.findIndex` / `.findLast` /
  `.findLastIndex` / `.every` / `.some`) on the Mojolicious and Xslate adapters
  through the runtime evaluator (#2018, P2 — the Perl half of the Go change). The
  predicate body serializes to a ParsedExpr JSON blob and emits
  `bf->filter_eval` / `bf->find_eval` / `bf->find_index_eval` / `bf->every_eval` /
  `bf->some_eval` (`$bf.…` in Xslate), with captured free vars threaded as a
  `base_env` hashref — the same JS-faithful evaluator the Go adapter uses, so the
  two SSR backends stay byte-isomorphic. A predicate the evaluator can't model
  (e.g. a method-call predicate) falls back to the inline `grep` / Kolon-lambda /
  `bf->find` lowering, and `.filter(Boolean)` keeps its inline truthiness form.

  The shared `BarefootJS` runtime gains `filter_eval` / `every_eval` / `some_eval`
  / `find_eval` / `find_index_eval` controller helpers, delegating to the
  `BarefootJS::Evaluator` predicate helpers. Rendered HTML is unchanged; only the
  emitted template text moves to the evaluator helpers.

## 0.16.0

## 0.15.2

## 0.15.1

## 0.15.0

### Minor Changes

- 8d2cbe8: `searchParams()` (router v0.5) now renders at SSR on the Mojolicious and Xslate template adapters, so the cross-adapter `search-params` conformance fixture (`{searchParams().get('sort') ?? 'none'}`) runs on Perl too instead of being skipped (#1922, follow-up to the Go support).

  - **Lowering** (`@barefootjs/jsx` shared helpers `importsSearchParams` / `matchSearchParamsMethodCall`, consumed by both Perl adapters): `searchParams().get(k)` is recognised as an env-signal method call and lowered to a real method call on the per-request reader — `$searchParams->get('sort')` (Mojo) / `$searchParams.get('sort')` (Xslate) — instead of the broken generic deref (`$searchParams->{get}` / `$searchParams.get`, which dropped the call + argument). Scoped to components that import `searchParams` from `@barefootjs/client`.
  - **Runtime** (`@barefootjs/perl`): new `BarefootJS::SearchParams` — a core-Perl, framework-agnostic reader. `new($query)` parses an `application/x-www-form-urlencoded` query (leading `?`, `+`/`%XX` decoding tolerated); `get($key)` returns the first value, or `undef` when absent. Because the adapters lower `??` to Perl's defined-or `//` (which coalesces only `undef`), this matches JS `??` exactly — an absent key falls back to the author's default while a present-but-empty value (`?sort=`) keeps the empty string (a closer match than the Go adapter, whose `or` lowering also coalesces `''`).
  - **Mojolicious wiring** (`@barefootjs/mojolicious`): the plugin's `before_render` hook seeds the `$searchParams` template var per request from `$c->req->query_params`, so `searchParams()` resolves the live query during SSR (the client re-reads `window.location` on hydration). A caller-set value wins (`//=`).
  - **Xslate**: the backend is framework-agnostic, so the host passes a `searchParams => BarefootJS::SearchParams->new($query)` template var (the conformance harness seeds an empty-query reader; production hosts thread their request query).

- 6547370: Variable element-access + `.toFixed`, and `/* @client */`-guarded memo SSR folding (#1897, data-table):

  - `@barefootjs/jsx`: new `index-access` `ParsedExpr` kind for element access with a non-literal index (`selected()[index]`, `rows[i + 1]`). Previously refused as "Complex computed property access"; now supported and dispatched through a new `ParsedExprEmitter.indexAccess` arm. The Perl adapters disambiguate array (`->[$i]`) from hash (`->{$k}`) deref by the index's type; Xslate/Hono use the language's polymorphic `[]`; Go emits the `index` builtin.
  - `@barefootjs/jsx`: `.toFixed(digits?)` lowers as a new `array-method` across all adapters — `bf->to_fixed` / `$bf.to_fixed` (new Perl runtime helper), `bf_to_fixed` (new Go runtime helper, `fmt.Sprintf("%.*f", …)`), native `.toFixed` on Hono.
  - `@barefootjs/jsx`: `extractSsrDefaults` now folds a block-body memo through a statically-resolvable `if (cond) return …` guard, so a `/* @client */`-guarded memo (`const key = sortKey(); if (!key) return rows; … sort …`) seeds its default-state early-return value instead of `null`.
  - `@barefootjs/mojolicious`: the test harness seeds a root signal whose initial is `null` / unevaluable as `undef` (rather than skipping it), so a getter read only in a child-prop expression doesn't fault strict vars.

  With these, the composed `data-table` demo compiles clean on both Perl adapters and renders structurally byte-identical to Hono on real Mojolicious / Text::Xslate. It stays pinned in `skipJsx` on a single remaining divergence — the scope-ID of imported components inside the keyed `.map` (a hydration-scope concern tracked with #1896), not an expression-lowering gap.

### Patch Changes

- 1f8b1e0: Nested `render_child` calls now resolve and carry correct slot identity. Two fixes (#1897):

  - A child template rendering another imported component (AccordionTrigger → ChevronDownIcon) executed against a fresh `BarefootJS` instance whose child-renderer registry started empty — the registry is now shared with each child instance (test harnesses + `register_components_from_manifest`).
  - `render_child` now invokes the renderer as `$renderer->($props, $invoking_bf)`, and renderer closures derive the child's scope/slot identity from the caller's scope id instead of the registrant's. A grandchild now mounts as `root_s0_s0` rather than collapsing to `root_s0` and colliding `(host, slot)` pairs (#1249 slot-identity contract). Renderer contract note: unpack `@_` (`my ($props, $caller) = @_;`) — a one-argument subroutine signature (`sub ($props)`) enforces arity and will die on the second argument.

## 0.14.0

## 0.13.0

## 0.12.0

## 0.11.0

## 0.10.1

## 0.10.0

## 0.9.6

## 0.9.5

## 0.9.4

## 0.9.3

### Patch Changes

- 03c7a3c: Propagate SSR context (`<Ctx.Provider value>` → `useContext`) on the Mojolicious and Text::Xslate adapters, graduating the `context-provider` conformance fixture to Hono parity.

  Both adapters previously emitted a child template that read an un-seeded consumer variable (`$theme`), so the provider value never reached the descendant — the fixture was skipped (Go already implemented this in #1768; the Perl side was a deferred follow-up).

  The Perl runtime now mirrors the client `provideContext` / `useContext`:

  - `BarefootJS.pm` gains `provide_context` / `revoke_context` / `use_context`, backed by a package-level value stack. SSR rendering is synchronous and the provider's push/pop are perfectly balanced, so the stack always unwinds at the end of each provider subtree — and a package global (rather than `$c->stash` or the backend) is the one store reliably shared between a parent template and the child templates it renders via `render_child` (the Xslate backend runs with `c => undef`; the Mojo path lazily builds a backend per instance).
  - **Mojo**: `emitProvider` brackets the children with `<% bf->provide_context('Ctx', <value>); %>` … `<% bf->revoke_context('Ctx'); %>`, and each `useContext` consumer is seeded with `% my $x = bf->use_context('Ctx', <default>);`.
  - **Xslate**: same, using the inline `<: $bf.provide_context(...) :>` / `<: $bf.revoke_context(...) :>` form (both return `''`, so the interpolation emits nothing) and a `: my $x = $bf.use_context('Ctx', <default>);` line-statement seed.

  Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

- 42e0ed9: Graduate the `toggle-shared` conformance fixture to Hono parity on the Mojolicious and Text::Xslate adapters — a keyed `.map` of sibling `ToggleItem` children, each with a per-item prop-derived signal. Three gaps were closed (#1297):

  1. **Prop-derived signal SSR seeding.** A signal whose init derives from a prop (`createSignal(props.defaultOn ?? false)`) is now seeded in-template from the passed prop (`% my $on = ($defaultOn // 0);` / `: my $on = ($defaultOn // 0);`), so a loop child honours its own per-item prop instead of the static default. The lowering is gated by `isSupported` (object/array/constant inits never reach `convertExpression*`, so they don't record a spurious BF101 and keep their existing ssr-defaults seeding) and skipped on Text::Xslate for a same-name signal (Kolon can't express `: my $x = … $x …`; those stay on the harness/manifest seeding, which already resolves them from the prop).

  2. **Loop-child scope id.** A loop child now gets a fresh `<ComponentName>_<rand>` scope id (the PascalCase component name) instead of a parent-slot id, matching the Hono reference (`normalizeHTML` canonicalises `<ComponentName>_<rand>` → `<ComponentName>_*`).

  3. **`data-key`.** The JSX `key` (a reserved prop) now lands as `data-key="…"` on the child scope root, for keyed-loop reconciliation parity. `BarefootJS.pm` gains a `_data_key` field + `data_key_attr` helper; `render_child` sets it from the `key` prop; the component root emits it (`bf->data_key_attr` / `$bf.data_key_attr()`), so non-keyed renders add nothing.

  Note: prop-derived signals/memos are now computed in-template from the props they derive from, so a host seeds the _prop_ (e.g. `initial`) rather than the signal value directly. Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

## 0.9.2

## 0.9.1

## 0.9.0

### Minor Changes

- 848896b: Add `runAdapterConformanceTests` for the Text::Xslate adapter (with a
  `renderXslateComponent` test renderer), validated against the same shared
  fixture corpus as mojo.

  Make the adapter's runtime-helper calls consistent: every JS-semantics-sensitive
  value operation goes through a `$bf` method, so the runtime's JS-compat handling
  is always applied (rather than a raw Kolon builtin). `.filter` / `.every` /
  `.some` / `.find` / `.findIndex` / `.findLast` / `.findLastIndex`,
  `.toLowerCase` / `.toUpperCase`, `.join`, and `.length` lower to the
  corresponding `$bf` methods — new methods
  on the `BarefootJS` runtime in `@barefootjs/perl`. This also fixes a latent bug:
  `.length` previously used Kolon's array-only `.size()`, which faults on a string;
  `$bf.length` handles both arrays (element count) and strings (char count).

  The skip list is verified, not inherited: the six fixtures mojo skips for
  Perl-EP scoping faults (`logical-or-jsx`, `nullish-coalescing-jsx`,
  `branch-map`, `return-logical-or`, `return-nullish-coalescing`, `return-map`)
  all PASS on Xslate, because Kolon resolves variables from the per-render vars
  rather than Perl lexicals. `style-object-dynamic` is pinned as a `BF101`
  diagnostic (a clean refusal) rather than skipped. Eight fixtures remain skipped
  (SSR context, multi-component scope-id harness, Phase-2b `site/ui` primitives),
  each confirmed to genuinely fail.

## 0.8.0

### Minor Changes

- 3ed9659: Add `BarefootJS::DevReload` — framework-agnostic dev browser auto-reload. The
  shared module provides the browser snippet, the `<dist>/.dev/build-id` reader,
  and a ready-made PSGI streaming app (`->to_app`) for the SSE endpoint, so plain
  PSGI/Plack hosts (e.g. the Text::Xslate backend) get the same `barefoot build
--watch` auto-reload as Mojolicious. `Mojolicious::Plugin::BarefootJS::DevReload`
  now delegates its snippet and build-id logic to the shared module (no behaviour
  change).

## 0.7.0

### Minor Changes

- ac91bc6: Extract the engine-agnostic Perl runtime (`BarefootJS.pm`) into a new
  `@barefootjs/perl` package. `@barefootjs/mojolicious` now depends on it and
  keeps only the Mojo-specific pieces — `BarefootJS::Backend::Mojo`, the
  `Mojolicious::Plugin::BarefootJS` binding, and the compile-time adapter that
  emits Embedded Perl (`.html.ep`).

  The runtime is Mojo-free at load time and drives any Perl template engine
  through a pluggable backend (`encode_json` / `mark_raw` / `materialize` /
  `render_named`), with an injectable JSON encoder. SSR output is unchanged for
  the Mojolicious path.

  Note for consumers that wire Perl `@INC` by hand: `BarefootJS.pm` now ships in
  `@barefootjs/perl/lib` rather than `@barefootjs/mojolicious/lib`. Point `@INC`
  at both package `lib/` directories (the Mojolicious integration's build does
  this automatically).

- 199644e: Add `@barefootjs/xslate` — a Text::Xslate (Kolon) adapter that compiles
  BarefootJS IR to `.tx` templates and ships `BarefootJS::Backend::Xslate`. Because
  the rendering backend is framework-agnostic, it runs under any PSGI/Plack app
  (no Mojolicious required). Validated end-to-end against Text::Xslate 3.5.9 and
  served live via Plack.

  The EP→Kolon mapping is mechanical (`<%= X %>` → `<: X :>`, `<%== X %>` →
  `<: X | mark_raw :>`, `bf->m` → `$bf.m()`), so the engine-agnostic
  `BarefootJS` runtime renders through Xslate unchanged.

  Also generalizes the core `render_child` (in `@barefootjs/perl`) to accept the
  single-hashref call form that Text::Xslate Kolon (and Template Toolkit) method
  calls require, in addition to the existing Mojo list form. Backward-compatible.
