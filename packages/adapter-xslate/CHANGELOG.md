# @barefootjs/xslate

## 0.47.1

### Patch Changes

- a9f3657: A component with two or more early returns closed its `if` chain once per link, which failed at render time. The chain is now closed once.
- 9c72dd6: An attribute written without a value (`<div data-active>`, `<p draggable>`) now renders `="true"` on every template adapter and in client-side rendering, as the Hono reference does. Names in the reference's boolean attribute set (`disabled`, `hidden`, …) still render as the name alone.
  
  This changes browser behaviour to match the reference: a bare `popover` or `alt` now gets the value `"true"`. Write `popover="auto"` or `alt=""` to keep the previous behaviour. Go still renders a bare `<script type>` by name.
- 5fb8567: `items.filter(p).entries().map(([k, v]) => …)` now renders `k` as the row's place among the kept elements on Go, Mojolicious and Xslate, not its index before filtering.
- d1267ed: A loop whose rows are multi-root fragments now writes the per-item `<!--bf-loop-i-->` marker in server output, as Hono and Go do. Without it, hydration took every element for a row of its own and dropped or misplaced rows.
- 003d54d: `!(...)` around a comparison now negates the whole comparison. `!(a === b)` on Mojolicious and Xslate, and `!(a > b)` on Blade and Twig, negated only the left operand and rendered the wrong output; `!(a > b)` on Pebble failed at render time.
- 9562fde: `if (c) return null` is now also honoured when the condition reads `string` or `number` props or signals (optionally nullish), with JavaScript truthiness: `''`, `0`, `NaN` and a missing value hide the element, `"0"` and `" "` do not. It was silently ignored; the other restrictions on these guards are unchanged.
  
  Xslate: the string `"0"` written in a template (`label="0"`) was read as the number 0, so it tested false.
- e2d2dac: A number in a `style` object now gets `px` in the browser and on every template adapter, as it does on Hono, so `style={{ width: 3 }}` is `width:3px` instead of the invalid `width:3`.
  
  Custom properties (`--*`) and properties that take a plain number (`lineHeight`, `zIndex`, `opacity`, their vendor-prefixed spellings, and the others React treats as unitless) get no unit, and a string is written as it is. Zero is written `0px`, as Hono writes it. An object-valued `style` in a spread also renders as CSS on Pebble instead of `[object Object]`.
- 8d64b0a: Server-rendered `toFixed()` now shows the same digits as JavaScript. Some values just below a midpoint were rounded up (`(0.015).toFixed(2)` rendered "0.02", JavaScript says "0.01"), negative midpoints rounded the wrong way (`(-2.5).toFixed(0)` rendered "-2", not "-3"), and a negative value rounding to zero lost its sign.
- 2eaa140: A unary `+` over a compound expression keeps its parentheses in server templates, so `a * +(a - b)` computes what JavaScript computes.
- Updated dependencies [9c72dd6]
- Updated dependencies [e2d2dac]
  - @barefootjs/shared@0.47.1

## 0.47.0

### Patch Changes

- d94b051: Attribute values are now escaped consistently, including JSX a component receives as a prop or as `children` and then uses in an attribute.
  
  Rebuild your templates and update the runtime in the same step: compiled templates call a new runtime helper, `attr_value`. JSX rendered as element content is unchanged. On Twig, Blade and Pebble, a template literal or `+` over received JSX now reads its HTML, where it printed `[object Object]` or stopped the render.
- ac20b6c: A value in a template-literal attribute that also holds a ternary between string literals or a `Record` lookup now prints as it does in the same literal without it, and as Hono prints it. An absent optional value prints `undefined` instead of nothing (`/x/` is now `/x/undefined`). On Mojolicious and Xslate, a prop typed `boolean` prints `true` / `false` instead of `1` / `0`, and a required prop typed as an array of strings, numbers or booleans prints its items instead of a memory address; other arrays, untyped values, and props read through a props object not named `props` print there as before when present. Give the prop a default (`{ d = '' }`) to print nothing. Recompile the templates to get the new output.
- fdf45f7: A `.map()` callback that destructures `length` off a string or array row (`words.map(({ length }) => <li key={length}>{length}</li>)`) now renders each row's own length on the server, as Hono and the client do: a string's UTF-16 code-unit count, an array's element count.
  
  Before, it rendered empty on Blade, ERB, Jinja, MiniJinja, Mojolicious, Twig and Xslate, and failed the render on Go. Renamed (`{ length: n }`) and nested (`{ name: { length } }`) bindings are covered, and an object row with a `length` field of its own still reads that field. Recompile the templates to get the new output.
  
  The compiler has to know that the value is a string or an array, from its type. An `any` or nullable row, a character of a string (`([{ length }]) => …`), and an `Object.keys()`, `Object.entries()` or `.entries()` row print what they did before.
  
  On every template adapter but Go, a callback that destructures the row of `Object.values()`, `Object.entries()` (other than `([k, v]) => …`) or `.keys()` is now refused with BF104. The template it generated did not parse, or printed the value itself on Mojolicious. Name the row instead: `Object.values(o).map(v => <li>{v.name}</li>)`.
  
  Jinja: a destructured field named like a method of a Python dict (`({ items }) => …`) reads the field. It printed the method.
  
  Go, not covered: a component as the loop row itself (`words.map(({ length }) => <Count key={length} n={length} />)`, or with `n={w.length}`) still does not render. The generated constructor builds no rows for it, so the host has to supply them. When that component also has children, `key={length}` is refused with BF101. A component inside the row's element (`<li><Count n={length} /></li>`) renders.
  
  **Breaking.** `DestructureSpelling`, which a template adapter passes to `spellDestructureLocals`, has a new required member:
  
  - Upgrade `@barefootjs/jsx` and the adapter packages together. An older adapter with this compiler throws `spelling.length is not a function` on a loop that destructures `length`.
  - An adapter maintained outside this repository adds `length(parent)`: the spelling it already uses for a `.length` member read.
- 8aa8b86: An `entries()` row bound to one name (`pair => pair[0]`) now renders the `[key, value]` pair. Template adapters rendered only the value under that name, and `items.entries().map(pair => …)` dropped `.entries()` in the Hono and client output. In client rendering, such a row inside another loop or over a static array still binds the element, as before.
- fc9318e: The template adapters now render nothing for a boolean member of an object-typed prop, as Hono and the client do: `<p>{props.cfg.on}</p>` printed `true` (`1` on Mojolicious and Xslate).
  
  This covers a member read directly, behind `??` or `||`, in a ternary, through a const, signal or memo, and off a loop row. Two reads still print the boolean: an alias of a signal or memo getter (`const read = shown`), and, on Go, a memo such as `createMemo(() => props.cfg.off ?? 'none')` read through a const (`const via = shown()`) or behind another `??`.
  
  On Mojolicious and Xslate, a number member holding an infinity now prints `Infinity` / `-Infinity`, not `Inf` / `-Inf`.
  
  The compiler has to resolve the member's type. A value of a `Record<string, boolean>` or of an `any` prints as before, and so does a member of a utility type (`Readonly<Cfg>`, `Pick<Cfg, 'on'>`), an indexed access type (`Root['cfg']`) or a generic type (`Box<boolean>`).
- @barefootjs/shared@0.47.0

## 0.46.0

### Patch Changes

- 9be551c: Report BF101 when rendering would lose an assignment that a destructured prop default makes to an earlier binding.
- @barefootjs/shared@0.46.0

## 0.45.0

### Patch Changes

- a718382: Compute server-rendered signals and memos from visible module literal data and source-earlier memo dependencies.
- e6ddab5: Report BF101 when a template adapter cannot lower a server-read derived seed, including seeds read in provider values. Preserve successful seed assignments for client-only reads. Evaluate callback methods on proven empty arrays without running their callbacks.
- 6a903d8: Template adapter code that previously compiled with a silent fallback seed now fails with BF101 at the declaration when the server reads a value the seed plan cannot compute. Compute the value in the backend and pass it as a prop, or defer the reads with `/* @client */` when no child prop reads the value.
- bf33c11: Seed server-rendered signals and memos from proven static values, including comparisons, numeric Math calls and constant array mappings.
- e94954d: Record how each adapter settles the server-read plan steps; no output change.
- dc8bb32: Update the exported conformance metadata to record BF101 refusals for server-read seeds.
- 83fd96a: Each template adapter's published conformance pins and render divergences now cover the server-value matrix: which shapes of a value the server reads (a signal seed, memo body, component const, module const or child prop) it refuses with BF101, and which it renders wrongly without a diagnostic.
- 08a79b6: Declare which server-value shape witnesses each template adapter refuses or renders differently from the reference.
- 7f0e60a: The SSR seed plan no longer has an `opaque` step kind: every step is `env-reader`, `derived`, `static`, `unread` or `refuse` (with a reason), the plan is JSON-serializable (an `env-reader` step's `reader.methods` is now an array), and `IRMetadata.serverValueShadow` is gone. Adapter output and compile diagnostics are unchanged; custom adapters that switch over `SsrSeedStep` must handle the new kinds.
- @barefootjs/shared@0.45.0

## 0.44.0

### Minor Changes

- 376856a: Remove the `raw` field from the exported `ParsedExpr` object-literal variant, and change `ParsedExprEmitter.objectLiteral(properties, raw, emit)` to `objectLiteral(object, emit)`. The `raw` copy of the source was never updated when a rewrite changed the literal's properties, so what it printed could differ from the tree. Print the current properties with `stringifyParsedExpr(object)` instead.
  
  **Breaking.** An adapter or emitter of your own that implements `objectLiteral`, or reads `raw` from an object-literal node, must take the node and read `object.properties`. The nine bundled template adapters changed with it, so their published manifests now require `@barefootjs/jsx` of the same release or later (`>=` their own version, written when the package is packed): upgrade `@barefootjs/jsx` and the adapter together, and a package manager reports an adapter installed next to an older compiler, which would call its emitter with the old arguments.

### Patch Changes

- @barefootjs/shared@0.44.0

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

- 96a0c29: Test harness only, no runtime behavior change: each adapter's `test-render` gains an island renderer for the shared island conformance suite in `@barefootjs/adapter-tests`. The renderer calls the runtime's `island(name, props)` from a host the test owns, against a project laid out the way `vite build` writes it. The Rust `bf-render` binary and the Pebble runtime jar's `Main` gain an island mode for that renderer; their existing single-render mode is unchanged.
- 1af19c3: Declare a known payload difference: when a component without `"use client"` passes several JSX children to a `"use client"` component, the template adapters leave `children` out of its `bf-p`, where Hono writes each JSX value as `null`. Recorded as the limitation `jsx-children-dropped-from-client-payload`; rendered markup is unchanged.
- 922ef25: The packages on native registries now ship their release notes, taken from the package's `CHANGELOG.md` that the release PR writes. The CPAN dists (`BarefootJS`, `Mojolicious::Plugin::BarefootJS`, `BarefootJS::Backend::Xslate`) fill each `Changes` entry from it, and every earlier release that shipped with an empty entry is backfilled. The `barefoot_js` gem includes `CHANGELOG.md` and links it as `changelog_uri`, the `barefootjs` PyPI project links it as `Changelog`, and the `barefootjs/twig` and `barefootjs/blade` Packagist mirrors carry it (`barefootjs/php` already did).
- 9437052: Test declarations only, no runtime behavior change: the shared scope-id suite in `@barefootjs/adapter-tests` holds every adapter to the Hono reference's scope ids. The Hono `test-render` gains a `calls` option that renders several sibling roots of one component in one response. Each template adapter's `renderDivergences` also names the new corpus fixtures it renders differently from the reference.
- Updated dependencies [8438ca4]
- Updated dependencies [07f6ae9]
- Updated dependencies [48e38bc]
- Updated dependencies [c01c807]
- Updated dependencies [1123ef1]
- Updated dependencies [a993335]
  - @barefootjs/shared@0.43.0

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

### Patch Changes

- Updated dependencies [0263c60]
  - @barefootjs/shared@0.42.0

## 0.41.4

### Patch Changes

- 3876b51: A memo or signal over a component-scope array const (`const local = ['y', 'z']; createMemo(() => local.length)`) now renders the value JS computes on every template adapter, instead of an empty value or `0`. A derived seed whose value the static evaluator cannot resolve is no longer treated as constant, so the template computes it; the evaluator reads `.length` of a resolved array or string; and a component-scope array const that holds a prop-derived element (`[items.length, tag]`) is inlined where a template reads it. A read of an array const that spreads an element (`[...b, 'z']`) is refused with BF101 instead of reading an unbound name.
- 2b1fe89: A binding that a top-level statement in the component body writes after its declaration (`local.push('z')`, a reassignment in a loop, a property write, a write in a callback the statement runs in place such as `xs.forEach(x => out.push(x))`) is now refused with BF101 where the compiled output read it as it was declared while JS reads the written value. Before, the server render showed the value from before the statement (`{local.length}` rendered `1` where JS renders `2`), and a memo, signal seed or constant declared after the statement was computed too early on the client as well. Two reads are refused: a read by the component's own markup (directly, through a function it calls, or through a memo, signal seed or constant declared after the statement), which `/* @client */` defers to the client, and, in a `'use client'` component, a memo, signal seed or constant declared after the statement. Give the binding its final value where it is declared instead. A memo, signal seed or constant declared before the statement (a primitive or a shallow copy taken from the binding), a constant declared after it that only captures the binding in functions it creates or stores, a read of another `props` member than the one written, a value handed to a child component as a prop, a read in an event handler or effect, and a write inside a callback that runs later compile as before. Such an in-place callback write now also keeps the written constant from being inlined by its declared value in client JS.
- f057fd4: The text of an HTML `<style>` or `<script>` element is no longer HTML-escaped. The HTML parser decodes no character reference in these elements, so `<style>{'a[href="x"] > b { color: red }'}</style>` used to reach the CSS parser as `a[href=&quot;x&quot;] &gt; b`, on the server render, in the client template and after a reactive update alike. A static or dynamic child now prints as written on every adapter. Each `<` that could begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each `&` that could begin a character reference (one followed by an ASCII letter or `#`) is rewritten to an escape CSS and JavaScript / JSON read back as the same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a `<script>`. The rewrite is applied to the element's whole text in one call, after its text and expression children are joined, so a value cannot close the element or open a tag after it, whether the sequence sits in one child, is spelled across children (`<style>{'<'}{value}</style>`), or the element ends up in SVG / MathML content, where its text is parsed as markup and character references are decoded. `<textarea>` and `<title>` decode references and keep the HTML escape. A backslash already in front of such a character is honoured: `"\<b"` stays the string `<b` (the escape replaces the backslash and the character together; after an even run of backslashes it is inserted).
  
  A `<` or `&` used as an operator directly before a letter outside a string (`i<n`, `a&&b`) is rewritten too; write it with a space (`i < n`, `a && b`). Code that must be emitted byte for byte goes through `dangerouslySetInnerHTML`. A data block that holds markup (`<script type="text/template">`) cannot be written through a child; use `dangerouslySetInnerHTML`.
  
  The IR lists that text as `IRElement.rawTextContent` (decided once in `raw-text-host.ts`), `@barefootjs/shared` exports the encoder as `escapeRawText`, and each backend runtime gains the matching `raw_text(tag, parts)` helper, so a compiled template needs the runtime released with it. go-template prints literal text this way and still refuses a dynamic child of these elements (BF101).
  
  Reading the component's `children` in a `<style>` / `<script>` (`<style>{children}</style>`) is now refused with BF101: the children arrive as rendered, HTML-escaped markup, which cannot be turned back into the text they were written as. Pass the text as a prop instead.
- 5fe4637: A memo, a signal seed, a child prop or a markup call that reads a component-scope array literal with a spread element (`const local = [...b, 'z']; createMemo(() => local.length)`, `createSignal([...b].length)`, `<Kid n={local.length} />` on Go, `{api.add()}` for `const api = { add: () => [...b, 'z'].length }`) is now refused with BF101 on every template adapter, instead of rendering empty (or `0` on Go) where JS renders the computed array. `/* @client */` on the read defers it to the browser. A const that only an uncalled stored function captures (`const api = { label: 'ok', add: () => local.length }`, read as `api.label`) is no longer treated as read on the server.
- a853e96: Template adapters: a boolean that reaches an output through a memo, a signal seed or a local constant now renders as the same boolean read directly does: nothing as a text child, `true` / `false` in an attribute. The operand typing read such a value's type off the last operand of its initializer (`createMemo(() => props.no ?? 'x')` was a `string`), so every template adapter printed `false`, and Mojolicious and Xslate `0`. It now reads what the initializer proves from its operands (`??`, `&&`, `||`, a ternary, a comparison, a getter read), in declaration order, so a memo over a memo or a local constant is typed too. A signal or memo without a declared type is typed the same way, so an operator over one whose initializer is a proven number or string (`createSignal(initial)` with `initial = 0`) is spelled natively instead of through the runtime helper.
  
  Go template: a signal or memo field takes that type instead of the last operand's, and a `props.x ?? fallback` seed over an `interface{}` prop field applies the fallback when the prop is nullish instead of comparing it with the fallback type's zero value, including a fallback that is itself a zero value (`props.x ?? false`, `?? ''`, `?? 0` over a `string | boolean | number` prop). Mojolicious and Xslate: a loop row's union-typed member (`data-v={r.v}` with `v?: string | number | boolean | null`), a boolean row member and a boolean memo in an attribute print `true` / `false` instead of `1` / `0`, and `String(v())` of a signal seeded with `props.x ?? false` prints a number it holds as that number (#3789).
- Updated dependencies [f057fd4]
- Updated dependencies [16c1114]
- Updated dependencies [c9bc3a6]
  - @barefootjs/shared@0.41.4

## 0.41.3

### Patch Changes

- 7c2ca7a: Register a known limitation: a component-body statement that mutates a binding (`local.push('z')`) and is read through a memo renders the value from before the statement in the server HTML, because the statement runs only on the client at mount. No rendering changes; the fixture and the per-adapter pins only record the gap (#3719).
- @barefootjs/shared@0.41.3

## 0.41.2

### Patch Changes

- d03b301: A module or component-local literal const read with a key it does not have renders `undefined`, as Hono does, on every template adapter (#3813). `const QS = ['a', 'b']; const REC = { k: 'v' }` read as `QS[9]`, `QS['01']`, `QS[-1]`, `REC['nope']` or a nested `NEST.a.c` omits the attribute, renders nothing in text, takes the right side of `??` and the falsy branch of a ternary. Mojolicious used to fail the render (`Global symbol "$QS" requires explicit package name`) and Go `html/template` with `can't evaluate field QS`; the other adapters read an unbound template variable, which renders empty by accident (and `QS[-0]` rendered empty instead of `QS[0]`).
  
  The decision is one shared helper, `lookupStaticConstMember` (`@barefootjs/jsx`), that reads the const's parsed literal: an element or listed key gives its value, and a key the literal provably lacks gives `undefined`, which each adapter spells. The literal-index form (`QS[-1]`) and nested reads go through it too. `lookupStaticArrayElement` is replaced by it. The computed-const object projection uses the same decision.
  
  A key the literal lacks but its prototype has (`REC['toString']`, `REC.constructor`, `QS['map']`) reads an inherited function in JS. Every template adapter now refuses it with BF101 instead of rendering it as missing; `/* @client */` defers the read to the browser. The refusal is one decision (`spellStaticConstMember`), taken where an adapter spells the read and, by one shared pass (`refuseInheritedConstServerReads`), in every value the server render computes: a server-rendered position, and each signal seed, memo body, const initializer and called function it reads (`walkServerReads`). Names resolve lexically and a function is entered only where it is called, so a loop row named like a client-only helper, or a listed key read beside a client-only method (`{H.safe}|{/* @client */ H.get()}`), is not refused.
  
  Go also spells a written `undefined` in a condition as `bf.Undefined` (it read a `.Undefined` field and failed the render), and omits an attribute whose value is `undefined` or `null` (it rendered `attr=""`).
- @barefootjs/shared@0.41.2

## 0.41.1

### Patch Changes

- 22ed84f: A module or component-local const holding a static array or object literal, passed whole as a child component prop (`<Kid xs={QS} />` beside `const QS = ['a', 'b']`), now reaches the child on every template adapter. Each one passes the literal as if the source had written it in place, where it used to hand the child an empty value. Hono and the client JS still pass the const itself, so the child keeps the const's identity. The IR records the literal on the prop (`ExpressionAttr.staticConstLiteral`), and `templatePropValue` is the one place that substitutes it.
  
  An array of object literals passed as a child prop is refused with BF101 on every template adapter, also when a const holds it (that used to render the child empty). Go used to drop such a prop silently, even when written in place. The gap is registered as `object-array-literal-child-prop`.
- 77f1dca: The Mojolicious and Xslate adapters print the result of a number-returning builtin (`Number(x)`, `Math.abs` / `min` / `max` / `floor` / `ceil` / `round`) as JS does, in text, attributes, memos and loop rows (#3872). `isNumberValuedExpr` now counts these calls as number-valued, so their output goes through the runtime's `Number::toString` helper (`bf->string`) rather than Perl's own stringification. Before this change, Perl's `%.15g` dropped digits (`Math.max(0.1 + 0.2, 0)` rendered `0.3`, JS `0.30000000000000004`), and a perl built with `-Duselongdouble` added them (`Math.abs(-7.6)` rendered `7.59999999999999964`). `t/template_primitives.t` in the `BarefootJS` CPAN dist now compares the `abs` results as doubles, so it passes on a `-Duselongdouble` perl.
- @barefootjs/shared@0.41.1

## 0.41.0

### Minor Changes

- 619062d: The Mojolicious and Xslate adapters and their shared Perl runtime (the `BarefootJS` CPAN dist) now carry JS `undefined` apart from `null` (`spec/js-undefined-value.md`, rollout step U5). Perl's `undef` is JS `null`; JS `undefined` is `$BarefootJS::UNDEF` (new `BarefootJS::Undefined`), a singleton that is false in boolean context, prints as `''`, numifies to NaN, and is `defined` in Perl's sense. A missing key, an out-of-range index, `.at()` / `.find()` with no result, the `undefined` identifier (`bf->undefined` / `$bf.undefined()` in a template), `?.` over a nullish receiver (`bf->get_opt`), an optional or untyped field read (`bf->get`) and an omitted declared prop read as `UNDEF`. `String()` / template literals / `+` print it as `"undefined"` (`null` as `"null"`), `Number()` and arithmetic read it as `NaN` (`null` as `0`; `subtract` / `multiply` / `divide` / `mod` coerce through JS ToNumber), `x === null` / `x === undefined` are strict tests (`is_null` / `is_undefined`; `x == null` is `is_nullish`), `??` coalesces both (`keep_nonnil`), `JSON.stringify` and the `bf-p` / scope-comment payloads drop an `undefined` member and write an `undefined` element as `null` (the walk runs before JSON::PP / Mojo::JSON, so the encoder never sees `UNDEF`), `includes` / `indexOf` tell the two apart, a sort puts `undefined` last, and an optional method argument (`slice` end, `join` / `split` separator, `padStart` pad, `at` index, …) takes its default only when it is omitted or `undefined`. A destructure default now applies only to an absent or `undefined` prop: an explicit `undef` keeps `null` (`BarefootJS::_derive_stash_from_defaults`, and the Mojolicious plugin's root seed). The runtime adds `BarefootJS::Undefined::is_undefined` / `is_null` / `is_nullish` and, on the `bf` object, `undefined`, `is_undefined` / `is_null` / `is_nullish`, `get_opt` and `keep_nonnil`.
  
  Migration: a host that passed `undef` to mean "unset" now gets JS `null` semantics (`'btn ' + c` renders `btn null`, and a destructure default no longer applies). To leave a prop unset, leave its key out of the props hash or stash; to pass a prop that is present and `undefined`, pass `$BarefootJS::UNDEF`. `UNDEF` is `defined` and `//` keeps it: host code that tests a value it got back from the runtime should use `BarefootJS::Undefined::is_nullish` rather than `defined` / `//`.

### Patch Changes

- a5f74ef: The primitive plan now reads each target's `carriesUndefined` flag (`collapsesNil`). On a target that carries JS `undefined` apart from `null`, an operand Phase 1 does not prove takes the runtime helper (no native claim over an `unproven` operand), a numeric `n?: number | null` operand is no longer refused with BF101, a string `c?: string | null` operand is left to `to_string` / `plus`, and `x === null` / `x === undefined` / `x == null` plan as the new `is_null` / `is_undefined` / `is_nullish` tests, which every emitter refuses loudly until its runtime gains them. Every target still declares `false`, so compiled output is unchanged. The `ssrDefaults` manifest entry of a prop without a default no longer carries `"value": null`; every runtime's seed reads the missing `value` as its nil, so rendered output is unchanged.
- 3746839: Completes the JS `undefined` rollout (spec/js-undefined-value.md, step U9). Every template runtime carries `undefined` apart from `null`, so the `carriesUndefined` flag is removed from `NativeSafeTable`, which is now the native-operator claims alone (a claim over the `unproven` proof is excluded by the type), together with `collapsesNil` and the collapsed branches of the plan. The numeric / scalar `either` BF101 (#3700) is gone with it: `arithmeticCoercionOrRefuse`, `targetArithmeticCoercion`, `refuseAmbiguousNilArithmetic`, `refuseAmbiguousNilMemoArithmetic`, `AmbiguousNilArithmeticSink`, `arithmeticOperandNilIsAmbiguous` and `ambiguousNilArithmeticOperands` are no longer exported, and `arithmeticOperandCoercion` returns `null` for an operand whose nil may be either, which the runtime's helper reads exactly. `rewriteNilReadings` / `rewriteNilReadingsDeep` no longer take a target, `NilReadingSite` no longer has `target`, and `collectNullableOptionalProps` no longer takes one. Compiled output of these is unchanged.
  
  Three fixes ride along. An attribute bound to a signal seeded from an object prop's optional or nullable field (`createSignal(initial.label)`) is omitted when the field is `undefined` or `null`, instead of rendering `title=""`, on every DSL adapter. A static seed carries JS `undefined` through the SSR manifest: `extractSsrDefaults` writes an `undefined` array element or object member as the vector sentinel `{"$undef": true}` instead of `null` (and gives each of the seed's own `$`-prefixed object keys one more `$`, so data shaped like the sentinel, such as `{ payload: { $undef: true } }`, stays data), and every runtime's seed (`_derive_stash_from_defaults` and its ports; the new `decode_undefined` / `BarefootJS.decode_undefined` / `BarefootJS::Undefined::decode_undefined` / `Undefined::decode` / `manifest::decode_undefined` helpers, Java's existing `JsonDecode.materialize`) decodes it to the runtime's undefined value, so `createSignal([undefined, 'x'])` reads `undefined` at index 0 and `createSignal({ b: undefined })` keeps `b` as a present key holding `undefined`. Go bakes such an element or map member as `bf.Undefined`. `@barefootjs/jsx` exports `encodeUndefinedMembers`, `decodeUndefinedMembers` and `UNDEFINED_SENTINEL`, and `deriveStashFromDefaults` decodes the sentinel. A destructured object prop whose type has a `T | null` / `T | undefined` field (`{ initial }: { initial: { label?: string | null } }`) is typed like its `props`-object form instead of `unknown`, so Go no longer refuses a signal seeded from that field.
- 5128394: Adds the `carriesUndefined` declaration to `NativeSafeTable`: every template adapter now declares whether its runtime carries JS `undefined` apart from `null` (all `false` for now; nothing reads it yet, so compiled output is unchanged). The conformance vectors gain the `{"$undef": true}` encoding for JS `undefined` in arguments, expectations and evaluator environments, with new `undefined` cases and optional-argument twins; each runtime's harness decodes it, and the cases a runtime does not pass yet are listed in the expected-failure ledgers (including the new `eval-expected-failures.json`) or pinned as helper divergences, naming the rollout step that fixes them (spec/js-undefined-value.md).
- @barefootjs/shared@0.41.0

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
- 280a54e: The relational operators `<` `<=` `>` `>=` and unary `+` now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 3).
  
  - A comparison is native only when Phase 1 proves both operands are numbers (a declared `number` prop counts; the host must pass JSON-typed values). Any other comparison calls the runtime's `lt` / `le` / `gt` / `ge`, JS Abstract Relational Comparison: two strings compare by UTF-16 code unit (`'10' < '9'` is true), anything else through ToNumber (`'10' < 9` is false, `' 3 ' < 4` is true, `null < 1` is true), and `NaN` makes every comparison false. ERB, Jinja and Pebble no longer raise on a string compared with a number, and MiniJinja no longer compares it as strings (#3805). An omitted optional number prop reads as `undefined` there, so it compares false.
  - MiniJinja always calls the helper: its own comparison orders `NaN` above every number.
  - A unary `+` over anything but a proven number calls the runtime's `to_number` (JS ToNumber) instead of being dropped or spelled natively.
  - The helpers and each runtime's callback evaluator share one relational implementation. The evaluators of Python, Ruby, Perl, PHP, Go and Rust compare strings by UTF-16 code unit instead of code point (`'😀' < '｡'` is true), and Java holds `-0` and `0` equal.
  - Each runtime's JS ToNumber (`to_number`, and the evaluator's) reads `0x10`, `0o17` and `0b11` as their values and the lower-case `infinity` as `NaN`; Perl reads `'-0'` as `-0`. The display helper `number` keeps its documented divergences.
- 9ceb061: `===` and `!==` now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 8, #3769).
  
  - A comparison is native only when Phase 1 proves both operands are non-nil and of the same primitive type, and the adapter's own operator is pinned for that type: Ruby, Python and MiniJinja `==`, Perl `==` for numbers and booleans and `eq` for strings, Kolon `==` for strings only. Go, Twig, Blade and Pebble keep calling `eq` / `bf_eq`. Native-safe rests on the declared types: the host must pass JSON-typed values (a `number` prop receives a number, not `'1'`).
  - Operands proven of different types fold to a constant: a `digits: string` prop compared with the literal `1` is `false`.
  - Any other comparison calls the runtime's `strict_eq`: Mojolicious no longer compares an untyped operand with numeric `==` (`'abc' === 0` was true), and ERB, Jinja, MiniJinja and Xslate no longer compare a nil or mixed-type pair with the host's `==` (`True == 1` in Python).
  - **Breaking for templates that compared objects or arrays:** `===` / `!==` with an operand that may be an object or array (an object, array or interface-typed value, an object or array literal, or an element of an array seeded with objects) is refused with BF101 on every template adapter (#3774). JS compares objects by reference, which no template runtime can tell from equal contents. Compare a primitive field (`a.id === b.id`) or defer the comparison with `/* @client */`. `x === null` and `x === undefined` are unaffected.
  - Go: an optional prop compared with `===` gets a nillable `interface{}` field in its component's `Input` and `Props` structs, so an omitted prop is not equal to `0` / `''` / `false`. Host code that reads such a field as a concrete type must type-assert.
  - ERB: the `strict_eq` helper compares an object or array that still reaches it by reference instead of raising.
- 6e34a7d: Every position that tests a value (`if`, `?:`, `!`, `&&`, `||`, a `.filter()` / `.every()` / `.some()` / `.find()` predicate) now gives the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 1).
  
  - Mojolicious and Xslate test through the runtime's JS `Boolean()` (`truthy`) unless the operand is a proven boolean: the string `"0"` is truthy and `NaN` falsy, as in JS (#3823). `a && b` and `a || b` still yield an operand, not a boolean.
  - Go templates no longer test with Go's own truthiness, which read an empty slice or map as false and `NaN` as true: `{{if}}` conditions, filter predicates and `&&` / `||` go through `bf_truthy` unless the operand is a proven boolean, and keep their short circuit.
  - Jinja, MiniJinja, Twig, Blade and Pebble test a required `boolean` prop or a `boolean`-typed signal or memo natively instead of through `truthy`; the answer is unchanged.
- 934d844: A value-position `a && b` / `a || b` renders each operand once, so a chain such as `p.v0 || p.v1 || … || p.v15` grows the template linearly instead of doubling it at every link (a 16-operand chain was 0.9 to 2 MB of template). The operand JS yields, its JS truthiness and the short circuit are kept.
  
  - Go, Jinja, MiniJinja, Blade, ERB, Mojolicious and Xslate box the left operand by its JS test with the new runtime helpers `keep_truthy` / `keep_falsy` (`bf_keep_truthy` / `bf_keep_falsy` in Go) and pick it with the language's own short-circuiting `or` / `?:` / `||`.
  - Twig spells them as `(l)|bf_js_or((__bf_lazy) => r)` / `bf_js_and`, filters from the new `Barefoot\BarefootExtension`, because Twig compiles its own `?:` / `??` to PHP that repeats the left operand. `TwigBackend` adds the extension to the Environment it builds or is given; a pre-built Environment must not have rendered before it is passed in.
  - Pebble spells them with `||` / `&&` operators from the runtime's new `JsLogicalExtension`, which `Main` registers beside `SetBlockExtension`. An application that builds its own `PebbleEngine` must register it too.
- e29679f: A module array const element read with a literal index (`QS[0]`) is now resolved to the element's typed expression (`lookupStaticArrayElement`). The template spells it exactly as if the source had written the element in place, instead of using a display string made before the expression's context was known. A `-0` element is now `-0` in arithmetic, as a written `-0` is, and no longer becomes `0`.
- 32a43dd: A component that takes its props as one object under a name other than `props` (`function C(p: { label: string })`, also `scopeID` or `bfParent`) now reads `p.label` as its prop on the template adapters. Blade, Jinja, MiniJinja, Pebble, Twig and Xslate rendered the read empty, ERB raised `undefined method '[]' for nil` and Mojolicious failed with `Global symbol "$p"`. A `.some(r => r.id === p.skip)` / `.filter` / `.sort` / `.reduce` / `.map` callback the runtime evaluator runs now binds `p.skip` instead of an undefined `p`, on these adapters and on go-template.
  
  `BindingScope.forComponent(propsObjectName)` makes the component's props parameter name the props object identifier (`BindingScope.propsObject`); `isRootPropsObject`, `evalBody`, `lowerCallbackMethod`, `lowerSortComparator` and `sortEvalPlan` take that identifier. `propsObjectIdentifier` and `PROPS_OBJECT_IDENTIFIER` are exported.
- 0c37671: String constants and string literals holding a newline or a quote now render as Hono does. Mojolicious and Xslate wrote a string value with a newline as a single-quoted literal holding a raw newline, which ends a `%` / `:` line, so a const array loop source (`['q1\nq2', 'w'].map(...)`) or a comparison against `'a\nb'` broke the template; such a value is now written double-quoted with escapes. A JSX string attribute passed to a child component (`<Child text="it's" />`) was written into the child-prop hash unescaped and broke the template on both adapters. Twig and Pebble left an attribute built only from constants (a module string const, or a ternary of string literals such as `data-a={on ? 'a"b' : 'c'}`) unescaped, because their autoescapers skip constant expressions, so a `"` ended the attribute; it is now HTML-escaped like a dynamic value.
- 54fc487: Template adapters: a `+` whose string operand is typed only by its binding is now string concatenation, as in JS. A loop row field declared `string` (`rows.map((r, i) => r.id + i)`, a nested field, a destructured `({ id }) => id + n`, an element of a nested `string[]` loop) is typed from the row's declared element type, so `r.id + r.n` renders `a1` instead of `1`, `0`, or a render-time type error. A string prop keeps its typing when a loop param or `.filter()` predicate param elsewhere in the component reuses its name: `props.label + 1` renders `L1`, while the numeric param inside the loop still adds. String typing is decided at the read through the shared `BindingScope` on every adapter. An optional field (`id?: string`) is not treated as definitely a string, and `rows.concat(other)` keeps the row type only when `other` has the same element type.
- 5bb72fa: Static content that spells a template engine's own tag syntax now renders as written. JSX text such as `&#123;&#123; 1 &#125;&#125;` decodes to `{{ 1 }}`, which Hono prints but the engines compiled as a tag: Blade printed `1`, and Twig, Jinja, MiniJinja, Pebble and Go `html/template` failed to render. Each `{` in static text or a literal attribute value that would open a tag on the engine (`{{`, `{%`, `{#`, Blade's `{!!`, or a `{` right before a dynamic expression) is now printed through an output tag for the brace itself. On Go, a literal attribute value holding such a brace is emitted whole through `bf_attr`, so html/template does not escape it by the attribute's context; a brace in a template-literal URL, handler or style attribute, or in `<style>` text, is still escaped by context (registered as the `brace-delimiter-in-contextual-escape` limitation). On Blade, a string literal is also spelled so that `{{`, `{!!`, `}}`, `!!}` or a directive-shaped `@` inside it is not compiled (`{a + '{{ 1 }}'}` printed `<?php echo e(1); ?>`). On Mojolicious and Xslate, a literal attribute value that spans lines no longer puts a line-statement sigil (`%`, `:`) at the start of a template line. `escapeBraceDelimiters` is exported from `@barefootjs/jsx` for adapters.
- @barefootjs/shared@0.40.2

## 0.40.1

### Patch Changes

- 3657277: Arithmetic over a number prop declared both optional and nullable (`n?: number | null`, `n: number | null | undefined`) is now refused with BF101 on the template adapters. JS reads an omitted prop as `undefined` (`NaN` in arithmetic) and a `null` one as `0`, but a template engine holds both as the same nil, so the server render used to show `0` where Hono shows `NaN`. Declare the prop as only optional (`n?: number`) or only nullable (`n: number | null`), or give it a default. The refusal covers attributes, text, conditions, child props, loop bodies, `.filter()` predicates and memo bodies.
  
  A destructured prop typed as a nullable number union (`{ n }: { n: number | null }`, `{ n }: { n?: number | undefined }`) now gets the same arithmetic coercion as the `props.n` form: a `null` one reads as `0` and an omitted one as `NaN`. Before, Jinja, MiniJinja, ERB and Pebble failed the render on the nil operand, and the other adapters read an omitted one as `0`.
- cb129fe: A props destructure default that is computed but reads no earlier prop (`{ b = ['y', ''].filter((x) => x !== '') }`, `{ n = 'abc'.length }`, `{ s = 'x'.toUpperCase() }`, `{ m = Math.max(1, 2) }`, `` { t = `a-${1 + 1}` } ``, `{ m = DEFAULT }` with a module string const) is now applied when the prop is omitted. Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate used to render such a prop without its default (an empty value) whenever the compile-time SSR seed could not evaluate it; their templates now apply the default themselves (`b ?? <default>`), the way they already did for a default that reads an earlier prop. The seed plan decides this once for every backend (`hasComputedDefault`); literal data defaults (`'x'`, `-1`, `['a']`, `{ a: 1 }`) keep their static seed.
  
  Go applies such a default in `NewXxxProps` when the runtime evaluator can compute it (`'abc'.length`, `'x'.toUpperCase()`, `join`, `Math.max`, a template literal); an optional scalar prop with such a default now has `interface{}` `Input` / `Props` fields, as for a non-zero literal default, so an explicit `0` / `''` stays the caller's value. A default the evaluator can't compute (a callback such as `.filter((x) => …)`, a module const read) is still not applied on Go.
  
  Twig: a template literal used as an operand (`` t ?? `a-${x}` ``) is now parenthesised, so `??` no longer splits the concatenation (it rendered `a-22` for `` t ?? `a-${1 + 1}` ``).
- eebbf45: A string-literal ternary branch with an escape sequence in an attribute (`data-a={on ? 'a\nb' : 'c'}`, `` class={`k ${on ? "it's" : 'x'}`} ``) is now re-emitted as a valid string literal. The compiler printed the branch's decoded value between bare single quotes, so a `\n` became a raw newline (an unterminated string in the Hono TSX and the client JS) and a `'` or `\\` broke or changed the literal. Mojolicious and Xslate had the same unescaped spelling, and Go Template wrote the branch into the attribute without HTML escaping, so a `"` ended the attribute. Branches without such characters print as before.
- 68efc3a: A server-rendered loop row whose binding is named `props` now reads its own members. In `rows.map((props) => <li>{props.label}</li>)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate templates read `props.label` as the component's prop `label`, which is empty when the component has no such prop. The same happened for a destructured `({ props }) => …` field and a row-local `const props`, and, on erb, Mojolicious and Xslate, for a `.filter((props) => …)` predicate. On a component that takes its props as one object named `props`, the Go template did the same. On every one of these adapters, a row's optional member read as an attribute (`data-tone={props.tone}`) on such a component was also dropped whenever the component's own prop of that name was absent. A `props.<name>` read under such a binding also no longer takes the string typing of the component prop of that name, so `props.n + 1` adds a row's number where it used to concatenate it as a string (Go and the template adapters above). A `props` that no binding shadows still reads the component's props. Every fixture whose source has no such binding renders as before.
- 4395cf4: A component-scope const read inside a loop row or callback that binds a name the const resolves through now renders the value it holds on the server. In `const a = children; const b = a` read as `{b}` in `rows.map(a => …)`, or `const c = label` read in `rows.map(label => …)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig, Xslate and Go templates rendered nothing (or failed to render on Go), because they read the const as a template variable that is never set. The const's initializer now resolves in the component scope: an intermediate const is replaced by its own initializer, and a destructured prop the row shadows is read through the component's props, with its destructure default. A const that reads a signal getter the row shadows (`const b = count()` read in `rows.map(count => …)`) still renders nothing and stays a tracked limitation.
- 3faa7f0: A boolean that reaches an output through `??`, `||`, `&&`, a ternary branch or a `boolean | string` prop now prints `true` / `false` as JS does. Mojolicious and Xslate printed a `false` prop or signal as `0` and `true` as `1` (`data-v={value ?? 'none'}` rendered `data-v="0"`); the fix covers attributes, text, string concatenation, loop rows and a child that prints the forwarded value. Go templates printed the fallback for `flag() ?? 'none'` when a `boolean | undefined` signal held `false`; it now tests the signal for nil only, as it already did for an optional prop.
- dd8c783: Mojolicious and Xslate now print a number-valued memo, signal or prop the way JS stringifies it. A memo dividing by zero rendered Perl's `Inf` / `-Inf` instead of `Infinity` / `-Infinity`, and a fraction past 15 significant digits (`2 / 3`) rendered Perl's `0.666666666666667` instead of `0.6666666666666666`. The fix covers attributes, text, ternary branches, `&&`, template literals, string concatenation, loop rows, and a `number` prop that a child prints.
- 837fd72: A `{...props}` spread onto a child component now carries a key its caller passed as `null` or `undefined` on the template adapters, as it does in JS (#3701). `<Tag label="first" {...props} />` called with `{ label: null }` used to keep `"first"` on every template adapter except Hono, because a template reads an omitted prop and a `null` one as the same nil. Each runtime now records the keys the caller passed (`render_child` for a child, `_props` for the root) and answers `bf.passed(name, fallback)` from them; the spread carries a param only when it was passed, so an omitted one still keeps the earlier prop, and a spread that forwards the props object to a child no longer hands it keys the caller left out. With no record (a root rendered without `_props`), the old "not nil" test decides. Templates compiled by this version call `bf.passed`, so they need the runtime of the same version. The Go template adapter still keeps the earlier prop (its Input struct has no record of the passed keys).
- 933e436: The template adapters now leave out an attribute whose value is a method call that returns `undefined`, as Hono does (#3707). These calls are `.at(i)` with `i` out of range (`data-last={word.at(-1)}` with `word: ''`) and `.find()` / `.findLast()` with no match. They used to render `data-last=""`. `attrValueMayBeNullish` now counts these calls, so each adapter's existing nil guard covers them. A present value still renders, including `0` and `''`. On go-template, a memo over `.at(i)` (`createMemo(() => w().at(-1))`) was seeded `nil`, so an attribute bound to it was left out even when the value was present. The seed now calls the runtime's `bf.At`. The `undefined-method-result-attr` limitation and its `dataPointDivergences` pins are removed.
- @barefootjs/shared@0.40.1

## 0.40.0

### Patch Changes

- 9cb7c89: Record a loop plan's refusals in one place across the eight DSL adapters (#3473). `DslTemplateAdapter.recordLoopPlanRefusals` reports BF104 for a destructure pattern no template binds and BF101 for a loop source that names an unresolvable computed const. Each adapter now supplies only the wording, as a `LoopRefusalSpelling`. ERB, Xslate and Mojolicious also move their loop headers into small private methods, which brings every DSL adapter's `renderLoop` to cognitive complexity 25 or below. The generated templates and diagnostics do not change.
- 807cd26: Share a loop row's window across the eight DSL adapters (#3473). `DslTemplateAdapter.renderLoopRow` now enters the row's scope around the preamble locals, the children and the whole-item-conditional key anchor, sets and restores `inLoop` around the children, and computes the row's root-prop aliases. `DslTemplateAdapter.loopPlanFor` calls `planLoop` against the current scope. Each adapter's `renderLoop` passes only its spelling. The generated templates do not change.
- 03c85ea: Use the existing parsed-expression support gate for DSL attribute and spread refusals, removing the redundant regex precheck and its unsupportedAttrExpression / unsupportedAttrExpressionError adapter-helper exports.
- dc65a91: Keep literal template text separate from interpolation expressions in compiler IR, preserving escaped delimiters and lowering expressions without reparsing string placeholders.
  
  IR consumers must handle the new `expression` template-part variant (`expr`, optional `templateExpr`, and `parsed`). The `string` variant now contains only literal text and no longer has `templateValue`.
- @barefootjs/shared@0.40.0

## 0.39.9

### Patch Changes

- de32a2d: `/` renders JS's division on every DSL template adapter. `arithmeticHelper` in `@barefootjs/jsx` now routes `/` to the runtime's `div` helper, next to `%` and `mod`, and each adapter only spells the call (`bf.div`, `$bf->div`, and `divide` on the Perl runtime). Before, ERB, Go, Mojolicious and Xslate each routed `/` to their runtime on their own, and Blade, Twig and Jinja used the engine's `/`, which raises on a zero divisor in PHP and Python. Now `1 / 0` is `Infinity`, `-1 / 0` is `-Infinity` and `0 / 0` is `NaN` there too. The PHP runtime gains `div`, which reads a nil operand as `0` like PHP's `/` and keeps PHP's own quotient for two int operands and a non-zero divisor. The PHP runtime's `mod` now reads a nil operand as `0` too, so `null % 2` renders `0` on Blade and Twig instead of `NaN`. The Python runtime gains `div`, and the MiniJinja runtime `div` (`num::js_div`). ERB, Go, Mojolicious and Xslate emit the same templates as before.
- 5116086: `planLoop` in `@barefootjs/jsx` now plans a `.filter().map()` loop's filter. It renames the predicate's shadowed captures to their aliases, and its param to the loop param. It refuses a filter whose predicate never reached the IR. The new `spellFilteredRow` puts a loop row inside the filter's guard. The eight DSL template adapters now render the filter through these two functions instead of each keeping its own copy. They emit the same templates and diagnostics as before.
- f3042a5: The DSL adapters take a loop row's item variable, index local and destructure locals from the shared loop plan (`planLoop`'s `itemVar`, `indexLocal` and `destructureLocals`, spelled with `spellDestructureLocals`). The compiled templates are unchanged.
- 72195eb: The loop source's sort is now planned and spelled in one place. `planLoop` lowers a `.map()` loop's comparator with the new `lowerSortComparator`, which also handles `.sort(cmp)` at an expression position. It types the result as `SortPlan`: the evaluator call, the structured `{keys: …}` descriptor, or BF101. The new `spellSortedSource` dispatches over that plan. Each DSL adapter's `renderLoop` now only passes its spelling: the env emit, the evaluator call, the `bf.sort` call and the BF101 record. ERB and Mojolicious spell their hoisted sort in the outer scope through `renderInScope`. Templates and diagnostics are unchanged.
- dc96e3d: A renamed body destructure binding whose default passes a callback to a call (`const { b: local = ['y', ''].filter((x) => x !== '') } = props`) now renders its value in the client template. The template reads it as the prop with its default (`_p.b ?? (…)`), the same read the parameter form `function C({ b: local = … })` gets, in text, attributes, conditions, loop sources and child props. Before, a pure client-side mount rendered an empty value, a missing attribute, the wrong branch or no loop rows. A child component whose prop is such a read (renamed or not) now renders in the client template instead of being deferred to init. A body destructure binding that is reassigned or mutated after its declaration (`let { b: local = null } = props; local = ['changed']`), renamed or not, is no longer read as the prop: the client template leaves its read empty and defers a child that receives it to init, instead of rendering the child with the prop's value. Two gaps remain and are recorded as limitations: a read only through a memo (`destructure-default-callback-memo-read`), and, on every template adapter but the Hono reference (Blade, erb, Go, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate), a callback default that reads no earlier prop, which they render without its default (`destructure-default-callback-unseeded`).
- e153d4e: `.indexOf`, `.lastIndexOf` and `.at` on a string now work in the template runtimes, counting positions in UTF-16 code units as JS does (#3613). They used to handle only arrays, so a string rendered `-1`, `-1` and an empty value: `'日本語'.indexOf('本')` rendered `-1` instead of `1`, and `'日本語'.at(-1)` rendered nothing instead of `語`. An astral character counts as two units, so `'a😀b'.indexOf('b')` is `3`. The position argument of `.startsWith` / `.endsWith` is now a UTF-16 position too: Go read it as a byte offset, and Perl, Python, Ruby, PHP and Rust read it as a code point offset. An index or position is read with `ToIntegerOrInfinity`, so `'abc'.at(NaN)` is `'a'` and `at(Infinity)` is empty instead of throwing (Python raised `ValueError`, Ruby `FloatDomainError`) or, on PHP, reading `Infinity` as `0`. When `.at` lands on half of a surrogate pair, JS returns a lone surrogate; these runtimes return U+FFFD instead, which differs from JS when the result is compared or concatenated (`${w.at(1)}${w.at(2)}` renders `��`, not the emoji). That gap is declared as the `string-at-lone-surrogate` limitation on every adapter except Pebble. Pebble's runtime already used Java's native UTF-16 strings and needed no change. A separate gap that shows up when the value is empty is now declared on every template adapter (`dataPointDivergences`, limitation `undefined-method-result-attr`): an attribute bound to a method call that returns `undefined`, such as `data-last={word.at(-1)}` with `word: ''`, renders `data-last=""` where JS omits the attribute. `@barefootjs/xslate` now exports `dataPointDivergences` like the other adapters.
- @barefootjs/shared@0.39.9

## 0.39.8

### Patch Changes

- 9307206: A `{...props}` spread onto a child component now merges like a JS object spread on every template adapter. A param the caller omits no longer erases an earlier explicit prop of the same key (`<Tag size="s" {...props} />` keeps `size="s"`), and the Go template adapter passes the spread to the child instead of dropping it, including a closed `{...rest}` spread. The shared plan (`planComponentProps`) decides which keys the spread carries (`propsSpreadParam`). A key the child neither declares nor collects in a rest bag is left off the Go child's Input. A backend reads an explicit `undefined`/`null` prop the same as an omitted one, so that prop keeps the earlier value; this is tracked as the `props-spread-explicit-null-override` limitation. When the Go constructor can't merge a call soundly, for example because the call also spreads an object whose keys are only known at render time, the build fails with BF101.
- 7d6b164: A props destructure default that reads an earlier binding of the same pattern (`{ off = false, on = off }`, `{ a = 'x', b = a, c = b }`, `{ off = false, on = !off }`, or the body form `const { off = false, on = off } = props`) now gives an omitted prop the value it has in JS. The client JS reads the earlier prop live (`_p.on ?? (_p.off ?? false)`) instead of naming an undeclared `off`, the template adapters re-bind the prop in-template from the earlier prop's variable through a new `origin: 'prop'` step of the SSR seed plan, and Go applies such a default to the props constructor's input before anything reads it (a renamed body binding that shares its prop with a raw `props.b` read computes it on its own instead, leaving the raw read and hydration with the caller's value) (a scalar prop's field becomes nillable for it, a slice already is), so a signal seed, a memo, a child prop or the props field reads the resolved value, a scalar one converted to its destination's type, and a passed value, an array included, is kept as passed; a default Go can't apply there is refused with BF101. The in-template re-binds follow the defaults' reads, not the props type's member order. The client-JS `template:` lambda now applies a destructure default where a signal seed or memo body reads the prop (`createSignal(tag)` with `{ tag = 'z' }` reads `_p.tag ?? 'z'`), as every other live read already did. Before, the server rendered the omitted prop empty (or its zero value) and the client JS threw a `ReferenceError` when it read the omitted prop.
- 38a3e83: The `generate()` the eight DSL template adapters copied, and the per-compile state it sets up, live once in `@barefootjs/jsx` as `DslTemplateAdapter`. Each adapter supplies only its diagnostic name, its reserved-name spelling, its own extra state, its script registrations and its two seeds. The compiled templates are unchanged.
- d3db34c: A `.filter(pred).map(…)` loop whose predicate has no template form (a conditional, a template literal, an object literal, a standalone arrow or regex) now fails with BF101 on every template adapter. Before, the loop filter stood a truthy constant in for the predicate and rendered every row. Add `/* @client */` to evaluate such a filter in the browser.
- c86bfca: Arithmetic over an omitted optional number prop (`props.n * 2`, `n + 1`, `-n` with `n?: number`) now renders `NaN` on the template adapters, as Hono does, instead of reading the omitted prop as `0`. The shared arithmetic lowering reads the prop's nil from its declared type: a prop that can only be absent reads it as `undefined` (`NaN`), a `number | null` prop keeps reading it as `null` (`0`), and a present value, `0` included, is unchanged. Unary minus now goes through the same coercion as binary `-`, so `-n` gives `NaN` for an omitted prop and `0` for a `null` one. On Go such a prop takes a nillable `interface{}` field so the absence reaches the template.
- 9e4ec55: A filter predicate's param now reads as the right Perl variable through the emitter's binding instead of a regex rename over the rendered predicate. A string literal that spells the param with a sigil (`t.name !== '$t'`) is no longer rewritten, and on Mojolicious a nested callback that reads the outer param (`t => t.tags.some(g => g === t.main)`) now sees the outer element: each `grep` binds its param as a named lexical. On ERB, the same nested callback inside a `filter().map()` loop gate emitted the outer param under its JS name instead of the loop's bound local, which raised a `NameError` at render time; it now emits the bound local.
- 173a327: `%` renders JS's remainder on every template adapter. The result takes the sign of the dividend (`-7 % 2` is `-1`, `7 % -2` is `1`), keeps a fraction (`7.5 % 2` is `1.5`), and is `NaN` for a zero divisor or a `NaN` dividend. Before, ERB, Jinja, Mojolicious, Xslate and MiniJinja took the divisor's sign, Blade, Twig, Xslate and Go truncated the operands to integers, and an integer zero divisor raised on Pebble and MiniJinja and gave `0` on Go. `@barefootjs/jsx` exports `arithmeticHelper`, which routes `%` to the runtime's `mod` helper; each adapter only spells the call. The Ruby runtime gains `bf.mod` and the Perl runtime `mod`, both shared with their evaluator's `%`. Go's `bf_mod` computes the JS remainder and keeps an `int` result for two `int` operands, and the Python runtime's `mod` keeps an `int` result for two `int` operands. A zero remainder of a negative dividend is JS's `-0`, so `1 / (-4 % 2)` is `-Infinity`: Ruby and Go give the float `-0.0` there, which still indexes a list as `0` and prints `0`, and the Python runtime an `int` `0` that converts to `-0.0`. The PHP runtime's `mod` gives the `int` `0` for a zero remainder of two `int` operands, since Blade's `data_get` reads the float `-0.0` as the key `"-0"`; that keeps the index and drops the sign. The Python and PHP evaluators sign an infinity by a negative-zero divisor (`1 / -0` is `-Infinity`).
- fdff76e: A `derived` SSR seed-plan step now carries `constant` (it reads only inlined module consts, or nothing), and the template adapters read it to keep the static ssr-defaults seed for a constant signal or memo instead of scanning the rendered template text for a variable. On Xslate a constant seed lowered through a `$bf.` helper (`[{ a: 'p' }].map(t => t.a).join(',')`) is no longer recomputed in-template; the rendered value is unchanged.
- 67a875e: Two decisions no longer scan text. The Xslate adapter decides whether a derived memo's seed reads its own name (#2679) from the Kolon variables the expression emitter reads, instead of matching `$<name>` in the rendered Kolon. The Go adapter matches a memo's `props.X ?? <literal>` fallback on the memo's parsed tree, instead of a regex over its body text. Compiled output is unchanged.
- 411d137: A `style={{ … }}` object is lowered once from the IR's parsed object literal (`planStyleObject` in `@barefootjs/jsx/adapters`) instead of each template adapter re-parsing the attribute text. A shorthand property (`style={{ color, padding }}`) now renders as a CSS string on every adapter instead of failing with BF101. `parseStyleObjectEntries` is removed from `@barefootjs/jsx`.
- a5c518b: Unary minus over a compound operand keeps its grouping on every template adapter. `-(n + 1)` rendered `-n + 1` on Blade, Twig, Jinja, MiniJinja and Pebble, and Go emitted `bf_neg bf_add .N 1`, which fails to parse; a negated negation `-(-n)` became `--n`, a decrement in PHP and Perl. `@barefootjs/jsx` exports `groupUnaryOperand`, which every adapter now applies to the operand of unary minus.
- @barefootjs/shared@0.39.8

## 0.39.7

### Patch Changes

- 57f2337: A component-scope const computed from props or signals (`const cls = 'btn ' + props.variant`, `const label = props.label ?? 'Default'`) now reads as its initializer wherever a template uses it: text, attributes, conditions, loop rows and memo bodies (Go). Every template adapter used to read it as a template variable nothing defines, so it rendered empty, rendered a same-named prop without the const's default, or failed the Go render. A const whose initializer has no template lowering (`Object.keys(labels)`) now refuses with BF101 instead of rendering an empty value. `ui/xyflow`'s `Flow` reads such a const (`createFlowStore(props)`) as its Provider value and now refuses on the template adapters (see #3502, #3503).
- 2ebd9cf: The element markup every template adapter writes the same way (`renderElementShell`, `renderElementAttributes`), the fragment scope wrap (`renderFragmentScope`), the `dangerouslySetInnerHTML` children (`renderDangerousInnerHtml`), the unsupported-attribute BF101 (`unsupportedAttrExpressionError`) and the context-consumer seed (`contextConsumerSeed`) live once in `@barefootjs/jsx`; each adapter supplies only its template spelling. The compiled templates are unchanged.
- 785a604: A numeric index on an array (`pair[1]`, `groups[0][1]`, or a loop row typed as an array, `entries[0]`) now reads the element through `bf_get` on Go instead of a `.Field0` struct field, which html/template failed to render; a condition such as `entries[1] === 'b'` no longer emits the unparsable `.1`. On every template adapter, an attribute filled by an index or computed-key read is omitted when the read is out of range or absent, as Hono omits an `undefined` attribute.
- 48ea4c0: A method call with arguments that no template lowers, outside a higher-order callback (`s().localeCompare('m')`), now refuses with BF101 (`/* @client */` or a precomputed prop) on every template adapter. It used to render a read of the method name, dropping the call and its arguments; on Go it emitted a method call on a plain field.
- @barefootjs/shared@0.39.7

## 0.39.6

### Patch Changes

- 4058a10: The DSL template adapters lower array and string methods (`join`, `slice`, `padStart`, …) through one shared catalogue, `ARRAY_METHOD_CATALOGUE` in `@barefootjs/jsx`, and only spell the runtime helper call. Compiled templates are unchanged.
- 7745080: The DSL adapters plan an intrinsic element's attribute through one shared decision in `@barefootjs/jsx` (`planAttrExpression`, `planSpreadAttr`). The compiled templates are unchanged.
- 722fb34: A template expression whose `.map` / `.filter` / `.reduce` (or other higher-order) callback reads its index or array parameter, such as `items.map((x, i) => i)`, now fails with BF101 on the DSL adapters. Before, the index was read from an unrelated template variable of the same name, or left undefined. Add `/* @client */` to evaluate it on the client. A `.map` / `.filter` nested inside another callback keeps its index where the runtime evaluator runs that callback (`rows.map(r => r.map((x, i) => i).join(','))`).
  
  The DSL adapters lower higher-order callbacks through one shared chain in `@barefootjs/jsx` (`lowerCallbackMethod`). Its BF101 messages now read the same on every adapter apart from the adapter's name. ERB and Mojolicious used different wording, and the Rust adapter called itself "Jinja".
- 7a2efb0: The ERB and Mojolicious adapters now forward `{...props}` onto a child component (`<Child {...props} tone="x" />`). Before, they dropped the spread, because their templates hold no `props` value. On every DSL adapter, a prop that both the spread and an explicit prop set is now passed once.
  
  The DSL adapters assemble a child component's props through one shared plan in `@barefootjs/jsx` (`planComponentProps`).
- 84fd851: `isBooleanTypedPropRef`, `parseUndefinedAlternateTernary`, the child-template naming (`childTemplateName`) and the unsupported-attribute gate (`unsupportedAttrExpression`) live once in `@barefootjs/jsx` instead of in each DSL adapter. The compiled templates are unchanged.
- 0265600: The Jinja, MiniJinja, Pebble, Twig, Blade and Xslate adapters render a loop's body once. They used to render it twice and drop the first result, which reported a diagnostic in the body twice and doubled the work at each nesting level.
- 6a5cc5b: The DSL adapters decide a loop's destructure gate, static source, computed-const refusal, sort lowering and filter-capture aliases through one shared plan in `@barefootjs/jsx` (`planLoop`). The compiled templates are unchanged.
- 305770b: A nested loop over an enclosing loop's param (`groups.map((entries) => entries.map(…))`) no longer fails with BF101 when a computed component-scope const has the same name (`const entries = Object.keys(labels)`). The loop iterates the row's value, as on ERB.
- fb45d18: A parenthesized computed-const loop source (`(entries).map(…)`) is refused with BF101 like the bare one. The computed-const gate now reads the loop source from its parsed tree, so the parentheses no longer hide the const, and Go Template and ERB stop compiling a loop over a variable the template never binds. The BF101 message names the const rather than the source text.
- 30e209f: Arithmetic over a `null` operand renders like JavaScript on every DSL adapter: `null + 1` is `1`. The Jinja, MiniJinja and ERB templates raised on a nil operand under `+`, and on any prop declared `number | null` or optional, instead of reading it as `0`. The DSL adapters now take that decision from one place in `@barefootjs/jsx` (`arithmeticOperandCoercion`).
- c3bb5b9: A stringified `&&` / `||` whose operands are each a name declared `boolean` (a prop, signal or memo) or a boolean-shaped expression (`String(props.on && !props.off)`, `` `${props.off || props.on === true}` ``) now prints `true` / `false` on Mojolicious and Xslate instead of the native `1` Perl's last evaluated operand carries. `isBooleanResultParsed` takes an optional declared-`boolean` lookup, and the new `collectBooleanValueNames` builds it from a component's metadata; an operand that is not boolean (`props.name || 'x'`) keeps its value.
- dd5603e: A boolean stringified in a template (`String(flag)`, a template literal, a boolean loop key) now renders `true` / `false` instead of Perl's `1` / `0`. The runtime's `string` helper prints a JSON boolean as JS does, and template-literal substitutions go through it.
- 555f308: Mojolicious and Xslate templates compute `+ - * /` through new runtime helpers (`bf->add` / `subtract` / `multiply` / `divide`) instead of Perl's native operators, so the result is the IEEE double JS computes: an integer sum past 2**53 rounds as a double, a perl built with `-Duselongdouble` or `-Dusequadmath` no longer keeps extra precision (`0.1 + 0.2` is `0.30000000000000004` there too), and dividing by zero yields `Infinity` / `NaN` instead of dying. `bf->to_fixed` scales at double precision, so `(1.005).toFixed(2)` is `1.00` on such perls as well.
- c0bd32e: The DSL template adapters share one copy of their boolean-result, literal-value, prop-class and component-tree helpers, now exported from `@barefootjs/jsx`. Compiled templates and diagnostics are unchanged.
- @barefootjs/shared@0.39.6

## 0.39.5

### Patch Changes

- d5fc999: Mojolicious and Xslate now print an arithmetic result the way JavaScript does (#3380). The Perl runtime's `string` formats a number with JS `Number::toString`, where it used to use Perl's `%.15g`. `%.15g` padded a small exponent (`1.23456789e-06`) and dropped digits past 15 (`0.1 + 0.2` printed `0.3`). Both adapters route a top-level arithmetic output, in text or in an attribute, through that helper. This closes the `number-exponent-boundary-spelling` limitation on every adapter.
- 0017d98: Arithmetic over a signal whose SSR value is `undefined` now renders `NaN` on every template adapter, as JavaScript does (#3390). This covers `createSignal(undefined)`, a zero-arg `createSignal()`, and a memo over either. The template engines hold `undefined` and `null` as the same nil, so the operand used to throw (ERB, Jinja, Pebble, MiniJinja) or read as `0`. The compiler now recognises such an operand (`arithmeticOperandIsUndefined`) and routes it through the runtime's JS `Number()`, which maps nil to `NaN`. Pebble spells the NaN out, and Go seeds such a memo with `bf.Number(nil)`.
- @barefootjs/shared@0.39.5

## 0.39.4

### Patch Changes

- ae55e03: An inner `.map()` index, item param or preamble local named like an outer row's binding now shadows it only inside the inner row (#3392). go-template no longer resolves the name to the outer destructure accessor. Xslate binds the inner local under a renamed Kolon local, because Kolon refuses a `my` or `for` target that redeclares an enclosing one.
- 9a00178: An optional-chained `.length` (`{props.items?.length}`) over an absent or `null` receiver now renders empty, as JavaScript reads `undefined`. It used to render `0`, the length of an empty array. An empty array or string still renders `0`, and a `?? 0` fallback still takes over for an absent receiver. On go-template, an absent optional string prop still reads as `""` (and so `0`), because its struct field is a plain `string`.
- ead21b6: An attribute serialized through `bool_str` as a whole (an ARIA boolean name or a boolean-typed prop) whose ternary mixes a boolean branch with another kind (`aria-hidden={yes() ? false : no()}`) renders the taken branch's truth again (`"false"`), instead of `"true"` from the stringified `'false'` branch. The boolean-result classifier the two Perl adapters kept as identical copies now lives in `@barefootjs/jsx` (`isBooleanResultParsed`, `stringifyBooleanTernaryBranches`).
- c944dc2: A non-boolean attribute bound to a ternary whose taken branch is boolean and whose other branch is not (`data-choice={yes() ? false : s()}`, `data-c={yes() ? n() > 0 : 'x'}`, `data-d={yes() ? false : undefined}`) now renders JS `String(boolean)` (`"false"` / `"true"`) instead of Perl's `0` / `1` / `''`.
- f6b0b40: A `.map()` callback whose item or index param has the same name as a component memo (`props.rows.map(label => …)` beside `const label = createMemo(…)`) now renders on Text::Xslate instead of failing to parse (`Expected '{', but got '$label'`). Such a memo is declared and read under its own Kolon local (`$__bf_memo_label`), so the row param shadows it only inside the row, as in JavaScript.
- @barefootjs/shared@0.39.4

## 0.39.3

### Patch Changes

- d3719c1: Static text whose first non-blank character is the engine's line-statement sigil now renders verbatim on the Mojolicious (`%`) and Xslate (`:`) adapters. Text right after a conditional (`{c ? 'on' : 'off'} :y`) lands on its own template line after the closing `% }` / `: }`, and the engine read that line as code: a parse error, or the text silently vanished when the line happened to parse. A line-leading sigil in static text is now emitted through an output expression for the character itself (`<%= '%' %>`, `<: ':' :>`) by the new shared helper `escapeLineStatementSigil` in `@barefootjs/jsx`.
- 0645ba9: A `const` initialized with a boolean literal (`const on = true`), at module or component-function scope, now selects the right branch when read as a conditional's test on every template adapter, as Hono renders it. Each adapter used to carry its own copy of the literal-const lookup, matching numbers and strings by regex but not booleans, so the const read as an unset template variable: the falsy branch rendered, or the template failed at render time. Go also missed a function-scope string const. The lookup is now one shared helper, `lookupLiteralConst` in `@barefootjs/jsx`, reading the analyzer's structured literal (boolean, number, string or `null`); each adapter only renders the result in its own syntax. A module `null` const no longer fails Mojolicious's `strict` compile, and on Go a bare `null` const in text renders empty instead of failing with `nil is not a command`.
- 6ec46ca: An explicit `props.value` read inside a `.map()` row whose callback binds the same name (`props.values.map(value => … props.value …)`) now reads the root prop on the Blade, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate adapters, as Hono does. These adapters flatten `props.X` to the bare template variable `X`, which the loop variable shadowed for the whole row. A loop that shadows a prop now assigns it to a root alias just before the loop (block-scoped on Mojolicious/Xslate), and `props.X` inside the row reads the alias. Blade also restores the prop after `@endforeach`, because PHP's `foreach` leaves the last row in the variable. The alias name never reuses a name the component already has (a prop, local, signal, memo or loop binding). The shared helpers `rootPropAliasNames` / `rootPropAliasesForLoop` / `rootPropReadName` in `@barefootjs/jsx` decide which names need an alias and what it is called.
- eda0c33: An attribute whose value is `undefined` / `null` through a memo (`title={label()}`), an optional member read (`data-name={user()?.name}`) or a ternary branch (`data-choice={on() ? s() : 'x'}`) is now omitted on the template adapters, as on Hono, instead of rendering `attr=""`. Present values, including `''` and `0`, still render. The shared `attrValueMayBeNullish` (`@barefootjs/jsx`) decides which values are guarded. On Go, a memo over an `undefined`-initialized signal is now seeded `nil` in the Props constructor instead of `0`.
- 1f41bc2: An attribute bound directly to a signal whose value is `undefined` or `null` at SSR (`title={s()}`) is now omitted on every template adapter, as Hono omits it. Before, the template adapters rendered it empty (`title=""`). A signal counts as nullable when its type admits `undefined`/`null` (including a zero-arg `createSignal<T>()`) or when it is untyped and its initial value is a literal `undefined`/`null`. The new shared helpers `collectNullableSignalGetters` and `nullableSignalAttrGetter` in `@barefootjs/jsx` make that decision for every adapter.
- 1ef6ae2: A conditional that directly abuts text (`x:{c ? 'on' : 'off'}`, `{c ? 'on' : 'off'}:y`) no longer renders whitespace between the text and the chosen branch on the template adapters. Before, the conditional's control tags were emitted on their own lines, and those newlines surfaced as a space (`x: off`, `off :y`), which differed from Hono's `x:off` / `off:y`. Jinja, MiniJinja, Twig, Pebble, ERB and Blade now emit the control tags inline. Mojolicious keeps line statements but escapes the newline before each one. Xslate uses the inline `<: … :>` tag form.
- @barefootjs/shared@0.39.3

## 0.39.2

### Patch Changes

- f8bf1c4: Preserve string addition in nested loop rows using scoped item-type information. Restore enclosing loop values after shadowing callbacks in Blade.
- 2f65656: Render literal computed members through index/key lookup, preserving optional numeric indices and punctuation-containing object keys in values, conditions, and filter predicates. Keep absent optional nested Go objects distinct from present zero-valued objects, and prevent Mojolicious strict literal comparisons from matching an absent lookup to false or zero. Graduate the corresponding silent limitations while retaining their conformance fixtures as regression coverage.
- a0ca4f5: Keep literal-seeded signals independent from same-named bare props by separating their lexical bindings before building IR. Preserve object keys, shadowed callback bindings, caller-facing prop names, and build-supplied type information including custom module/type resolutions. Compute Go numeric memos over distinct signal and required prop values instead of silently seeding zero or truncating fractional results, and render direct/interpolated numeric memo text using JS's decimal/exponent notation. Seed getter aliases after memo recomputation so template backends preserve their live values. Graduate the signal/prop name-collision limitation and retain its fixture as a regression test.
- @barefootjs/shared@0.39.2

## 0.39.1

### Patch Changes

- fa57bd2: Fix the value-elided form of an async reactive factory declaration (`const [, save] = createMutation(...)`, `const [, fetchItems] = createQuery(...)`, #3245) leaking its synthesized internal getter name (`__bfGet_<action>`, analyzer.ts's `collectFactorySignal`) into server-facing output. Since nothing in the source ever references that name (it exists only so getter-keyed consumers like substitution env and SSR seeding stay total), it should never appear anywhere a backend author or the hydration wire format would see it — but it was still baked into the Hono/Test SSR module's getter stub, every template-stash adapter's SSR-defaults manifest and seed plan, and the Go adapter's generated props struct/constructor.
  
  Each of those four sites now skips a signal whose value binding is both a `factory` and `getterElided`, matching the `bf debug graph` precedent already established for this shape (#3227's `debug.ts` filter). The action's own SSR stub (`Object.assign(() => {}, { isPending: () => false, error: () => undefined })`) is unaffected and still emitted whenever the source references it.
- 298e42d: Fix a closed-type `{...rest}`-forwarded attribute that starts absent (the caller never passed that key) rendering as `attr=""` instead of being omitted, on every template-string adapter (ERB, Jinja, minijinja, Mojolicious, Twig, Blade, Xslate, Pebble, Go template). Each adapter's "bare optional prop" nullish-omission guard only recognized a `props.<key>`-shaped expression, not the `rest.<key>`-shaped expression `{...rest}`'s per-key expansion produces (#3057), so the guard never fired for a rest-forwarded key and it always rendered unconditionally.
  
  The Go template adapter's own reactive-omission guard used the same fix, plus a Go-specific `bf_get`-vs-nil check for the rest bag (a `map[string]any` field, not a Props-struct field like other optional props). A separate, unrelated gap remains on Go: a signal declared `T | undefined` and seeded with a literal `undefined` still bakes to the empty string instead of `nil` when forwarded this way — tracked as the `go-undefined-signal-seed-not-nil` known limitation, with the affected fixture pinned there rather than fixed here.
- @barefootjs/shared@0.39.1

## 0.39.0

### Patch Changes

- 3c5c771: Export `createMutation` (with `MutationAction` and `CreateMutationOptions`) from `@barefootjs/client`, and compile it. This is the first release that exports it. `const [saved, save] = createMutation(fn, { invalidates })` is recognised as a reactive factory, the same way as `createQuery`:
  
  - `saved()` is seeded `undefined` on the server on every adapter. A mutation has no `initial`, and passing one is refused with the new BF118, which names `createQuery` as the factory that takes it.
  - The request function is emitted into client JS only, as the call's own argument, with prop reads kept live. It is never evaluated on the server and never wrapped in anything that tracks. `invalidates` passes through unchanged.
  - `save.isPending()` and `save.error()` are seeded through the same gate as a query action's. The gate now also admits `isPending()` in an HTML boolean attribute on an intrinsic element, so `disabled={save.isPending()}` renders the enabled button on every adapter. This applies to a `createQuery` action too.
  - A destructure with more than two elements, or a third argument, is refused with BF115 / BF116, as for `createQuery`.
  
  `createMutation`, `MutationAction` and `CreateMutationOptions` live in the `@barefootjs/client/async` subpath next to `createQuery`, re-exported by the main entry and `/runtime`. The Hono SSR shim exports a `createMutation` stub.
  
  ERB, Mojolicious, Jinja, Twig, Xslate, Blade, Rust (minijinja) and Pebble now lower a dynamic HTML boolean attribute from the IR's pre-parsed expression tree instead of re-parsing its raw source text, so a seeded accessor reaches their output there too. Before, they emitted a read of the undeclared action (`save.isPending`), which rendered the same HTML only because the engine treated the missing variable as falsy.
- e44b74e: `createProgramForFile` takes an optional third argument, `{ currentDirectory }`, which sets the directory a relative `filePath` resolves against and the Program's `getCurrentDirectory()`. When it is omitted, behaviour is unchanged. The `test-render` harnesses use it through `@barefootjs/adapter-tests`' `compileFixtureJSX`. Before this change, whether a fixture's `@barefootjs/*` imports resolved to real types or to `any` depended on the directory the tests were started from. The fixture filenames, and so the file-scope ids derived from them, are unchanged.
- 135a074: The `test-render` harnesses now import `compileFixtureJSX` from the narrow `@barefootjs/adapter-tests/harness-program` subpath instead of the package barrel. This removes a module cycle between each adapter's `test-render` and `@barefootjs/adapter-tests`, and stops every `test-render` from loading the full fixture corpus.
- b17c4bf: `createQuery`'s action accessors, `action.isPending()` and `action.error()`, are now seeded as ordinary, IR-visible values (`false` / `undefined`, spec/async.md §7.3) at the template positions where the seed renders exactly like the Hono reference. Before, a read of either accessor in a template position was refused with BF117. Two positions are seeded:
  
  - a conditional test, for either accessor: `{fetchPosts.error() ? <Spinner/> : null}`;
  - an ARIA boolean-state attribute on an intrinsic element, for `isPending()` only: `aria-busy={fetchPosts.isPending()}`.
  
  A component's pending and error branches render normally on every adapter, including Hono, and `renderToTest` shows both branches structurally. Recognition is structural: it is fed by `createQuery`'s own binding metadata, not by a name heuristic. One gate decides both the seed and BF117's refusal, and the upcoming `createMutation` reuses it unchanged.
  
  Every other read still refuses with BF117, because the seed would diverge from Hono there. `/* @client */` still works as an escape. The reads that still refuse:
  
  - a text child (`{fetchPosts.error()}`);
  - `error()` in any attribute;
  - `isPending()` in a non-ARIA-boolean attribute;
  - a structured template attribute's ternary;
  - calling the action itself (`fetchPosts()`);
  - a compound or transitive read through a memo, constant, function or aliased action binding.
  
  Eight non-Hono DSL adapters now lower conditions and attributes from the IR's pre-parsed expression tree instead of re-parsing raw source text: ERB, Mojolicious, Jinja, Blade, Pebble, Twig, Xslate and Rust/minijinja. This is what lets a seeded accessor reach their output.
- a720468: The `vite` peer range of `@barefootjs/vite` and of every adapter's `/vite` builder is now `^6.0.0 || ^7.0.0 || ^8.0.0`. Installing on Vite 7 or 8 no longer reports an unmet peer. The plugin imports only Vite's types. CI now runs every adapter builder's `vite build` tests and the `integrations/csr` E2E suite against each of these majors.
- Updated dependencies [e8ff400]
  - @barefootjs/shared@0.39.0

## 0.38.0

### Patch Changes

- Drop the `combobox` and `select` render-divergence declarations. Both fixtures now render byte-identical to the Hono reference on every template adapter: `data-placeholder` / `data-selected` render at SSR from the new `showPlaceholder` / `defaultSelected` props, the `ComboboxValue` / `SelectValue` text slot keeps its SSR markers, and the SSR portal content renders in the same place as the reference.
- 9b4802b: A client-interactive component whose entire JSX return is a single child-component call (no wrapping element) now renders the parent's `<!--bf-scope:...-->` / `<!--bf-/scope:...-->` comment marker pair on every adapter, so the parent hydrates and its forwarded handlers and reactive props reach the child. The decision (`IRComponent.needsScopeComment`) is now computed once in `@barefootjs/jsx`, right after client-JS analysis runs, instead of being re-derived per adapter: Hono reads it instead of its own local check, the eight DSL adapters gained the wrap they never had, and go-template's existing partial support now also emits the closing marker (previously missing, which could leak sibling content into the scope's query range).
- bfcbbcb: An `ssrPortalOwnerScope`-flagged element (the `ref`-callback SSR-portal pattern the dialog-style primitives use — `DialogOverlay`/`DialogContent`, `DropdownMenuContent`, `PopoverContent`, and the `<Portal>` component) now stamps `bf-po` on its own tag and renders at a `<: $bf.portals() :>` outlet instead of inline at its source position — matching the Hono reference adapter's `<BfPortals />` contract, so hydration no longer moves the DOM after the fact.
  
  Reuses the `register_portal_element` / `portals` methods #3119's Mojolicious PR already landed on the shared `@barefootjs/perl` core (`BarefootJS.pm`) — no core changes needed here, only this adapter's own Kolon-syntax capture. `wrapSsrPortalElement` (`xslate-adapter.ts`) captures the flagged element's already-rendered markup via a zero-arg Kolon `macro` block (the same mechanism `renderComponent` already uses to forward JSX children), then hands the macro's rendered HTML to `register_portal_element` through a `:`-line statement bound to a throwaway `my` local — the same no-output trick `register_script`/`register_preload` already use, needed because Kolon's line-statement marker auto-prints a bare expression's value.
  
  The Perl/PSGI example integration's own `render_component` helper (which registers child renderers by hand rather than through `register_components_from_manifest`, and renders the `PortalExample` fixture) now propagates `_portal_elements` the same way, and its `layout` gains a `$a{portals}` outlet next to the existing `$a{scripts}`.
  
  Verified against real Perl (Text::Xslate v3.5.9) for the `dialog` (two "use client" boundaries deep — `DialogContent` inside `Dialog`), `dropdown-menu`, `popover`, and `portal` fixtures, matching Hono's `bf-po` values and full `normalizeHTML`-canonicalized output exactly.
  
  Graduates the `dialog`/`dropdown-menu`/`popover`/`portal` fixtures off the Xslate adapter's `ref-callback-portal-content-inline-at-ssr` render-divergence pins (the shared known-limitation entry stays open for the other adapters that still exhibit it).
- 988106f: `@barefootjs/client`'s `formatDate` is now documentation-tier `@internal` and no longer appears in `docs/core/advanced/api-reference.md` or the API comparison table — it is compiler ABI (the lowering target of the `.toLocaleDateString(locale, { timeZone, ... })` sugar), not an authored API. This is a breaking behaviour change for anyone who imported it directly: **an authored `formatDate(...)` call in a template position now fails to compile with BF056**, on every adapter including Hono. Fix it by switching to `date.toLocaleDateString(locale, { timeZone, ... })` with literal options (compiles to the same `format_date` helper), or by deferring the whole read to the client with `/* @client */`.
  
  `@barefootjs/jsx` no longer registers a lowering plugin for authored `formatDate(...)` calls (`formatDatePlugin` removed) and instead refuses them with the new BF056 diagnostic, fired once in the shared IR-build phase ahead of every adapter's `generate()`. The `.toLocaleDateString()` sugar's own lowering is unaffected.
  
  Each of the nine template-language adapters (plus Hono) pins the new `format-date` conformance fixture's BF056 refusal in its own `conformance-pins.ts`.
- 4c6f395: A component whose multi-return `if`/`else` chain has a branch wrapped in a bare JSX fragment (`return <>…</>`, no wrapping element) now refuses to compile with `BF029` whenever that branch hydrates, which is when the component is `'use client'` or the fragment branch renders a child component the parent must initialize. This replaces silently shipping a branch whose events never bind after hydrating existing server HTML. `ComponentDef`'s comment-scope flags are decided once per component, not per branch, so the client can't tell which branch needs the comment-scope boundary; SSR and a fresh client mount were already correct, only claiming existing SSR markup during hydration missed it. Wrap the branch in a real element instead of a bare fragment, or add `/* @client */` immediately before the fragment to compile it anyway and accept the known hydration gap.
- 737ce71: Known limitations now live in an in-repo registry (`packages/adapter-tests/limitations/<id>.ts`) instead of the `known-limitation` GitHub label. `ConformancePin.issue` is replaced by the required `limitation` id, `unescapable` becomes a bare `true`, and `RenderDivergences` values cite a limitation id instead of a prose reason. Every adapter's `conformancePins` cites the registry accordingly.
- ffb1026: A component-body local bound to an opaque call (`const label = makeLabel(); {label()}`, or a library-returned accessor like `const posts = createQuery(...)`) invoked in text position now refuses to compile with `BF101` on every non-JS-runtime adapter, instead of silently lowering to a bare template-variable lookup with no backing value (an empty or failing render, with no diagnostic). Hono's real JS runtime keeps evaluating this shape correctly and is unaffected. Add `/* @client */` before the call to defer it to the client, or pre-compute the value in the backend.
- bb75008: Generate the random part of a Perl-side scope id (`<Template>_<suffix>`) as six digits. The old form stringified `rand()` and stripped its leading `0.`, which failed whenever Perl printed a small value in exponent form (`3.2247e-05`), so an id could come out as `TableRow_3.2247` with a `.` in it. The runtime, the Mojolicious plugin and both Perl test harnesses now share `BarefootJS::scope_id_suffix()`.
- f68d4a4: Fix the `ref-callback-portal-content-inline-at-ssr` known limitation on the Hono adapter: a `ref` callback whose body calls `createPortal(el, document.body, { ownerScope })` (the pattern `dialog`/`dropdown-menu`/`popover`/`portal` use) is now recognized structurally by the compiler and the flagged element renders at its portal outlet (`<BfPortals />`) during SSR, matching where hydration's `createPortal` places it — so hydration is a structural no-op instead of a relocation. The client `isSSRPortal` guard also recognizes `bf-po` set directly on the element, not only a `bf-pi` wrapper ancestor. Every other template adapter still renders the flagged element inline (no SSR portal outlet yet) and is pinned with a `render-divergences.ts` entry citing the registry limitation.
- 121016e: The `test-render` harnesses now seed the root component's `bf-p` hydration payload with the caller's props, the way a production route handler does (`$bf->_props($props)` in the Blade/PHP integrations, `render_root` in the Axum integration, `Render.renderRoot` in the Spring integration). Before, their SSR carried no `bf-p`, so a component whose client JS reads a prop could not hydrate from it. The payload is the caller's raw props, minus harness-only `__`-prefixed keys. For Pebble, the test CLI (`Main`) now hands those props to `Bf`'s existing `rootProps` constructor; for minijinja, the `bf-render` binary gains a `props` payload field that sets the root's `BfInstance::props`. Rendered HTML apart from `bf-p` is unchanged.
- @barefootjs/shared@0.38.0

## 0.37.1

### Patch Changes

- ec766fa: Re-point stale closed-issue citations in `conformancePins` (#3030): the module-scope-helper-call refusal family's `unescapable`/`issue` fields formerly cited closed #2994/#3012 (and Go's closed #2266) now cite #3032, the issue tracking the still-missing corpus escape twin; Pebble's `module-const-loop-source-computed` pin now cites the open #2321 instead of closed #2946, matching every sibling adapter's pin for the identical fixture. Doc-only — no behavior change.
- @barefootjs/shared@0.37.1

## 0.37.0

### Patch Changes

- @barefootjs/shared@0.37.0

## 0.36.0

### Patch Changes

- 231688e: Tag every public export of the documented surfaces with `@since` / `@stability` / `@example` JSDoc tags (or `@internal`), the source of the new generated API reference (`docs/core/advanced/api-reference.md`, `scripts/generate-api-reference.ts`) — one linkable section per API with its example.
  
  The `beta` tier is scoped to what a component author actually writes, measured against authored call sites in `ui/` / `site/` / `integrations/`: `@barefootjs/client`'s `provideContext`, `forwardProps` and `unwrap` are compiler ABI (emitted from `@barefootjs/client/runtime`, zero authored imports) and are now `@internal`; `createRoot`, `createSelector` and `splitProps` are `alpha`; the three portal helpers `isSSRPortal`, `findSiblingSlot` and `cleanupPortalPlaceholder` are `beta`, since `createPortal` is unusable in an SSR app without the first and the other two have authored call sites in six `ui/` components and a docs page respectively. No export was added or removed.
  
  The reference also covers the two APIs an app calls itself on the browser-only `@barefootjs/client/runtime` entry — `render` (CSR) and `setupStreaming` — which are now tagged `beta`. They stay on that entry rather than moving to `@barefootjs/client`, whose root must remain safe to import from a server bundle.
  
  `@barefootjs/jsx` additionally exports the compiler's two directive spellings as constants (`USE_CLIENT_DIRECTIVE`, `CLIENT_EXPRESSION_DIRECTIVE`) from a new `directives.ts` that every detection site now reads instead of repeating the literal. Comments and docs only — no behavior change.
- f55e64d: Refuse a bare-name call to a module-scope helper (a `const` arrow or `function` declaration, or any other unregistered JS-only callee) in template position with a loud `BF101` diagnostic, instead of silently emitting broken template output. Previously this shape compiled clean and either rendered the slot empty and dropped every argument (ERB, Jinja, minijinja, Twig, Blade, Text::Xslate) or crashed template execution at render time (Go `html/template`, Mojolicious under Perl `strict`) — a real JS runtime (Hono SSR, CSR) is required to execute an arbitrary JS function reference, and none of these eight non-JS "Marked Template" adapters have one.
- c65bc41: Resolve `isValidElement(x)` as an identity-scoped `templatePrimitive` (`$bf.is_element`, backed by the shared BarefootJS Perl runtime's existing `is_element` method) instead of exempting it structurally via a `_boolContext` flag on any call inside a boolean-test position. Previously, ANY bare-name call to an unresolvable module-scope helper — not just `isValidElement` — silently kept the pre-#2994 broken fallback (an unrecognised name resolving to `undef`) when called from inside a condition or ternary test, instead of refusing loudly with `BF101` like the same call in a text position already does. Every other bare-name call now refuses with `BF101` regardless of position.
- Updated dependencies [231688e]
  - @barefootjs/shared@0.36.0

## 0.35.8

### Patch Changes

- bc23ee3: Repoints the `module-const-loop-source-computed` conformance pin's `issue` URL from #2946 (fixed, closed) to #2321 (the still-open "computed const as loop source can't be evaluated at SSR" design gap this fixture actually tracks). No behavior change — the BF101 refusal for a module-scope const computed via a function call is unchanged; only the tracking-issue attribution is corrected, per the `compat-issue-freshness` automation flagging the dangling link to a closed issue (#2967).
- @barefootjs/shared@0.35.8

## 0.35.7

### Patch Changes

- @barefootjs/shared@0.35.7

## 0.35.6

### Patch Changes

- e8cf360: Fixes #2943: a BODY-destructured prop's default (`function Foo(props: Props) { const { label = 'none' } = props; ... }`, renamed or not) now renders correctly on SSR across every backend, matching the parameter-destructured form (`function Foo({ label = 'none' })`). Previously `extractPropsFromTypeMembers` built `propsParams` purely from the TYPE annotation, with no notion of a body destructure's own default — every template-based adapter's presence-guard classification (`collectNullableOptionalProps` and its per-language equivalents) treated the prop as defaultless and OMITTED the attribute entirely when the caller didn't pass it, instead of falling back to the default the way Hono's real JS destructuring naturally does. A RENAMED default (`const { label: text = 'none' } = props`) was worse: it had no `propsParams` entry at all, so Jinja/Xslate/ERB/Blade/Twig/Rust read an undefined template variable unconditionally, Mojolicious fataled under Perl strict mode, and Go's Input struct had no field mapping for it — a `go run` compile error, not a soft divergence.
  
  Fixed at the source: the analyzer now overlays a body-destructure default directly onto `ir.metadata.propsParams` (an unrenamed default overlays the existing type-member entry; a renamed one ADDS a second entry carrying `sourceName`, so the original un-renamed prop stays correctly classified too) — the same shared `ParamInfo` every consumer (each adapter's SSR classification, `extractSsrDefaults`'s stash seed, the CSR-fresh-mount `template:` lambda) already reads for a parameter-destructured default. A previous, narrower workaround in `jsx-to-ir.ts` (`_destructuredPropInfoByName`'s overlay, added for #2934) is removed as redundant now that the default lives on `propsParams` itself.
  
  Two adapter-specific fixes were needed for the renamed+default shape: Hono's hydration-payload serialization now reads `props[sourceName ?? name]` instead of `props[name]` (a renamed synthesized entry has no real property under its local name), and Go's generated Input struct de-duplicates fields that share a caller-facing name, with an `interface{}`-safe fallback extraction for the case where the SAME underlying prop is also read bare elsewhere in the same component (which independently flips that field to a nillable `interface{}` type).
  
  Graduates the `body-destructured-props-live` fixture on all 8 non-Hono adapters (their `renderDivergences` pins are removed) and adds `body-destructured-prop-default-renamed`, a new fixture covering the renamed+default shape across all 9 adapters.
- 0e30eb3: Fixes #2946: a `'use client'` component that declares a static array at MODULE scope and `.map()`s it directly — no `createSignal` wrapper in between — now renders its rows correctly on every adapter. Previously ERB, Jinja, Twig, Blade, Xslate, Rust (minijinja), and Mojolicious silently rendered the loop body empty, and Go template raised an execution-time `can't evaluate field ... in type ...Props` error; only Hono (the reference adapter) rendered correctly.
  
  Root cause: `resolveStaticLoopSource` (`packages/jsx/src/static-literal.ts`) — the one shared resolver every adapter's `renderLoop` consults to inline a `.map()` loop's array source as a native literal — deliberately excluded module-scope consts, on the theory that a separate seeding path (`ssr-defaults.ts` / Go's `convertInitialValue`) already handled them. That path only ever sees a module const through a `createSignal(...)` argument, never a bare `.map()` with no signal in between, so a directly-mapped module array was left completely unresolved.
  
  Fixed at the source: `resolveStaticLoopSource` now resolves a bare identifier bound to a local const's static initializer regardless of whether it's declared at module or function scope — the only remaining exclusions are a name shadowed by the enclosing loop scope, a non-literal (runtime-computed) initializer, and a const flagged `mutatedAfterDeclaration` (#2910 — its initializer would otherwise bake a stale snapshot). Each adapter's own "unresolvable local const" BF101 diagnostic is widened the same way, so a module-scope const computed via a function call (e.g. `const items = buildItems()`) now refuses loudly and uniformly instead of only being caught when declared inside the component.
  
  Adds `module-const-loop-source` (plain-element loop body) and `module-const-loop-source-child-component` (child-component loop body, exercising Go's per-item bake path) as new passing fixtures across all 9 adapters, plus `module-const-loop-source-computed` (BF101-pinned on the 8 non-Hono adapters) with its `/* @client */` escape twin `module-const-loop-source-computed-client`.
- @barefootjs/shared@0.35.6

## 0.35.5

### Patch Changes

- f622e0c: No behavior change. Documents a pre-existing, permanent limitation (#2911) in each adapter's own `conformance-pins.ts`: a `boolean` value anywhere inside a static loop array's item shape keeps the whole array unbakeable (`staticValueToPerl` deliberately refuses to serialize a boolean, since Perl has no boolean literal), surfaced by a new conformance fixture added alongside the Go template adapter's #2898/#2893 fixes.
- 3772797: Follow-up to #2898's static-loop-conditional fix, found during code review: `elementAttrEmitter`'s boolean-HTML-attribute path (`disabled`, `checked`, `hidden`, etc.) also routes through the same `convertConditionToGo` method #2898 taught to consult `staticLoopItemStack` — so an item-bound boolean attribute (`disabled={item.disabled}`) inside a Go template adapter's per-item unrolled static loop row, previously a silent divergence with no test coverage, is now also fixed and pinned with a regression fixture (`static-loop-item-boolean-attr`). That fixture surfaces the same pre-existing Mojolicious/Xslate boolean-in-static-array limitation #2911 already tracks, pinned identically to `static-loop-item-conditional`.
- @barefootjs/shared@0.35.5

## 0.35.4

### Patch Changes

- @barefootjs/shared@0.35.4

## 0.35.3

### Patch Changes

- aaedb31: Fix #2894 sibling gap (surfaced by the `string-concat-plus-renamed-prop` fixture added in this same PR): a `+` concat against a bare-props-form BODY-destructured, RENAMED prop (`const { fallbackLabel: skipLabel } = props`, the #2788 alias family) lowered to each adapter's numeric `+` instead of its string-concat operator (Kolon's `~` for Xslate, `~` for Twig, `.` for Blade), because `collectStringValueNames`'s string-typed-name witness had no notion of this alias family. Xslate's `+` coerces a non-numeric string operand to `0`; Twig and Blade's PHP arithmetic underneath fatals with "Unsupported operand types". `collectStringValueNames` now resolves this alias family via the shared `resolveBodyDestructuredPropAliases` helper in all three adapters, mirroring the fix already shipped for Mojolicious (#2883) and go-template (this PR).
- @barefootjs/shared@0.35.3

## 0.35.2

### Patch Changes

- 276e7b1: Fix #2886: a `.filter()`/`.find()`/etc. predicate reading a bare-props-form prop DIRECTLY as a member access (`props.hiddenId`, no local destructure) rendered divergent from the Hono reference on every DSL adapter — the same shape of bug fixed for the Go Template adapter in #2879. Each adapter's filter `member()` emitter lacked the `props.x` flattening its own non-filter `member()` sibling already had, so `props` itself fell through to the generic member-access path as an ordinary identifier: Mojolicious/Xslate emitted an undeclared/nil variable (a hard runtime error under Perl `use strict`, or a silent nil-comparison keeping every row), ERB raised `NoMethodError` on `nil[...]`, and Jinja/Twig/Blade/minijinja silently kept every row instead of filtering (a null/undefined comparison never matches).
  
  Fixed by extracting a `flattenPropsMember` helper in each adapter's `expr/emitters.ts` (mirroring the flattening logic already in that adapter's non-filter `member()` emitter) and calling it from both the filter and non-filter `member()` emitters, closing the one-decision-two-implementations gap. Unpinned the shared `filter-predicate-props-member` conformance fixture (added in #2887) in all seven `render-divergences.ts` files, verified against each adapter's real interpreter (Perl/Mojolicious, Perl/Text::Xslate, Ruby/ERB, Python/Jinja2, PHP/Twig, PHP/Blade, and the Rust minijinja binary) — confirmed each adapter reproduces its own reported failure without the fix and passes with it.
- @barefootjs/shared@0.35.2

## 0.35.1

### Patch Changes

- 09ac5a2: Drop the `issue:` citation on the `jsx-element-prop-ternary` / `jsx-element-prop-array` (BF021) and `namespace-import-primitive` (BF013) conformance pins. Both refusals were tracked by #2667 and #2771, which are now closed — the loud refusal is confirmed to be the permanent, intended behavior for both (not a tracked capability gap), so the stale closed-issue links no longer serve a purpose. No behavior change; comment/metadata only.
- @barefootjs/shared@0.35.1

## 0.35.0

### Patch Changes

- b1cfe57: Fix #2813: a `.map()` loop whose source is a local `const` alias of a signal getter (`const items__alias = items`) now renders correctly on every adapter, not just Hono. `ssr-defaults.ts` seeds the template stash under the alias name too (reusing `resolveGetterAliases`, the alias-hop walker #2778 introduced), and the Go adapter's `rootFieldRef` resolves a bare identifier/call through the same alias map before capitalizing it into a struct field.
- 728bb10: Fix the SSR-side twin of #2795's client-JS anchor-comment escape gap: the whole-item-conditional loop's `<!--bf-loop-i:KEY-->` anchor (#1665) spliced its user-controlled key raw into every adapter's own `comment(text)`/`bfComment` runtime primitive (`<!--bf-${text}-->`, no escaping of its own), so a key containing `-->` could close the comment early on initial server render, not just in the hydration template. The identical gap existed independently in all 7 distinct runtimes behind these 11 packages (PHP is shared by Blade + Twig; Perl is shared by Mojolicious + Xslate). Each gets a new `escape_comment_key` helper (Hono: `escapeCommentKey`) that stringifies the key with the runtime's existing JS-`String()`-equivalent and replaces every `-` with the visually-similar U+2010, the same reasoning and the same lossy, no-decode-needed substitution as the client-side `escapeCommentText` this PR's earlier commit added — nothing reads the key back out of the DOM on the SSR side either. Proven end-to-end: `loop-item-conditional`'s conformance fixture now uses a hyphenated key, with `expectedHtml` verified against the Hono reference adapter's actual (now-escaped) output.
- @barefootjs/shared@0.35.0

## 0.34.0

### Patch Changes

- 5761d58: Fix #2843: a registered lowering call (`queryHref`, or any userland plugin) inside a ternary attribute branch — or any other nested value position, e.g. a template-literal interpolation — is now recognized instead of refusing the call's object-literal argument with BF101. `XslateTopLevelEmitter` gained a `lowering` seam consulted by the shared `emitParsedExpr` dispatcher before its own `call()` method, and the adapter's support gate (`isSupported`/`isSupportedValue`) is now registry-aware, matching the direct-call attribute path exactly. Also fixes a latent bug in `parseUndefinedAlternateTernary`'s consumer: the consequent was re-lowered from a lossy debug-formatted string (`exprToString`, which renders an unsupported nested shape as non-reparseable `[UNSUPPORTED: …]` text) instead of the already-parsed tree, corrupting a `queryHref`-shaped consequent under the `cond ? queryHref(...) : undefined` attribute-omission shape.
- @barefootjs/shared@0.34.0

## 0.33.6

### Patch Changes

- @barefootjs/shared@0.33.6

## 0.33.5

### Patch Changes

- 651659a: Fix #2822: on every DSL (non-JSX-runtime) adapter, a client component referenced under an import alias (`import { Foo as Bar } from './Foo'`, `<Bar/>`) compiled with no diagnostics, but the SSR cross-template/partial call was built from the caller-LOCAL alias name (`Bar`) instead of the child's own DECLARED/exported name (`Foo`, what the child's own module registers its template under). This broke the call at runtime — confirmed on real Ruby ERB, Python Jinja2, Perl Mojolicious, PHP Twig, PHP Blade, Perl/Text::Xslate (which silently DROPPED the child, the worst variant), Rust minijinja, and Go `html/template`.
  
  This is the SSR-side counterpart of #2777 (fixed for the client-JS registry key in a prior PR): `initChild`/`renderChild`/`@bf-child:` emission was already correct, but each DSL adapter's own cross-template-call-name builder (`toTemplateName`-equivalent) was not.
  
  Exports `buildImportAliasMap` (local alias -> declared name, built from `ir.metadata.imports`) from `@barefootjs/jsx`'s public API — previously internal to the client-JS generator (`ir-to-client-js/component-scope.ts`) — so every DSL adapter package can build one alias map per compile and resolve `aliasMap.get(comp.name) ?? comp.name` at each cross-template-call-name site, rather than each adapter growing its own alias-resolution implementation (`CLAUDE.md`'s "one decision, two implementations" rule).
  
  The Go template adapter needed the widest set of fixes since `IRComponent.name` (the caller-local alias) also drives the parent-side `New<Name>Props`/`<Name>Input` constructor call, several cross-file shape lookups (`childComponentShapes`, `childContextConsumers`, `childDerivedFieldDeps`, `childPropFieldNames`, `childRepropsReady`), and the static-child struct field's Go TYPE (as opposed to its field NAME, which stays keyed by the alias — that field is parent-private and self-consistent). The adapter's own real-Go-backend test harness (`test-render.ts`) also had a latent bug in `collectImportedComponentNames`, which computed the "reachable child" set from the caller-local alias instead of the declared name — an aliased import's compiled artifact was silently excluded from the combined build even once the adapter itself emitted the correct declared-name reference.
  
  Graduates the `aliased-import-child-component` shared-corpus fixture (added alongside #2777) on all eight DSL adapters, each verified against its real backend (Ruby, Python, Perl, PHP x2, Rust/cargo, Go), closing #2822.
- @barefootjs/shared@0.33.5

## 0.33.4

### Patch Changes

- @barefootjs/shared@0.33.4

## 0.33.3

### Patch Changes

- da77d25: Collapse the row-key attribute (`data-key` / `data-key-N`) onto one IR-resolved field, `IRElement.keyAttr`, fixing #2753's two measured shapes: the client runtime stamping a positional-index `data-key` onto an unkeyed loop's rows that SSR never emits (Shape A), and the client stamping a second, plain `data-key` alongside SSR's depth-suffixed `data-key-N` on a nested loop's rows (Shape B).
  
  `IRElement.keyAttr` replaces the `carriesDataKey` boolean (#2732/#2744) and is now the single decision every adapter and the client runtime reads, resolved once in `jsx-to-ir.ts`:
  
  - Mechanism 1 (`applyLoopKeyAttr`): an element directly inside a `.map()` this component compiles inline gets `{ name: keyAttrName(loop.depth), value: <the key expression> }` — absent entirely for an unkeyed loop.
  - Mechanism 2 (`resolveRootKeyAttr` + the existing `markDataKeyCarrier`): one of this component's own possible render roots (a plain element/if-statement-branch root, or a `needsScopeComment` fragment's first eligible element) gets `{ name: 'data-key' }` (no local value) to relay a key its OWN caller supplies at runtime.
  
  All 9 SSR adapters now emit from `element.keyAttr` alone. Deleted per-adapter duplication this replaces: Hono's `loopKeyStack` (a mutated stack of loop keys) and its parallel `carriesDataKey`/`__dataKey` branch; every one of the other 8 adapters' `currentLoopKeyDepth` field (Go template: `loopKeyDepthStack`) and their `attr.name === 'key'` rewrite in `renderAttributes`; and the `rootScopeNodes`/`collectRootScopeNodes` duplication (byte-identical across 8 `lib/ir-scope.ts` copies) that fed each adapter's own `carriesDataKey` gate — that walk now lives once, in `jsx-to-ir.ts`'s `resolveRootKeyAttr`.
  
  On the client runtime side (`map-array.ts`, `map-array-lazy.ts`, `component.ts`), every `data-key` stamp is now gated on the loop actually being keyed (`getKey` non-null) and reads/writes the SAME compiler-resolved attribute NAME (a new `keyAttrName` parameter, defaulting to `'data-key'` so every depth-0 call site is unchanged) instead of a hardcoded `BF_KEY`. An unkeyed loop's rows are never touched at all — `mapArray` keeps positional identity in its own `scopes` Map. The stale hydration-detection check this replaced (`!existingRanges[0]?.primaryEl.hasAttribute('data-key') || scopes.size === 0`) was already vacuous (`scopes` is always empty the one time that line runs); the new signal is simply `existingRanges.length > 0`.
- 82c3b11: Restore the caller-key relay (`IRElement.keyAttr`, #2753's "mechanism 2") on components whose root is a `<Ctx.Provider>`.
  
  `resolveRootKeyAttr` looked for the component's render root by walking down from the IR root through `element` / `if-statement` / `fragment` and stopping at anything else. A provider is none of those, but `transformProviderElement` passes `ctx.isRoot` through to its children — so the element under the provider IS a render root, carries `needsScope`/`bf-s`, and the walk never reached it. Every adapter then emitted that root without the relay, and a caller rendering such a component as a keyed loop row got a row with no key attribute for `mapArray` to reconcile against.
  
  The relay is now resolved by testing `needsScope` throughout the tree rather than by an enumeration of the constructs `ctx.isRoot` passes through, which is the same predicate the reference adapter applied at emit time before the decision moved into the IR, and matches the client runtime's own CSR half (`renderChild` / `materializeComponent` splice `data-key` onto the rendered markup's first element whatever wrapper nodes sit above it).
  
  Affects every provider-rooted component, including `select`, `popover`, `accordion`, `carousel`, `combobox`, `command`, `dropdown-menu` and `radio-group`. The DSL adapters had never emitted the relay for this shape; Hono had, and regressed when the decision was centralized.
- Updated dependencies [da77d25]
  - @barefootjs/shared@0.33.3

## 0.33.2

### Patch Changes

- c44edaf: Honour `IRElement.carriesDataKey` in the eight non-Hono adapters. The #2732 fix taught the compiler to mark the element a fragment root's `data-key` belongs on, but only `hono-adapter.ts` read the flag; every other adapter still gated `data-key` purely on `rootScopeNodes.has(element) && element.needsScope`, which is false for a fragment root's wrapped child by construction. A fragment-rooted keyed loop row therefore lost its key in eight of the nine backends — the same silent divergence #2732 fixed for Hono, left in place everywhere else.
  
  `carriesDataKey` is an independent reason to emit, not a refinement of the root-scope test, so the condition is widened rather than replaced.
  
  go-template needs one extra guard the other adapters do not. It bakes a hoisted children value into a static Go string, and `extractScopedHtmlChildren` rejects any surviving `{{` action as "genuinely dynamic" — so a `{{if .BfDataKey}}` emission there made the bake return `null`, whereupon the caller dropped the field silently (#2746). A `bakingStaticChildren` flag suppresses only the `carriesDataKey` emission during that bake: `data-key` is a keyed-loop-row contract, and a value baked into a caller's props at compile time is by construction not a loop row.
- @barefootjs/shared@0.33.2

## 0.33.1

### Patch Changes

- @barefootjs/shared@0.33.1

## 0.33.0

### Patch Changes

- af82c38: #2696 Step 2: object-literal spread (`{ ...t, editing: false }`) is admitted at value position; `todo-app`/`todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters.
  
  `ObjectLiteralProperty` (expression-parser.ts) becomes an order-preserving discriminated union — `{ kind: 'prop'; key; keyKind; shorthand; value }` alongside a new `{ kind: 'spread'; expr }` — instead of a flat `{ key; shorthand; value }` shape. Order is significant (`{...t, k: v}` and `{k: v, ...t}` differ in which value wins a shared key), so spread and prop entries share one list rather than splitting into parallel arrays. `convertNode` now converts a `SpreadAssignment` into a `spread` entry instead of falling through to `unsupported` (a computed key, method, or getter/setter still refuses). `checkSupport`'s `object-literal` arm (value position) now checks a spread entry's source expression the same way it checks a prop's value. Every direct consumer of `properties` — `toEvalNode`, `freeVarsInBody`/`freeIdentifiers`, `inlineBinding`, `materializeGetterCalls`, the rewrite walkers, adapter `objectLiteralTo*` helpers, Go's static-literal bakers — is exhaustive over the new `kind` discriminant, so this PR is the complete TS-side fallout of the type change (drift defence: a missed site is a compile error, not a runtime gap).
  
  **Runtime evaluator** (Go `eval.go`, shared Perl `Evaluator.pm`, Python `evaluator.py`, Ruby `evaluator.rb`, PHP `Evaluator.php`, Rust `evaluator.rs`) — all six backends now decode a `spread` entry in an `object-literal` node (the SAME `kind`-tagged shape `toEvalNode` emits for a compiled `*_eval` payload and the raw `ParsedExpr` the `eval-vectors.json` golden corpus carries) by evaluating its source and shallow-merging the result's own keys; a non-object result (including a null/undefined JS spread source) is a no-op. Later entries win on a shared key, in source order, matching JS object-spread exactly — pinned by six new `eval-vectors.json` cases (spread-then-override, override-then-spread, double-spread, the todo-app shape, and two null/undefined-spread no-op cases), proven isomorphic across all six language harnesses.
  
  **Direct value-position lowering** (the 7 template-stash adapters' `objectLiteral` `ParsedExprEmitter` case, for an object-literal spread reached OUTSIDE any evaluator-serialized callback body): each adapter's own merge idiom, folding an order-preserving list of segments (a maximal run of `prop` entries collapses into one native literal; each `spread` entry contributes its own emitted source) — Blade/Twig via a new shared `BarefootJS.php::merge(...$args)` (NOT PHP's own `array_merge()` / Twig's `merge` filter, neither of which accepts the `stdClass` representation a `json_decode()`-sourced object prop uses), ERB via chained `Hash#merge`, real-Perl Mojolicious via a single flattened hashref literal (`{ %{$t}, 'k' => v }`, relying on Perl's own last-write-wins list-to-hash construction), Kolon/Xslate via chained `.merge()`, real Jinja2 via chained `dict(acc, **seg)`, and Go via a new variadic `bf_merge` runtime helper (`bf_map`'s sibling, `runtime/eval.go`) — null-safe (skips a non-map argument) for consistency with the evaluator's semantics. minijinja (Rust) has no `**expr` call-site unpacking (only the power operator), so its builtin `dict(value, **kwargs)` can only express a spread as the FIRST entry followed by identifier-keyed props; any other arrangement self-reports BF101 rather than silently dropping keys (`groupObjectLiteralSegments`, exported from `@barefootjs/jsx`'s `parsed-expr-emitter.ts`, is the one backend-neutral helper every non-Go adapter above builds its fold on; Go reuses it too).
  
  `todo-app` / `todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters: their `todos` signal seeds from `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))`, and the spread inside that `.map()` callback body now resolves through the runtime evaluator instead of refusing — `computeSsrSeedPlan` classifies the signal `derived`, closing the null-seed gap `#2696` tracked. New fixture `signal-object-spread-init` pins the DIRECT (non-`.map()`) value-position spread with an override (`{ ...base, done: true }`), passing on all 7 template-stash adapters plus Hono — except Go, where it surfaces a PRE-EXISTING, unrelated gap (a `derived` OBJECT-typed signal/memo has no live-template-expression lowering on Go at all, spread or not — every other backend can emit `{% set merged = dict(...) %}`-equivalent live template code, but Go always bakes an object-typed signal/memo field into Go SOURCE at `NewXxxProps` time, and that baker is static-only), pinned in Go's own `renderDivergences` with the reproduction (identical failure with the spread removed).
  
  Also fixes a latent `ssr-seed-plan.ts` bug this step's own fixture exposed: `classify()`'s signal path re-parsed `signal.initialValue` WITHOUT the paren-wrap `analyzer.ts`'s own `signal.parsed` pass already applies, so a bare object-literal initializer (`createSignal({ ...base, done: true })`) misread as a block statement and silently opaqued instead of classifying `derived` — invisible before object-literal could classify `derived` at all. Now prefers the analyzer's already-parenthesised `signal.parsed` (falling back to a parenthesised re-parse, not the bare string).
- #2696 Step 1: value-position object literals are admitted by the SSR seed support gate; `callback-param-shadows-prop` graduates, `todo-app`/`todo-app-ssr` remain pinned.
  
  `checkSupport` (expression-parser.ts) gains a `pos: 'rendered' | 'value'` parameter: an `object-literal` was refused unconditionally as a standalone template expression, which also blocked it at every VALUE position reachable through it — an array-literal element, an object-literal property value, and the receiver/callback-body/args of a `.map()`-family call or `array-method` (all container-CONTENTS positions; every other recursive site inherits the position it was entered at, so `cond ? {a:1} : {b:2}` at a rendered position stays refused). `isSupported` keeps checking at `'rendered'` (unchanged, byte-identical refusal reason — Roadmap A-1); the new `isSupportedValue` checks at `'value'`, admitting an object literal there when every property value is itself supported. `computeSsrSeedPlan`'s `classify` now uses `isSupportedValue` (a signal/memo initializer is an assignment, never a render).
  
  This makes `[{ a: 'p' }].map(t => t.a).join(',')` (`callback-param-shadows-prop`'s `first` signal) classify `derived` instead of `opaque`. Its free set is empty (a compile-time constant), so every template-stash adapter's derived-seed generator still degrades to the STATIC `extractSsrDefaults` value rather than emitting an in-template recompute (no free var survives into the lowered text) — exactly the graduation path #2696 calls out, so `extractSsrDefaults`'s static evaluator (`ssr-defaults.ts`) gains `.map()` support (single-param expression-bodied arrow over a resolved array) and its property-access arm now reads a resolved plain-object base instead of unconditionally refusing, closing the gap the `renderDivergences` entries named ("`.map()` is unsupported for any receiver").
  
  Each of the 7 template-stash adapters' `objectLiteral` `ParsedExprEmitter` case — previously reachable ONLY as the empty (`?? {}`) fallback and refusing any populated literal — now lowers a populated object literal to its language's native dict/hash/hashref (PHP/Perl array, Ruby Hash, Jinja/Twig/minijinja dict, Kolon hashref), keyed the same way each adapter's existing spread-path `objectLiteralTo*` helper quotes keys. `@barefootjs/go-template` has no map-literal template syntax at all, so its `objectLiteral` case instead lowers through a new variadic `bf_map` runtime helper (`packages/adapter-go-template/runtime/bf.go`), the object counterpart of the existing `bf_arr`; the pre-existing `?? {}` self-reported BF101 (Go genuinely can't render an empty map literal as a template action either) is unchanged.
  
  `callback-param-shadows-prop` graduates off `renderDivergences` on all 7 template-stash adapters. `todo-app` / `todo-app-ssr` remain pinned — their `.map(t => ({ ...t, editing: false }))` uses object SPREAD, which `checkSupport`'s `object-literal` arm still refuses regardless of `pos` (out of scope for this step; spreads, computed keys, methods, and getters/setters all still fall through to `unsupported`).
  
  New fixture `map-object-literal-body`: a `.map()` callback body returning an object literal with a NON-EMPTY free set (a sibling signal), forcing a genuine in-template recompute (not the constant-skip path above) on every template-stash adapter and Go's `bf_map`.
- @barefootjs/shared@0.33.0

## 0.32.0

### Patch Changes

- 40cec78: The 7 template-stash adapters' conformance test harnesses (`test-render.ts`) now seed a root component's signal/memo template vars EXCLUSIVELY from `deriveStashFromDefaults(extractSsrDefaults(...), props)` — the same manifest-driven value a real before_render-equivalent plugin/integration consumes at runtime. Removes the harness's own `evaluateSignalInit` re-evaluation of a signal's initializer against raw props, and the `?? 0` fallback a memo used to get when the manifest had no entry for it; the #2669 self-derivation propName-skip these loops carried is gone too, since `deriveStashFromDefaults` already resolves a propName-carrying entry correctly on its own. Root-path seeding is now the same semantics the child-component-renderer path already had.
  
  `@barefootjs/jsx` removes `evaluateSignalInit`/`tryEvaluateSignalInit`/`SignalInitEvalResult` (`signal-init-eval.ts`, added for #2209): a test-harness-only sandboxed real-JS evaluator (`new Function`) strictly more powerful than production's own static `extractSsrDefaults`/`tryStaticEval`, which has no support for `.map()` on any receiver shape. That extra power was silently masking a real production gap — a signal/memo initialized via a `.map()` chain never gets a working SSR seed in production either, on any of the 7 backends. The 7 harnesses were its only remaining callers.
  
  This export removal is a breaking change, bumped **minor** rather than patch: pre-1.0 (0.31.x), a minor is this repo's breaking-change slot under semver §4 (precedent: the `renderImportMapHtml`/`BfImportMap`/`TemplateAdapter.importMapInjection` removal, 0.31.0). #2209, which ADDED this export, was correctly patch — adding an export isn't breaking — but removing one is.
  
  Surfaced (and pinned via `renderDivergences`, `#2696`) on all 7 adapters:
  
  - `todo-app` / `todo-app-ssr`: the `todos` signal (`(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))`) seeds `null`/`nil`/`undef`/`None` — `extractSsrDefaults` can't statically resolve the `.map()` over a differently-named prop, and `computeSsrSeedPlan` classifies it opaque (no in-template recompute). `todo-app-ssr`'s unmarked todo-list loop throws on Python/Ruby/Perl (jinja, erb, mojolicious) and silently renders empty on Kolon/PHP/minijinja (xslate, blade, twig, rust); `todo-app`'s unmarked toggle-all conditional silently renders as if there are zero todos on every backend.
  - `callback-param-shadows-prop`: the `first` signal (`[{ a: 'p' }].map((title) => title.a).join(',')`) is a constant expression that's still unresolvable the same way, and — unlike the fixture's sibling `joined` memo, whose structurally similar `.map().join()` chain over a signal getter DOES get an in-template recompute — also classifies opaque, so `<span>{first()}</span>` SSRs empty instead of `p`.
  
  `@barefootjs/mojolicious`'s child-renderer path (`buildChildDefaultsPerl`) had one further leftover `evaluateSignalInit(..., undefined)` call for an ordinary (non-propName) child signal default, inconsistent with the memo loop right beside it (which already used the static `ssrDefaults` value verbatim) — fixed to match; no currently-covered fixture exercises a child component with a non-statically-resolvable signal, so this is not a new pinned divergence.
  
  Graduation path per entry: fix `extractSsrDefaults`'s static evaluator (or add an in-template recompute for the affected signal shapes) so the manifest's own seed is correct, regenerate `expectedHtml` from the fixed reference, delete the `renderDivergences` entries.
- @barefootjs/shared@0.32.0

## 0.31.10

### Patch Changes

- 032e6dd: A signal or memo whose name collides with the prop its own initializer derives from now seeds its SSR template variable from the RAW prop instead of the derived value (#2669)
  
  `extractSsrDefaults` builds its manifest map in three passes — prop entries, then signals, then memos — and the last two unconditionally overwrote a same-named prop entry, discarding its `propName`. The collision only arises in the bare-props-arg form (`function C(props: P)`), since `function C({ label })` alongside `const [label] = …` is a redeclaration error.
  
  Template-stash adapters lower such a signal to an in-template recompute that READS the stash variable as its input (the raw caller prop) and OVERWRITES it with the derived value under the same name — `{% set label = (label if (label is defined and label is not none) else 'Default') %}`. With `propName` discarded, the manifest consumer (`_derive_stash_from_defaults` and its per-language twins) seeded that variable with the DERIVED value, so the recompute saw a non-nullish value and kept it: a caller-supplied `label='Hello'` could never win, and the SSR body rendered `Default` while `bf-p` correctly carried `Hello`. A non-idempotent derivation was wrong even with no caller props at all — `createSignal((props.count ?? 1) * 2)` seeded with the evaluated `2` re-derived to `2 * 2 = 4`.
  
  Such an entry is now a prop entry (`propName` set, `value: null`), letting the template's own `?? <default>` guard supply the fallback and a caller-supplied prop win. This establishes an invariant consumers can rely on: a signal/memo entry carries `propName` if and only if it is one of these self-derivation collisions. A collision whose initializer does NOT read the same-named prop is unchanged.
  
  **Text::Xslate is the exception.** Kolon's `: my $x = …` is a fresh lexical already in scope inside its own initializer, so a self-referencing derived step cannot be lowered to an in-template recompute at all and the adapter skips it. Xslate therefore has nowhere to perform the derivation at SSR time: a caller-supplied prop passes through un-derived, and an absent prop now renders empty rather than the static default it previously reached by coincidence. That gap is declared in the adapter's published fixture divergences and tracked in #2679.
- 57d936b: The #2669 self-derivation fix now sees THROUGH a component-scope `const` sitting between a signal/memo's initializer and the prop it derives from, closing the gap found in review
  
  ```tsx
  'use client'
  import { createSignal } from '@barefootjs/client'
  export function C(props: { label?: string }) {
    const mid = props.label
    const [label, setLabel] = createSignal(mid ?? 'Default')
    return <span>{label()}</span>
  }
  ```
  
  #2669's fix (`referencesOwnProp` in `packages/jsx/src/ssr-defaults.ts`) only recognized a DIRECT `props.<name>` access in the initializer expression. One hop of pure indirection defeated it on both sides of the pipeline:
  
  - **Manifest**: `collectPropRefs` (both the self-derivation check and the bare-props-arg safety net that seeds a prop a signal/memo initializer reads, #1297/#2126) never looked through a local `const` — the `label` entry lost `propName` and fell back to `{ value: 'Default' }`, so a caller-supplied `label='Hello'` could never win.
  - **Template**: even with `propName` restored, `computeSsrSeedPlan` (`packages/jsx/src/ssr-seed-plan.ts`) classified the signal as `opaque` because `mid` (a component-scope const) wasn't part of its `baseScope` — no adapter emitted an in-template recompute at all, so an absent prop rendered permanently empty instead of falling back to `'Default'`.
  
  Both now resolve transitively through any chain of component-scope `const` locals (`collectPropRefsTransitive` on the manifest side; `resolveThroughLocalConsts`, reusing the same structural `inlineBinding` let-inline step `foldBlockToExpr` already performs for a block-bodied memo's own locals, on the seed-plan side) — never string splicing, per this repo's write-side rule. The seed-plan fix lives in the shared `computeSsrSeedPlan`, so every template-stash adapter's existing self-referencing-lowering handling (Jinja/Twig/Blade/Rust's re-read-before-reassign `{% set %}` semantics, Xslate's capture-before-shadow `: my $__bf_seed_*` lowering) picks it up with no adapter-side changes.
  
  **go-template**: the manifest/seed-plan fix applies equally, but the pre-existing #2683 props-struct field-name-collision bug (keyed on the signal's name colliding with its prop field, independent of how the initializer reaches that prop) still drops the derivation for the non-idempotent via-const shape — pinned in `render-divergences.ts` alongside the direct-access form #2683 already covers.
- 66dcc06: A self-referencing derived signal/memo (getter shares its name with the prop it derives from, e.g. `const [size] = createSignal(props.size ?? 'icon')`) now seeds correctly in-template on Text::Xslate instead of rendering empty for an absent prop or passing a non-idempotent derivation through un-derived (#2679)
  
  `generateDerivedMemoSeed` previously skipped this shape entirely: Kolon's `: my $x = …` is a fresh lexical already in scope inside its own initializer, so `: my $size = $size // 'icon'` would read the just-declared `undef` rather than the stash variable — a real hazard the skip was right to avoid. But #2669 changed what a same-named entry's static seed now carries (the RAW prop, not the pre-derived value), so with no in-template recompute the derivation silently never ran. `PaginationLink`'s `const size = createMemo(() => props.size ?? 'icon')` lost its `size-9` class on every rendered link.
  
  The fix captures before shadowing: the self-referencing lowering is emitted as two statements instead of one, `: my $__bf_seed_<name> = <kolon>;` followed by `: my $<name> = $__bf_seed_<name>;`. In the first line `$<name>` still resolves to the stash variable — nothing has been declared under that name yet — so the lowered Kolon runs verbatim, unchanged; the second line then shadows `$<name>` with the already-evaluated result, exactly like every other derived step. The `__bf_seed_` prefix follows the adapter's existing internal-temporary convention (`__bf_item` / `__bf_pair`), and suffixing with the step's own name keeps multiple derived steps in one template collision-free.
  
  This graduates all three fixtures `signal-prop-same-name`, `signal-prop-same-name-derived`, and `signal-default-from-jsx` off the adapter's `render-divergences.ts` ledger — Xslate now matches the other six template-stash adapters, and issue #2679 is fully resolved.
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

- 6469e4c: `ConformancePin` gains an optional `unescapable?: { issue: string }` field, and every adapter's own `conformance-pins.ts` now declares it where a refusal has no verified escape yet (#2613).

  This is the declaration an adapter uses to say "I refuse this fixture and there is no working `/* @client */` (or other) escape for it yet, tracked here." It matters for adapter authors: the escape-coverage floor test derives its entire domain from `loadCompatAdapters()`, so **a new adapter package declares its own escape debt in its own `conformance-pins.ts` and needs no change to `@barefootjs/compat`**. Previously the equivalent ledger was a set of hardcoded `"adapterId/fixtureId"` strings inside a core test, which would have required editing core to land a community adapter.

  No runtime or emission behavior changes; this is a declaration surface only.

- 2004fc3: Fix a real SSR/CSR divergence in the compiled client JS for a bare (non-loop) `/* @client */` text expression: the standalone CSR template — `generateCsrTemplateWithOpts` in `packages/jsx/src/ir-to-client-js/html-template.ts`, used for `registerTemplate()`'s CSR fallback — never consulted `IRExpression.markerless` before emitting the `<!--bf:sN-->…<!--/-->` marker pair, so it kept the markers even where `client-only-elision.ts` had already decided (before either SSR or CSR generation runs) that the whole marker pair could be dropped. SSR already elided the marker pair correctly for this shape; a fresh (non-hydrating) CSR mount did not, and a hydrating mount claiming via `elidedPath` also embedded the extra dead marker comments. `generateCsrTemplateWithOpts` now emits nothing for a markerless `clientOnly && slotId` expression, matching SSR byte-for-byte and matching what `irToHtmlTemplate`'s own `markerless` check already did for its (different) domain (#2617).

  **Emitted-output effect**: any bare, non-loop `/* @client */` text expression compiled today loses two marker comments from its compiled client JS template (e.g. `<strong bf="s1"><!--bf:s0--><!--/--></strong>` becomes `<strong bf="s1"></strong>`). This is strictly a byte-size/parity fix — no behavioral change for hydration or fresh-mount rendering, since the claim plan already resolves this position via a precomputed child-index path (`elidedPath`), not a marker scan.

  `@barefootjs/jsx`'s escape-coverage-adjacent adapter packages (`blade`, `erb`, `go-template`, `jinja`, `mojolicious`, `rust`, `twig`, `xslate`) each drop `unescapable: { issue: '.../2613' }` from seven `conformance-pins.ts` entries (`fill-unsupported`, `find-typeof-predicate`, `some-typeof-predicate`, `every-typeof-predicate`, `reduce-typeof-body`, `reduce-right-typeof-body`, `flatmap-typeof-projection`) now that each fixture's `/* @client */` escape twin is a verified, CSR-conformant escape — declaration-only, no runtime behavior change on these packages themselves (their own SSR output was never affected by this bug).

- a2e5540: `ErrorSuggestion` gains an optional `escape?: ReadonlyArray<{ kind: EscapeKind }>` — the structured half of a refusal's suggestion (#2613, #2614). `EscapeKind` and `ESCAPE_SSR_COST` are exported from `@barefootjs/jsx` alongside it.

  This is what lets a tool answer "how does the user get out of this refusal?" without parsing prose. `suggestion.message` stays authoritative for humans — several sites have site-specific wording no enum should flatten — while `escape` is authoritative for machines, and `ESCAPE_SSR_COST` is the one place the trade each kind makes is defined (`'client-directive'` renders nothing at SSR until hydration; `'prop-precompute'` and `'rewrite'` keep full server output). Consumers surfacing an escape should surface its cost from that map rather than restating it, so the trade cannot be quietly dropped on the way to a user.

  The field is additive and one-way: it is populated at the BF101 refusal sites behind #2320/#2321 in every DSL adapter, and absent elsewhere. **Absent means "not declared yet", never "no escape exists"** — do not infer unescapability from its absence.

  Adapter authors: what you claim here is checked. `escape-coverage.test.ts` verifies that every kind a diagnostic claims is demonstrated by a conformance twin that actually compiles clean on the refusing adapter, so a claim can no longer outrun its proof.

  No emission or runtime behavior changes.

- 93f83cc: Removes the `unescapable` declaration from each adapter's `map-array-builder-body` / `map-array-builder-escaping` conformance pins (#2613). These two fixtures still refuse the imperative array-builder `.map()` body with BF021 on every DSL adapter, but the `/* @client */` escape is now verified with an executable twin (`map-array-builder-body-client`) rather than merely asserted in a docstring: it compiles clean and produces zero diagnostics on all 8 DSL adapters, and its CSR template renders the empty host correctly.

  No runtime or emission behavior changes — the BF021 refusal is unchanged; only the escape-coverage declaration is corrected from "owed but unverified" to "verified."

- 5ad9418: Removes the `unescapable` declaration from each adapter's `static-array-from-props` / `static-array-from-props-with-component` conformance pins (#2321). These two fixtures still refuse the props-derived, function-scope computed-const loop array with BF101 on every DSL adapter — no DSL template adapter can bind `Object.entries(props.x ?? {}).filter(...)` as a template variable, and that SSR capability gap is unchanged. The `/* @client */` escape is now verified with executable twins (`static-array-from-props-client`, `static-array-from-props-with-component-client`) rather than merely asserted: both are byte-for-byte copies of their bases (plus the one `/* @client */` insertion) that compile clean with zero diagnostics on all 8 DSL adapters, and their CSR templates render the empty host correctly with the loop deferred to the browser.

  No runtime or emission behavior changes — the BF101 refusal is unchanged; only the escape-coverage declaration is corrected from "owed but unverified" to "verified." #2321 stays open as the underlying SSR capability gap.

  - @barefootjs/shared@0.31.6

## 0.31.5

### Patch Changes

- 59cce78: Migrate the seven template-string adapters (Twig, Jinja, Blade, Xslate, Rust/minijinja, ERB, Mojolicious) onto `BindingScope` for loop-callback shadow guards (#2482 stage 2). Each adapter's ad-hoc device pair — a coarse whole-component shadow-name `Set` plus a ref-counted, position-accurate `Map<string, number>` (or, for ERB/Mojolicious, a single already-live map) — collapses into one threaded, immutable `this.scope: BindingScope`, entered/exited by reference around `renderLoop`'s body exactly like the Stage 1a/1b `ctx.scope` precedent in `jsx-to-ir.ts`. `IRLoop` already structurally satisfies `LoopBindingSource`, so `renderLoop` passes the loop node straight to `enterLoopRow`.

  This ends a real coarse/live drift: `resolveStaticLoopSource`'s `isNameShadowed` callback previously received the coarse whole-component set from five adapters (twig/jinja/blade/xslate/rust) but the live, position-accurate map from ERB/Mojolicious — same shared function, two different meanings depending on caller. All seven adapters now feed the same canonical, position-accurate predicate (`scope.asShadowPredicate()`). The five Twig-family adapters' `_resolveLiteralConst`/`_resolveStaticRecordLiteral` module-const-inlining guards are also canonicalized from a coarse whole-component exclusion to the position-accurate scope, matching ERB/Mojolicious's existing (already-correct) behavior: a same-named const outside any shadowing loop now inlines even when a same-named loop param exists elsewhere in the component — previously an accepted-but-imprecise trade-off, now fixed.

  `@barefootjs/jsx`: `lookupStaticRecordLiteral` (`augment-inherited-props.ts`) gains a required `isShadowed` guard parameter instead of leaving the shadow check to caller discipline — every one of the seven call sites now passes its threaded scope's `isBound` predicate.

  - @barefootjs/shared@0.31.5

## 0.31.4

### Patch Changes

- @barefootjs/shared@0.31.4

## 0.31.3

### Patch Changes

- @barefootjs/shared@0.31.3

## 0.31.2

### Patch Changes

- 1c38212: Template-adapter SSR seeding now honors an aliased destructured prop's caller-facing key (#2524 SSR half)

  A renaming destructure (`{ n: count }`) keys template variables by the LOCAL
  binding (`count`, correctly — the template body reads `count`) but the
  caller only ever supplies the CALLER-facing name (`n`). `extractSsrDefaults`
  already emitted that mapping as `SsrDefault.propName`
  (`{"count":{"propName":"n","value":null}}`), but nothing consumed it: every
  template-string adapter's conformance harness (and 3 shipped production
  sites) either discarded `propName` outright or keyed its seeding loop off
  the local name, so a renamed prop's caller value was silently dropped and
  the slot rendered its static default (`null`/`undefined`/`0`) instead.

  - New shared helper `deriveStashFromDefaults` (`@barefootjs/jsx`) — the TS
    twin of the runtime `derive_vars_from_defaults` /
    `_derive_stash_from_defaults` family that already ships in the Ruby,
    Python, PHP, Perl, and Rust runtime ports. For each defaults entry, prefers
    `props[propName]` when the caller supplied a non-nullish value, else the
    static fallback; `isRestProps` entries pass the caller's assembled rest bag
    through; propName-less entries (signal/memo locals) always use the static
    value.
  - All 7 template-string adapters' conformance harnesses (blade, erb, jinja,
    mojolicious, rust/minijinja, twig, xslate) now derive both root-level and
    child-component seeding through this helper (or the matching PRODUCTION
    runtime function, when the harness already drives one) instead of
    hand-flattening `SsrDefault.value`. Child-defaults seeding now carries the
    FULL `{value, propName?, isRestProps?}` shape into the generated render
    script/payload and resolves it per-call against the real caller props, the
    same way `@barefootjs/erb`'s harness already did.
  - Rest-bag "keep" sets (which caller-supplied keys are declared params vs.
    undeclared extras routed into `...rest`) now key off `sourceName ?? name`
    (the caller-facing spelling) instead of the local binding.
  - Three shipped PRODUCTION sites had the same defect class and are fixed
    too: `@barefootjs/rust`'s runtime (`register_components_from_manifest`
    used to flatten `ssrDefaults` with an EMPTY props document at
    registration time, before any caller was known — resolution now happens
    per-call, inside `render_child`, against the real caller props);
    `@barefootjs/mojolicious`'s plugin (`before_render` hook's top-level
    stash seeding); and `@barefootjs/cli`'s Text::Xslate scaffold
    (`app.psgi`'s `ssr_defaults`/`render_component` helpers). All three now
    route through the corresponding runtime's `derive_stash_from_defaults` /
    `_derive_stash_from_defaults`.
  - `Barefoot\BarefootJS::deriveStashFromDefaults` (`@barefootjs/php`) is now
    `public` (was `private`) so the blade/twig conformance harnesses — and any
    caller composing a render by hand, mirroring the Ruby port's own public
    `derive_vars_from_defaults` — can route through the real production logic
    instead of re-deriving it.

  `sourceName ?? name` is an identity for every un-aliased prop, so the rename
  visibility fix itself has no effect on the non-aliased corpus. The merge
  ORDER flip that makes `propName` resolution possible (defaults-derived
  `extra` now applies LAST, over the caller's raw props, instead of first)
  does have two deliberate, narrower behavior changes even for non-aliased
  props — both intentional alignments with the semantics every other runtime
  port (`derive_vars_from_defaults` / `_derive_stash_from_defaults` /
  `derive_stash_from_defaults`) already had, not regressions introduced here:

  - A caller prop passed as explicit `null`/`undefined` now loses to the
    static default, instead of the explicit nullish value winning. This
    matches `deriveStashFromDefaults`'s (and every runtime port's)
    "present and non-nullish" check on `props[propName]` — a flat
    `{...defaults, ...callerProps}` merge can't express that distinction (any
    own key wins, nullish or not); routing through the shared helper can.
  - A caller prop whose name collides with a `propName`-less entry (a
    signal/memo local, e.g. a prop happens to be named the same as an
    internal signal getter) now loses to the signal/memo's static value
    instead of overriding it — `propName`-less entries are, by construction,
    never sourced from `props` in any port; a flat merge accidentally let a
    same-named caller prop shadow one anyway.

  Both changes only bite an existing caller relying on one of these two
  narrow, previously-inconsistent-with-every-other-port behaviors; the common
  case (a caller prop with a concrete, non-nullish value and no name
  collision with an internal signal/memo) is unaffected. Graduates the
  `aliased-destructured-prop` / `composite-row-child-aliased-prop`
  render-divergence pins for all 7 adapters (erb graduates
  `aliased-destructured-prop` only — its child-seeding path was already
  correct). Go's `go run` exit-1 failure (#2525) is untouched by this change
  and stays pinned.

  - @barefootjs/shared@0.31.2

## 0.31.1

### Patch Changes

- @barefootjs/shared@0.31.1

## 0.31.0

### Minor Changes

- 3a44cd2: Emit `<link rel="modulepreload">` hints for a component's transitively-shared chunks

  A compiled template registers exactly ONE script — the component's own entry:

  ```js
  registerComponentScripts([
    "/integrations/hono/static/components/assets/TodoApp.tsx-CtatJ74J.js",
  ]);
  ```

  But that entry is not a leaf. Vite's build manifest for the same component says:

  ```json
  "../shared/components/TodoApp.tsx": {
    "file": "assets/TodoApp.tsx-CtatJ74J.js",
    "imports": ["_index-xrhpkKRC.js", "../shared/components/TodoItem.tsx"]
  }
  ```

  and `TodoItem.tsx` in turn imports `_index-xrhpkKRC.js` (the shared runtime
  chunk, a leaf). So the browser's real load sequence was two sequential waves:

  1. fetch + parse `TodoApp.tsx-<hash>.js`
  2. only now discover, and fetch, `TodoItem.tsx-<hash>.js` and `index-<hash>.js`

  Nothing emitted a `modulepreload` hint anywhere in the repo, so wave 2 always
  cost a full extra round trip. On localhost that is invisible — which is
  exactly why the benchmark suite does not catch this win — but on a
  100ms-RTT connection it is 100ms of dead time before an island can hydrate.

  `AdapterGenerateOptions.preloadAssets` (a sibling of `scriptAssets`) carries
  an ordered, fully-resolved list of the entry's transitive chunk URLs,
  excluding the entry's own file. `@barefootjs/vite`'s `resolvePreloadAssets`
  resolves it from the build manifest by walking `entry.imports`
  breadth-first (deterministic order, deduped, cycle-safe) — deliberately NOT
  following `dynamicImports`, since a dynamic import is by definition not
  needed for first paint. Every adapter emits a `<link rel="modulepreload"
crossorigin href="…">` immediately before its `scriptAssets` registrations,
  in each adapter's own native form. `undefined` means "no preload
  information" (emits nothing); `[]` means "resolved, nothing to preload"
  (also emits nothing) — the same `undefined`/`[]` distinction `scriptAssets`
  already draws. `skipScriptRegistration` still wins over both unconditionally.

  In dev, Vite serves unbundled modules with its own on-demand dependency
  pre-bundling — there is no stable, hashed chunk graph to preload, so
  `preloadAssets` is always `[]` there.

  Purely additive: with `preloadAssets` unset (the default) every existing
  caller keeps byte-identical output.

  ## How the other eight get it

  They don't emit script tags inline — they call a collector
  (`bf.register_script(...)`) whose output the app's layout renders elsewhere.
  So the preloads travel the same path: a `register_preload` collector in each
  of the six native runtimes (Rust, PHP, Ruby, Perl, Python, Go), with its own
  dedup set, and the EXISTING script-render helper extended to emit the
  `<link rel="modulepreload" crossorigin>` tags ahead of the
  `<script type="module">` tags it already emits. Extending that helper is what
  keeps this non-breaking: no integration's layout changes.

  The adapters emit a no-output register statement, never a literal `<link>` —
  `{% set %}` produces nothing, while a `<link>` element renders and would
  inject a node before the component's root, breaking hydration's DOM claim
  paths.

  An app that also threads the collector into its child renderers (two lines
  mirroring the `_scripts`/`_script_seen` threading already there) gets hints
  for chunks registered inside a child too. Skipping that keeps the app
  working, just with fewer hints — verified against four integrations left
  unmodified on purpose (fastapi, sinatra, xslate, gin), all green.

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

- c92097b: Remove the legacy build pipeline — `bf build`, `barefoot.config.ts`, and every adapter's `createConfig`

  The last PR of the Vite migration (7a resolved `bf`'s project config from
  `vite.config.ts`; 7b made every scaffold emit `vite.config.ts`). All
  nineteen integrations run on `@barefootjs/vite`, and nothing depends on the
  second implementation any more — this deletes it.

  This is a **breaking** change, shipped as one release with the rest of the
  migration. It is bumped as a MINOR, not a major: BarefootJS is pre-1.0
  (0.30.x), where a minor is the breaking-change slot under semver's §4, and
  1.0 is a stability commitment this release does not make. Read the "Removed"
  and "Moved" sections below as the upgrade checklist regardless of the
  version digit that moves.

  ## Removed

  - **`bf build` and `bf build --watch`** — the CLI command, its arg parsing,
    and its `--help` listing are gone. Compile through `vite build` /
    `vite dev` via `@barefootjs/vite`'s `barefoot()` plugin instead.
  - **`packages/cli/src/lib/build.ts`** (2469 lines) and everything that
    existed only to serve it: `runtime-treeshake.ts`, `build-cache.ts`,
    `emit-ledger.ts`, `config-loader.ts`, `assets-ignore.ts`. `resolve-imports.ts`
    is the one file on the original removal list that turned out to still be
    load-bearing — see "What surfaced" below — it stays.
  - **`barefoot.config.ts`** as a config source. `bf`'s project-context
    resolution (`context.ts`) now reads `vite.config.ts` only; the
    `barefoot.config.ts` fallback branch added in 7a (for a transition period
    where both files could exist) is pruned along with the types
    (`BarefootBuildConfig`, `defineConfig`) that only served it. The 19
    `integrations/*/barefoot.config.ts` files — unused since 7b, kept only so
    this PR could delete them cleanly — are gone.
  - **Every adapter's `createConfig` factory and `./build` export subpath**
    (`@barefootjs/hono/build`, `@barefootjs/go-template/build`, and the
    blade/erb/jinja/mojolicious/rust/twig/xslate/client equivalents). Configure
    the Vite plugin directly instead: `import { barefoot } from
'@barefootjs/<adapter>/vite'` in `vite.config.ts`.
  - **`@barefootjs/hono/dev`** (`dev.tsx`) — dead since `dev-worker.ts`
    superseded it; imported only by its own test.
  - **`addScriptCollection`** (Hono's regex/paren-counting rewrite of
    compiled TS, forbidden by CLAUDE.md's parsing convention) — superseded by
    `scriptAssets` codegen (#2509).

  ## Moved

  - **`CSRAdapter`** moves from `@barefootjs/client/build` to
    `@barefootjs/client/csr-adapter` — the adapter class itself was never
    legacy-pipeline-specific (it's the `TemplateAdapter` every CSR
    `vite.config.ts` passes to `barefoot({ adapter: new CSRAdapter() })`);
    only `createConfig`, which lived in the same file, was.
  - **Go's type-combination helpers** (`combineGoTypes`, `deduplicateGoTypes`,
    `stripGoPackageHeader`) move from `@barefootjs/go-template/build` to a new
    internal `go-types.ts` — still wired into `components.go` generation via
    `@barefootjs/go-template/vite`'s `afterEmit` hook, unchanged behavior.

  ## What surfaced

  Latent dependencies on the "second implementation," found by deleting and
  following the breakage rather than guessing:

  - **`packages/cli/src/lib/resolve-imports.ts` looked build-only and wasn't.**
    `site/ui/build.ts` and `site/core/build.ts` — the component-registry and
    marketing/docs sites' own hand-rolled compiler-invocation scripts, which
    predate the Vite migration and were never in its scope — call
    `resolveRelativeImports` directly to inline sibling `.ts` helper modules
    into their compiled client JS. It stays, now genuinely used only by those
    two site scripts (`bf build` itself is gone).
  - **The same two site scripts also imported `hasUseClientDirective`,
    `discoverComponentFiles`, `generateHash` from the deleted `build.ts`, and
    `addScriptCollection` from the deleted Hono `build.ts`.** These four are
    pure text/text-discovery helpers with no other live caller post-migration
    — copied to a new `site/shared/lib/site-build-helpers.ts` rather than
    resurrected as shared CLI/adapter infrastructure.
  - **The BarefootJS benchmark app** (`benchmarks/apps/barefoot/`, gated into
    CI by `.github/workflows/benchmark.yml` on `packages/client/**` /
    `benchmarks/**` changes) spawned `bf build` directly against its own
    `barefoot.config.ts`. Migrated to a `vite.config.ts` mirroring
    `integrations/csr`'s own CSR setup; `build.ts` now shells out to `vite
build` instead.

  ## Verified

  - Full-repo `bun run build` and `bun scripts/smoke-publish.mjs` (packs every
    publishable tarball, scaffolds a project from them with no workspace
    refs, and runs the full `bf` CLI surface plus `npm run build` / `npm test`
    against it) green.
  - `gin` (Go), `hono` (JS/Cloudflare Workers), and `csr` built explicitly
    (`bun run build`, since not every `playwright.config.ts` builds for you)
    with their E2E suites green: `gin` 104/104, `hono` 105/105, `csr` 78/79
    (the one failure — `ToggleItem` ScopeID format — is pre-existing and
    unrelated to this PR, reproduced identically against the legacy build
    per the CSR migration's own changeset).
  - Per-package `bun test`: `cli` 729/729, `client` 625/625, `go-template`
    1545/1545 (19 skipped — needs `GOTOOLCHAIN=go1.25.6` in this sandbox,
    which ships go1.24.7 by default), `hono` 1322/1323 (one 5s-timeout flake
    under concurrent load, passes in isolation), `blade` 1281/1281, `jinja`
    1260/1260 (21 skipped). `erb`'s 57 failures are a pre-existing sandbox
    gap (`LANG`/`LC_ALL` unset → Ruby's JSON parser defaults to US-ASCII,
    rejecting multibyte fixtures) — not introduced by this PR.
    `mojolicious`/`rust`/`twig`/`xslate` build clean; not run to completion
    given the identical, low-risk shape of their edits (package.json export
    removal + an orphaned `build.ts` deletion with no test file referencing
    it in any of the four) and the consistent clean/environment-only-failure
    pattern across the seven packages that were run to completion.

- c29e8b5: Add `@barefootjs/xslate/vite`, a composed Vite plugin for Perl/Text::Xslate

  A new subpath exporting `barefoot` (named AND default, matching core's own
  `packages/vite/src/index.ts` shape, and this PR's other template-string
  adapters' naming, exactly):

  ```ts
  import { barefoot } from "@barefootjs/xslate/vite";

  export default defineConfig({
    base: "/integrations/xslate/client/",
    build: { outDir: "dist/client" },
    plugins: barefoot({
      components: ["../shared/components", "../shared/blog"],
      templates: "dist/templates",
    }),
  });
  ```

  No `adapter` option — this constructs `XslateAdapter` itself. Byte-for-byte
  the same shape as `@barefootjs/blade/vite`/`@barefootjs/jinja/vite`/
  `@barefootjs/erb/vite`/`@barefootjs/twig/vite`/`@barefootjs/mojolicious/
vite`: no `afterEmit`-driven type combination (`XslateAdapter.generate()`
  never produces a `types` section — `./build.ts`'s `createConfig` has no
  default `postBuild` either), no `adapterOptions` (`XslateAdapterOptions`'s
  two fields are dead once `scriptAssets` is always resolved), and `assets`
  ports over unchanged except the generated file is plain JSON
  (`dist/bf-assets.json`, gitignored, regenerated every build) — Perl reads
  it at request time, nothing to commit.

  Also carries the same fix the port needed to actually build: `@barefootjs/
xslate/src/adapter/expr/emitters.ts` has the identical TS-constructor-
  parameter-property shape — `XslateFilterEmitter`/`XslateTopLevelEmitter`'s
  constructors rewritten as plain field declarations + explicit assignment.

  Text::Xslate, Plack, and Starman were not preinstalled in this environment;
  installed via `cpanm --notest Text::Xslate Plack Starman JSON::PP` to get a
  real E2E run rather than an assumed one. That real run surfaced two
  pre-existing, unrelated bugs in `integrations/xslate/app.psgi` (a missing
  `root` seed on the `/blog` route's PostList, and a strict-arity Perl
  signature on the generic `render_component` helper's child renderer that
  crashed on the framework's real two-argument renderer contract — see that
  migration's own commit), never exercised before because `bun test` always
  skips Xslate rendering when Text::Xslate isn't installed.

  `integrations/xslate` moves onto this package's `/vite` in this PR. Its
  104-test Playwright E2E suite passes end-to-end against the migrated build,
  with both fixes applied.

### Patch Changes

- 09bf535: Accept a caller-resolved script URL list via `AdapterGenerateOptions.scriptAssets`

  Adapters computed their client-JS `<script>` URLs at codegen time from two
  adapter-construction options — `barefootJsPath` for the shared runtime and
  `clientJsBasePath + name + '.client.js'` for the component itself. That
  computation bakes in three assumptions a bundler-driven pipeline breaks: that
  the URLs are knowable before bundling (they are content-hashed after), that
  there are exactly two of them (a dev-server client script makes three, a
  server-only component zero), and that the runtime is a separately-registered
  script (as an ESM import of a shared chunk it is not registered at all).

  `scriptAssets` is an ordered list of fully-resolved absolute URLs, supplied
  per-generate, that each adapter emits as one module-script registration per
  entry in its own native form — `{{.Scripts.Register "…"}}` for Go templates,
  `<%- bf.register_script('…') -%>` for ERB, `@php($bf->register_script('…'))`
  for Blade, and so on. The caller owns all resolution.

  Precedence: `skipScriptRegistration` still wins unconditionally; then
  `scriptAssets` when present; then today's computed paths. `undefined` means
  "fall back to the legacy computation" and is distinct from `[]`, which means
  "this component needs no scripts at all".

  Purely additive — with `scriptAssets` unset every existing caller keeps
  byte-identical output, which the unchanged conformance-fixture corpus
  confirms.

- 5b05b4b: Fix `./vite` entry points crashing on Node versions without native TypeScript stripping

  Every adapter's `./vite` subpath (and `@barefootjs/vite`'s own `.` entry)
  pointed at `.ts` source, e.g. `{"types": "./src/vite.ts", "import":
"./src/vite.ts"}`. That copied the shape of `./build` — which is only ever
  loaded by `bf build` running under bun, a runtime that reads `.ts`
  natively — but Vite's own config loader is a different kind of consumer:
  it externalizes bare imports like `import { barefoot } from
'@barefootjs/hono/vite'` and lets **Node**, not bun, resolve and load them.
  This only ever worked in a container whose Node happens to have native
  type-stripping on by default (22.18+); on any older Node it fails with
  `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".ts"` the
  moment a downstream app's `vite.config.ts` does `import { barefoot } from
'@barefootjs/<adapter>/vite'`.

  Fix, per package:

  - Every `./vite` subpath (`@barefootjs/blade`, `@barefootjs/erb`,
    `@barefootjs/go-template`, `@barefootjs/hono`, `@barefootjs/jinja`,
    `@barefootjs/mojolicious`, `@barefootjs/rust`, `@barefootjs/twig`,
    `@barefootjs/xslate`) now SPLITS its two conditions instead of pointing
    both at the same file: `{"types": "./src/vite.ts", "import":
"./dist/vite.js"}`. TypeScript reads `types`, Node reads `import` — they
    never had to be the same file, and keeping `types` on real source means
    every consumer that only ever needed to _type-check_ against this entry
    (an adapter's own `build:types`, a downstream app's `tsc`) keeps doing so
    straight from source, with nothing built, exactly as before. Only the
    condition Node's ESM loader actually resolves (`import`) needs to be
    built JS. `publishConfig` is untouched — it already swapped both
    conditions to `dist` at pack time, which is correct: nothing outside
    this workspace should type-check against source.
  - `@barefootjs/vite`'s own `.` entry gets the same split (top-level `types`
    → `./src/index.ts`, `import` → `./dist/index.js`; `publishConfig` keeps
    swapping both to dist at pack time, restored to its original shape).
  - Each adapter's `build:js` now bundles `src/vite.ts` in its own `bun
build` invocation, separate from the `index.ts`/`adapter/index.ts`/
    `build.ts` invocation those subpaths keep sharing. The `./vite` build
    does NOT externalize `@barefootjs/jsx` / `@barefootjs/shared` — Node
    would otherwise hit the exact same `.ts`-extension failure one hop
    later, resolving `@barefootjs/jsx`'s own (still src-pointing, unchanged)
    `.` export. `@barefootjs/vite`'s own build drops the same two externals
    for the same reason. Both keep `typescript` external (a real npm
    package, already Node-loadable) to avoid bundling the whole TS compiler
    into every adapter's `./vite` output.
  - `--target node` on both of the above: bun's default bundle target is
    `browser`, which polyfills `node:fs/promises` et al. into browser stubs
    — silently turning every `readFile`/`writeFile`/`mkdir` call into
    `undefined` at runtime (`TypeError: readFile is not a function`) instead
    of failing to build. Only surfaces once something (Vite's config loader)
    actually calls the plugin's manifest-reading code, so it hid behind the
    same "nothing loads dist under Node" gap as the `.ts`-extension bug.
  - `@barefootjs/client`'s `./build` entry (already dist-only on both
    conditions, unchanged by this PR — its consumers always needed it
    built) had the identical latent runtime bug one level removed:
    `CSRAdapter` (`csr-adapter.ts`) imports `BaseAdapter` from
    `@barefootjs/jsx` as a real value, and `build:js` externalized it — so
    `integrations/csr`'s `vite.config.ts` (`import { CSRAdapter } from
'@barefootjs/client/build'`) hit the same crash one hop further down the
    chain. Fixed the same way: stop externalizing `@barefootjs/jsx`, add
    `--target node`.
  - Root `build` script keeps `@barefootjs/vite` as an explicit early build
    step, before the `@barefootjs/hono` / `@barefootjs/go-template` /
    `@barefootjs/mojolicious` trio and the rest of `--filter '*'`. This is
    NOT for type resolution (the `types`/`import` split above already
    decouples that from build order — a scoped `build:types` run, e.g. `cd
packages/blade && bun run build`, never needs `@barefootjs/vite` built).
    It's for the RUNTIME resolution real `vite build`/`vite dev` invocations
    need: `--filter '*'` does not reliably build `@barefootjs/vite` before
    workspace packages whose OWN build step actually executes a Vite config
    that imports it (`integrations/nethttp`, `integrations/chi`, and any
    other integration whose `build` script runs `vite build` for real, not
    just type-checks) — confirmed by dropping this step and watching a
    clean `bun run build` fail with `ERR_MODULE_NOT_FOUND` resolving
    `@barefootjs/vite/dist/index.js` from `adapter-go-template/dist/vite.js`
    partway through `--filter '*'`.
  - `packages/vite/tsconfig.json` gains `DOM`/`DOM.Iterable` lib entries
    (every sibling adapter tsconfig already had them) — still needed
    independent of the above: `packages/vite`'s OWN `build:types` walks real
    (non-type-only) imports from `@barefootjs/jsx`, whose `html-types.ts`
    needs DOM lib to resolve `HTMLButtonElement` and friends. Confirmed by
    reverting just this file and rebuilding — `tsgo` fails the same way
    whether or not the root build ordering or the `types`/`import` split are
    in place.

  **DX cost**: every one of these packages' `./vite` (or `@barefootjs/vite`'s
  `.`) entry now needs `bun run build` before `vite dev` / `vite build` can
  actually load and run it — the `import` condition was always meant to be a
  build artifact, this just stops it accidentally working off raw source.
  Type-checking (`tsc`/`tsgo` against the `types` condition) needs no build
  step at all, in any of these packages, scoped or full — that's the whole
  point of the split. Running an integration's `vite dev`/`vite build`
  without building workspace packages first fails the same
  `ERR_UNKNOWN_FILE_EXTENSION` / `ERR_MODULE_NOT_FOUND` way it always would
  have on a stricter Node; the fix removes the accidental "works because
  dist happens to already exist from an unrelated build" case rather than
  adding a new requirement.

  Backstop: `__tests__/vite-entry-node-loadable.test.ts` reads every
  workspace package's manifest and fails if any `./vite` (or
  `@barefootjs/vite`'s `.`) export's `import`/`default` condition — the ones
  Node's ESM loader itself resolves — points at raw `.ts` source. `types` is
  deliberately exempt (see above); a `.d.ts` declaration file is fine on
  either condition. A future adapter that copies the old fully-`.ts`-pointing
  shape, or that regresses `import` back onto source, fails loudly here
  instead of silently depending on a new-enough Node.

  - @barefootjs/shared@0.31.0

## 0.30.6

### Patch Changes

- 0d3ffaf: Fix a loop-scope resolution bug found by the #2482 audit. `elementAttrEmitter.emitSpread`'s local-const fallback resolved a bare spread identifier against `localConstants` with no loop-shadow check, so a `.map()` row like `<p {...attrs} />` spread the OUTER `const attrs = ...` instead of the per-row value. The fallback now consults the live `loopBoundNames` map and skips local-const resolution for a name currently bound by an enclosing loop, mirroring the Mojolicious adapter's existing guard (#2489).
- 307729e: Re-point render-divergence citations from the now-closed #2460 to its open per-adapter trackers (#2524/#2525)

  No behavior change — this only updates `renderDivergences` reason strings
  (published to `ui/compat.lock.json` and the docs compatibility matrix). The
  shared-layer defect these entries originally cited (#2460, an aliased
  destructured prop `{ n: count }` losing its rename) is now FIXED
  (b4f5075) for the shared compiler layer and the Hono reference adapter.
  The `aliased-destructured-prop` / `composite-row-child-aliased-prop`
  divergences remain live per-adapter:

  - The 7 template-string adapters (`blade`, `erb`, `jinja`, `mojolicious`,
    `rust`/minijinja, `twig`, `xslate`) still silently drop the rename in
    their emitted templates — tracked by #2524.
  - `go-template`'s generated Go fails `go run` outright (unknown Input
    struct field) — tracked by #2525.

  Each entry's docstring is rewritten to stop claiming Hono still emits the
  broken form (it doesn't) and to point at the correct open tracker.

  - @barefootjs/shared@0.30.6

## 0.30.5

### Patch Changes

- @barefootjs/shared@0.30.5

## 0.30.4

### Patch Changes

- 0e22502: Fix a `.map()` callback param that shares a boolean-typed or nullable-optional prop's name being misclassified in attribute position: the row's string value was routed through the boolean/nullable-optional lowering (rendering "true"/"false", or gaining a spurious null guard) instead of the row's own value. The five Twig-family adapters (twig, jinja, blade, xslate, rust/minijinja) gain a position-accurate, ref-counted `loopBoundNames` map — ported from the ERB/Mojolicious adapters, which already had the map but were missing the guard at these two call sites. All seven adapters now check loop-bound position before routing through the boolean/nullable-optional lowering (#2488).
  - @barefootjs/shared@0.30.4

## 0.30.2

### Patch Changes

- @barefootjs/shared@0.30.2

## 0.30.1

### Patch Changes

- ea054b9: Declare the render divergences found by probing the #2482 loop-scope audit's unguarded name-resolution sites: the Twig-family boolean-prop misroute for loop params (#2488) and the `emitSpread` local-const shadow (#2489); ERB's symbol-vs-string dynamic row-key lookup (#2491); and Go's condition-position destructured bindings (#2486), nested-loop `inLoop` clobber (#2487), row-spread attribute-name mangling (#2490), dynamic row-key lookup (#2491), and JS-computed initializer seeding (#2492). Each entry carries its issue URL and graduates when the fix lands.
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

  - @barefootjs/shared@0.30.1

## 0.30.0

### Patch Changes

- d95eb19: Fix scope id derivation for a child component nested inside a dynamic loop row

  A component nested below a loop row root (e.g. `<li><Badge/></li>` inside
  `{rows().map(row => <li>…</li>)}`) now derives its `bf-s` scope id from
  `<parentScope>_<slot>`, matching the Hono reference, instead of getting a
  freshly randomized `Name_<id>` on every other adapter and on CSR. A row-root
  component (`{rows().map(row => <Row/>)}`) is unaffected — it keeps its own
  randomized id.

  The fix is IR-driven: a new `IRComponent.loopItemRoot` flag (set once, in the
  loop-IR builder, only on a DIRECT loop-body member) backs a single shared
  predicate, `derivesScopeFromSlot()`, that every backend now consults instead
  of a mutable "am I inside a loop" flag that couldn't distinguish a row root
  from a component nested below it. Hono's own `renderComponent` branch
  selector is refactored onto the same IR flag, so the policy is expressed once
  rather than approximated per adapter.

  On the client runtime, `createComponent`/`materializeComponent` now derives a
  slotted component's own scope id from its mount slot. (A companion fix in
  `renderChild` — pushing that derived scope while its template evaluates, so a
  THIRD composition level derives its own scope instead of collapsing onto the
  second — was tried but reverted: it collided with `comment: true` wrapper
  transparency, e.g. a `renderNode`-style callback prop, whenever the wrapped
  component's own first slot id coincides with the wrapper's slot number.
  `grandchild-composition` stays a known limitation.)

  Since a slotted child was previously unreachable by the primary
  `(bf-h, bf-m)` SSR-scope lookup on every non-Hono adapter, this also fixes a
  latent SSR-hydration bug: such a child was silently never initialized on the
  client.

  Graduates the `composite-row-child-component` conformance fixture (still
  skipped on Go — that adapter's divergence is a different failure, tracked in
  #2445) and the `composite-row-child-component` CSR conformance skip.

  Fixes https://github.com/piconic-ai/barefootjs/issues/2444.

- 07aecae: Declare render divergences for three new correct-output conformance fixtures (#2460, #2464, #2465)

  No behavior change — this adds `renderDivergences` entries (published to
  `ui/compat.lock.json` and the docs compatibility matrix) for gaps found in the
  onboarding TSX-fidelity exploration (PR #2461), all of which live in the shared
  compiler layer and affect every adapter including the Hono reference:

  - `aliased-destructured-prop` (#2460): an aliased destructured prop
    (`{ n: count }`) loses its rename — template vars, `ssrDefaults`, and the
    props bridge key off the local name (on Go, the caller-side Input struct
    literal fails `go run` outright with `unknown field N`).
  - `select-value-ssr` (#2464): controlled `<select>` SSRs an invalid `value`
    attribute instead of `selected` on the matching option.
  - `textarea-value-ssr` (#2465): controlled `<textarea>` SSRs a `value`
    attribute instead of element content.

  Each entry documents its graduation path: fix the shared emission, regenerate
  the fixture's `expectedHtml` from the fixed reference, delete the entry.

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

- 8569610: Lower a `.map()` callback preamble's value declarations to per-row template locals (#2447)

  A block-body `.map()` whose preamble computes a value used in the row —

  ```tsx
  {
    rows().map((row) => {
      const cls = row.done ? "done" : "open";
      return (
        <li key={row.id} class={cls}>
          {row.label}
        </li>
      );
    });
  }
  ```

  — carried that preamble only as JS text, which a template language cannot
  execute. Every DSL adapter emitted the row anyway, reading a name it never
  assigned: ERB read `v[:cls]` (an unseeded vars-Hash key), Go read `$.Cls` (a
  parent-struct field, the same hoisted-to-parent defect class as #2445), and
  Blade / Twig / Jinja / minijinja / Kolon / Mojo each read a bare undefined
  local. All eight rendered `class=""`, with no diagnostic. Hono and CSR were
  correct throughout, so the divergence only showed up against a real DSL
  runtime.

  Fixed by giving the preamble a second, backend-neutral carrier:
  `MapCallbackPreamble.declarations`, one `{ name, valueParsed }` per
  declaration. Each adapter emits it as a per-row local in its own syntax
  (`{% set %}`, `@php()`, `<%- … -%>`, `: my $x = …;`, `{{$x := …}}`) through the
  same `ParsedExpr` door it already uses for the loop array, the filter
  predicate, and the sort comparator — no new expression path, and no
  per-adapter interpretation of the JS text. Declarations render in source
  order, so a later initializer sees an earlier local; on a
  `.filter(p).map(cb)` chain they render inside the filter guard, matching JS
  evaluation order. The declared names are registered as loop-bound, so a
  same-named module const can't inline over the local the loop just declared.

  Lowering is all-or-nothing. A preamble is an order-dependent statement
  sequence, so carrying its declarable prefix and dropping the rest would put
  the missing statement's effect nowhere — the same silent divergence in a new
  disguise. One statement that is not a value declaration (an assignment, an
  imperative loop, a destructuring binding, an initializer outside the
  expression subset) therefore refuses on a DSL target with `BF021` and the
  `/* @client */` escape, alongside the existing filter / sort / array-builder /
  flatMap gates. A JS runtime keeps running any preamble verbatim.

  Two behaviour changes fall out of this:

  - **`map-preamble-branch-body` now renders on every adapter.** Its `BF021`
    pins are removed from all eight DSL adapters. They existed on the premise
    that a loop-local cannot be carried into a conditional branch template; that
    stopped being true once a value preamble lowers, because the if/else fold
    puts the conditional _inside_ the loop body, where the local is in scope in
    both arms. The refusal now keys off whether the preamble is declarable, not
    whether the body branches.
  - **A non-declarable preamble that used to compile is now a build error on DSL
    targets.** It previously produced a template that read unassigned names, so
    the change is from silently-wrong output to a diagnostic with a documented
    escape.

  The `loop-preamble-attr-value` fixture's render divergences are graduated
  (deleted from all eight `render-divergences.ts` files). Both fixtures now pass
  on all nine adapters and CSR conformance.

  Unchanged and tracked separately: an attribute whose value comes from a
  preamble local is still not classified as reactive on the client, so it is
  interpolated into the row template and not rewritten on a same-key item
  update. That is a client-side classification question, pinned as the current
  contract in `packages/client/__tests__/runtime/lazy-row-preamble.test.ts`.

  - @barefootjs/shared@0.30.0

## 0.29.0

### Patch Changes

- f96d0af: Declare the composite-loop-row nested-child render divergence

  A new conformance fixture (`composite-row-child-component`) covers a shape the
  corpus had no coverage for: a signal-driven `.map()` whose row root is a plain
  element and whose subtree contains a child component. Every one of these
  adapters diverges from the Hono reference on it, so each declares the
  divergence in its exported `renderDivergences`.

  No adapter behaviour changes — the divergences pre-date the fixture, which is
  why they had gone unrecorded. What changes is the published declaration, and
  with it the compatibility-matrix page, which now reports the gap instead of
  implying parity.

  Seven of the eight (blade, erb, jinja, mojolicious, rust, twig, xslate) share
  one cause: the nested child renders through the runtime's `render_child`, which
  mints its own `Badge_<random>` scope id instead of deriving the parent-scope +
  mount-slot id (`<parent>_s0`) Hono emits. Content is correct; only `bf-s`
  diverges. Tracked in
  https://github.com/piconic-ai/barefootjs/issues/2444.

  Go is a different, worse failure: one hoisted child-props field is built on the
  parent outside the loop with no per-row data and passed for every row, so every
  row renders the child with zero-value props. Tracked in
  https://github.com/piconic-ai/barefootjs/issues/2445.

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

- 87d5508: Adapter-gate the Phase-1 `BF021` refusal for off-subset `filter` predicates and `sort` comparators (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  An off-catalogue `filter` predicate or `sort` comparator (`typeof`, a function call, a nested higher-order method, …) previously raised `BF021` in Phase 1 — before any adapter was consulted — rejecting the code for every target, including JS runtimes whose template engine could run the callback verbatim. The refusal is now adapter-conditional via a new `acceptsCallbackBody` capability on `TemplateAdapter`:

  - JS-runtime adapters (`JsxAdapter` — Hono, CSR) accept any `filter`/`sort` callback body and run it as written.
  - DSL adapters keep the `BF021` refusal and the explicit `/* @client */` escape to defer the shape to client-only rendering.

  SSR/CSR parity is unchanged: per-backend fidelity means per-backend SSR coverage, with the browser as the common fully-faithful floor. Each DSL adapter declares the expected diagnostic for the new `filter-typeof-predicate` conformance fixture via its `conformancePins`.

- 30a5cfb: Fold `.map()` bodies with a leading `const`/`let` preamble, adapter-gated (callback-body fidelity, Stage 2 of `spec/callback-fidelity.md`).

  A `.map()` callback body with a leading `const` before an if/else-if chain or `switch` (`{ const label = fmt(it); if (it.on) return <b/>; return <span/> }`) now folds into a nested `IRConditional` with the declarations emitted once per iteration, so the local is in scope in every branch. Because a DSL backend can't carry a loop-local into a conditional branch template, the fold is adapter-gated like the off-subset filter/sort predicates: a JS-runtime adapter (Hono, CSR) folds and runs it, while a DSL adapter refuses with `BF021` + the `/* @client */` escape rather than rendering the local `undefined` (a silent divergence). Covered by the `map-preamble-branch-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the `map-multi-return-body` compiler-unit test (fold / refuse / `@client`-escape). A branch-local `const` (inside a branch block or case) and statement-level imperative nested loops remain unfolded — the latter is Stage 3's verbatim-JS territory.

- 06dc399: Close the latent `.fill()` gap and correct stale `reduce` documentation (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  `Array.prototype.fill(value)` had no template lowering on any DSL adapter but was reported "supported" by `isSupported`, so the DSL adapters emitted a raw `.fill(...)` method call with no build diagnostic — a silent footgun that only surfaced as a crash at template-render time. `fill` is now in the `UNSUPPORTED_METHODS` gate, so a DSL build fails loudly with BF101 and points at the `/* @client */` escape; a JS-runtime adapter (Hono, CSR) still runs it verbatim, since those skip `isSupported`. Covered by the `fill-unsupported` conformance fixture (JS-runtime faithful / DSL-diagnostic, pinned BF101 on every DSL adapter).

  Also corrects two stale comments in `expression-parser.ts` (the claim that `find`/`some`/`every`/… are "intercepted as `higher-order` IR", and that `reduce` folds into a structured `ReduceOp` before the gate — neither is true; both flow through the runtime evaluator as a generic `call`) and removes the dead, never-referenced `ReduceMethod` type from `parsed-expr-emitter.ts`.

- dd098fa: Render arbitrary array-builder `.map()` bodies verbatim on JS-runtime adapters (callback-body fidelity, Stage 3 / D4 + D5 of `spec/callback-fidelity.md`).

  A `.map()` callback that constructs JSX in a statement before its `return` — the imperative array-builder `{ const out = []; for (const c of r.cells) out.push(<td>{c}</td>); return <tr key={r.id}>{out}</tr> }` — previously refused on every backend (it would otherwise leak raw JSX into the plain-JS bundle). On a JS-runtime adapter it now renders verbatim: each JSX leaf lowers to a template-literal HTML string (reusing the flatMap-callback fragment mechanism), the imperative control flow runs as-is, and the `{out}` element-array child is joined into the row so SSR, hydration, and CSR all render identical markup. The loop key is hoisted (D5): it is derived from the raw item and evaluated before the body runs, so a key that reads a preamble-computed local is refused rather than compiled to an unbound `keyFn`. A leaf that carries an event handler, a component, a nested loop, a reactive expression, or a spread is refused loudly (no silent divergence). A DSL adapter refuses the whole shape with `BF021` + the `/* @client */` escape (which renders the loop client-only, where the browser runs the same verbatim body). Covered by the `map-array-builder-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the rewritten `map-arbitrary-body` compiler-unit test (verbatim lowering, `{out}` join, keyFn hoist, key-derivability and leaf-scope refusals). Also fixes a latent bug where `TestAdapter.renderLoop` dropped the `.map()` preamble entirely.

- 5b65cf2: Lock the per-backend fidelity split for off-subset `.find()` / `.some()` / `.every()` predicates (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  These search/predicate methods already render verbatim on JS-runtime adapters (Hono, CSR) and refuse with BF101 + the `/* @client */` escape on DSL adapters — the split existed but had no conformance coverage. Adds `find-typeof-predicate`, `some-typeof-predicate`, and `every-typeof-predicate` fixtures (a `typeof` guard the evaluator can't lower) and pins each BF101 on all eight DSL adapters, so a regression that either silently mis-lowered them on a DSL backend or refused them on a JS runtime is caught.

- a855122: Lock the per-backend fidelity split for off-subset `.reduce()` / `.reduceRight()` reducers and `.flatMap()` projections (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  These fold/projection methods already run verbatim on JS-runtime adapters (Hono, CSR) and refuse with BF101 + the `/* @client */` escape on DSL adapters — the split existed but had no conformance coverage. Adds `reduce-typeof-body`, `reduce-right-typeof-body`, and `flatmap-typeof-projection` fixtures (a `typeof` guard the evaluator can't lower) and pins each BF101 on all eight DSL adapters, so a regression that either silently mis-lowered them on a DSL backend or refused them on a JS runtime is caught. Completes Stage 1's callback-method coverage.

  - @barefootjs/shared@0.26.3

## 0.26.2

### Patch Changes

- @barefootjs/shared@0.26.2

## 0.26.1

### Patch Changes

- @barefootjs/shared@0.26.1

## 0.26.0

### Minor Changes

- cc54226: Dynamic `dangerouslySetInnerHTML={{ __html: expr }}` now lowers on every template adapter (#2319, successor to #2215). A prop-/signal-derived `__html` value is serialized by the adapter and emitted through that language's runtime raw-output sink — Blade `{!! !!}`, ERB unescaped `<%= %>`, Go `template.HTML` via the new `bf_raw_html` helper, Jinja/MiniJinja `| safe`, Twig `| raw`, Mojolicious `<%== %>`, Xslate `mark_raw` — instead of refusing with BF101. The value is evaluated at request time and never spliced into template source, so no template-metacharacter guard applies, matching React's "dangerously = the caller owns the value's safety" contract and the existing Hono/CSR behavior. The compile-time string-literal case (#2207) is unchanged; a value that is not a `{ __html: … }` object literal still refuses with BF101.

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

- 0034de7: Repoint conformance-pin tracking URLs at open successor issues (#2319, #2320, #2321) — the previous trackers (#2215, #2038, #2087) are closed. Metadata only: no diagnostic codes, severities, or refusal behavior change.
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

- f89ddfb: Fix #2305: the Xslate and Mojolicious CPAN dists declared `requires
'BarefootJS'` without a version floor (Xslate) or with a stale one
  (Mojolicious, 0.15.0), so CPAN testers with an older BarefootJS runtime
  failed at render time with `Can't locate object method "scope_comment_end"`
  (added in 0.21.0). Both cpanfiles now require BarefootJS 0.21.0, and
  `scripts/sync-perl-versions.ts` bumps the floor to the dist's own version on
  every release — the Perl dists ship from one fixed changeset group, so the
  same-version floor always exists on CPAN and the declaration can never fall
  behind the runtime methods that generated templates call.
  - @barefootjs/shared@0.21.1

## 0.21.0

### Patch Changes

- 1b782c2: Extend #2274 (Date as the first catalogued rich type) into the oracle
  conformance harness: a `Date`-typed prop can now be a data-point value,
  rendered through every backend and compared live against the JS reference.

  - The adapter test-render prop-bakers transport a `Date` prop as its
    ISO-8601 string, which each backend's shipped `date` runtime helper
    parses — source-literal emitters (Go, Python/Jinja, Perl/Xslate+Mojo)
    gain an explicit `Date` branch; the JSON-payload serializers (Rust's
    `encodeSpecials`, and Ruby/PHP which stringify props directly) carry the
    ISO string through `Date.prototype.toJSON`.
  - `assertJsonDomain` admits the catalogued `Date` type (a real instance, or
    the `{ $date: ISO }` envelope the generated catalogue uses so a `Date`
    survives the committed JSON artifact); the data-point runner materializes
    the envelope back into a `Date` before both render legs, and the
    type-derived adversarial catalogue synthesizes the epoch / pre-1970 /
    leap-day / four-digit-year grid for any `Date`-typed prop.
  - New `date-catalogued` fixture with data points covering `toISOString()`
    and `getUTCFullYear()`.

- ea50cdc: Fix #2289: a fragment-rooted child component (`'use client'` component returning `<>…</>`) now hydrates with its parent's live props — callbacks and reactive getters included — instead of silently losing every function-valued prop.

  - `@barefootjs/client`: `$c` / `findSsrScopeBySlotIn` gain a comment-scope fallback (`findCommentChildScope`) that resolves a child declared by a `<!--bf-scope:<parentId>_<slotId>|h=…|m=…-->` marker, registers its proxy element, and hands it to `initChild` — so the child's init runs with the parent's real prop object rather than never running at all (the props JSON in the marker only ever carried the JSON-safe subset). `getCommentScopeBoundary` now honours a paired `<!--bf-/scope:<scopeId>-->` end marker so a fragment scope's queries stop at its real last root instead of leaking onto later parent-owned siblings (the reported misattached-aria symptom); HTML without the end marker falls back to the old heuristic.
  - `@barefootjs/shared`: new `BF_SCOPE_COMMENT_END_PREFIX` constant.
  - `@barefootjs/hono`, `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/twig`, `@barefootjs/xslate`, `@barefootjs/mojolicious`, `@barefootjs/blade`, `@barefootjs/rust`, `@barefootjs/php`, `@barefootjs/perl`: fragment-rooted templates emit the paired `bf-/scope` end marker after the fragment's last root.
  - `@barefootjs/router`: region diffing normalizes the new end marker's volatile scope id.

- Updated dependencies [ea50cdc]
  - @barefootjs/shared@0.21.0

## 0.20.0

### Patch Changes

- 35945c6: Fix #2273: refuse a method call on a prop typed as a built-in host rich type (`Date`, `Map`, `Set`, `URL`, …) with no catalogued lowering, instead of silently transliterating it into template syntax that dies at request time.

  `Date` props (and the other host rich types) previously lowered as an opaque passthrough: `createdAt.toISOString()` compiled cleanly and rendered correctly on Hono/CSR, but on the SSR text-template adapters transliterated verbatim into the target syntax (a Go template method-value panic, a Jinja `AttributeError`, …) — a failure only visible once someone actually rendered the page. `checkRichTypeMethodCalls` (`packages/jsx/src/rich-type-refusal.ts`) closes that gap at compile time: it walks every expression position the compiler already lowers into a template and refuses with BF021 as soon as a call's receiver is provably a host rich type (`Date`, `Map`, `Set`, `WeakMap`, `WeakSet`, `URL`, `URLSearchParams`, `RegExp`, `Promise`, `Error`, `Symbol`, `BigInt`, `Function`) with no catalogued lowering. Verified against the full 2500+-unit `packages/jsx` suite and the `ui/components` corpus with zero false positives — the refusal only fires when `rich-type-evidence.ts`'s type resolution can _prove_ the receiver's type from `propsType`/`typeDefinitions`; any receiver it can't prove a type for (signal getter results, untyped/generic receivers, computed access, …) is silently allowed through, matching the existing BF021 filter/sort-comparator refusal's conservative-by-construction design.

  Two exemptions keep the escape hatches intact:

  - `/* @client */` opts the expression out of SSR lowering, same as every other BF021 shape.
  - A call a registered lowering plugin claims (`lowering-registry.ts`, #2057) is exempt — cataloguing an individual rich-type API (e.g. `Date.prototype.toISOString`) is a plugin's job, not a change to this refusal. That catalogue is tracked separately as #2274.

  All nine adapters' `conformance-pins.ts` now pin the new `date-method-uncatalogued` fixture to `{ code: 'BF021', severity: 'error' }` — including Hono, since the refusal runs ahead of `adapter.generate()` and applies even to adapters whose own runtime could otherwise evaluate the call.

- 39a82a9: Fix #2272: graduate the remaining catalogue pins on Blade, Twig, Xslate, and Mojolicious.

  - **#2260** (controlled/derived boolean SSR seeds) — Blade and Twig (PHP) and Xslate and Mojolicious (Perl, via the shared `BarefootJS.pm` runtime) already picked up the shared-layer `freeIdentifiers()` fix from the original #2260 landing; their `toggle`/`switch`/`checkbox` `skipDataPoints` pins were simply never removed. Verified against real conformance runs — no code changes needed for this part.
  - **#2261** (dynamic style value sanitization) — Xslate's `style-object-dynamic` pin was likewise a leftover: the adapter and shared Perl runtime were already fixed when #2261 landed across all 8 adapters, but this one pin was missed.
  - **#2262** (`.flat(dynamicDepth)` stringification) — Mojolicious's `.join()` lowering called Perl's native `join()` builtin directly on the dereferenced array, bypassing the shared runtime's `join` method entirely; a nested-array element (e.g. `.flat(0)`'s shallow copy) stringified to its Perl memory address (`ARRAY(0x...)`) instead of JS's recursive comma-join. Now routes through `bf->join(...)`, matching Xslate's existing `$bf.join(...)` routing. The shared Perl runtime's own `string()`/`join()` methods also gained the same recursive-array-stringification fix Go/ERB already had (`.flat`'s shallow copy stringified via `Array.prototype.toString`'s `join(',')` semantics, applied recursively), since neither previously handled a nested ARRAY-ref element at all.

  Removes every remaining `toggle:gen:pressed:true` / `switch:gen:checked:true` / `checkbox:gen:checked:true` / `style-object-dynamic:gen:color:markup` / `array-flat-dynamic-depth:gen:depth:zero` / `array-flat-dynamic-depth:gen:depth:negative` pin across the four adapters — all four `skipDataPoints` sets are now empty.

  - @barefootjs/shared@0.20.0

## 0.19.1

### Patch Changes

- 1c2b116: Fix #2255: `.length` on a string now counts UTF-16 code units, matching JS `String.prototype.length`, on all 8 template adapters — previously each backend counted either bytes (Go's native `len`) or Unicode codepoints (every other backend's native string-length primitive), both of which diverge from JS for an astral-plane character (a surrogate pair in UTF-16, e.g. '👍' — length 2 in JS, 1 under codepoint-counting).

  - Go: new `Length`/`bf_length` runtime helper (`bf.go`), used by the `.length` member lowering's generic (non-array, non-loop-slice) fallback. The array-only specialized `.length` shapes (filter-result count, memo-backed loop slice count) are unaffected and stay on native `len`.
  - ERB: the `.length` lowering now routes through the shared `bf.length` runtime helper (previously called Ruby's native `.length` directly) so both call sites share one UTF-16-aware implementation.
  - Jinja/Rust/Twig/Blade/Xslate/Mojolicious: fixed in place in each backend's shared `bf.length` runtime function (already the uniform `.length` dispatch point on 5 of the 6); Mojolicious additionally had a second `.length` lowering (a string-receiver fast path emitting Perl's native `length()` directly) now routed through the shared `bf->length` helper too.

  All fixes implement the same UTF-16 code-unit count: iterate codepoints, count 1 for a Basic-Multilingual-Plane codepoint and 2 for an astral one (U+10000-U+10FFFF).

  Out of scope: the separate `ParsedExpr` Evaluator subsystem (used for `.sort()`/`.filter()`/`.reduce()` callback bodies) has its own `.length` implementation with a documented, deliberate astral-plane divergence (`spec/compiler.md`, "byte-isomorphic between backends" contract) — unrelated to and unaffected by this fix.

  Removes the `string-length-text:multibyte` (Go only) and `string-length-text:astral` (all 8 backends) `skipDataPoints` pins.

- cff038f: Fix #2261: dynamic `style={{ … }}` object-literal values that could break out of a CSS declaration now match Hono's oracle behavior — the unsafe `key:value` pair is dropped entirely — instead of being kept (merely HTML-escaped) as every non-Hono adapter previously did.

  Hono's own `hasUnsafeStyleValue` guard (`hono/jsx/utils.ts`) is a hand-rolled structural scan for characters that could escape a CSS declaration (unbalanced quotes/brackets, bare `;`/`{`/`}`, unterminated comments) — NOT real CSSOM property validation. It is the contract every adapter's SSR output must match byte-for-byte.

  Each adapter gains a single `style_object`/`bf_style_object`/`StyleObjectToCSS` runtime helper (ported byte-for-byte from Hono's scan) that builds the whole CSS string at once: unsafe pairs are omitted, safe values are still HTML-escaped afterward (a structurally "safe" value can still carry a literal `"`/`'`/`&`). `tryLowerStyleObject` in each adapter now emits a single call to this helper instead of per-pair string interpolation.

  - Go: `hasUnsafeStyleValue` + `StyleObjectToCSS` in `bf.go`, registered as `bf_style_object`.
  - ERB/Rust/Jinja/Twig/Blade/Xslate/Mojolicious: analogous `style_object` runtime methods (Rust and PHP and Perl runtimes are each shared across two adapters — minijinja, Twig+Blade, and Xslate+Mojolicious respectively).

  Removes the `style-object-dynamic:gen:color:markup` `skipDataPoints` pin from all eight adapters' conformance tests.

  - @barefootjs/shared@0.19.1

## 0.19.0

### Patch Changes

- 2246d40: Destructured optional props keep their TypeInfo and optional flag (#2259). `{ size }: { size?: number }` now resolves in `propsParams` exactly like the props-object style: primitive members carry their concrete type, every member carries `optional` derived from the type's `?` (or a destructure default), and generated export signatures render the `?` again. The client JS no longer synthesizes a zero default when extracting a defaultless optional prop — the binding stays `undefined` when absent, matching JS destructuring semantics and the SSR seed.

  The Go adapter additionally recognises the destructured `x ?? <literal>` signal seed (matched structurally on the signal's `ParsedExpr`), so the #2248/#2252 hoisted-fallback/nillable machinery now fires for destructured components instead of seeding the signal with a literal zero, and an optional no-default scalar consumed as a bare omittable attribute (`rows={rows}`) takes the same `interface{}` flip so the `{{if ne .X nil}}` omission guard keeps firing now that the field would otherwise resolve concrete.

  The dynamic-template adapters (ERB / Jinja / Mojolicious / Rust / Twig / Blade / Xslate) widen `collectNullableOptionalProps` to declared-optional primitives, keeping Hono-style attribute omission for optional props that previously arrived untyped — this also extends the omission guard to props-object-style optional primitives, matching the reference render.

  Known output change on Go: a destructured optional scalar consumed as a bare TEXT expression now renders its zero value when absent (the pre-existing props-object behavior) instead of empty — tracked as #2267.

  - @barefootjs/shared@0.19.0

## 0.18.7

### Patch Changes

- 2243ad8: Fix #2221: every Twig-family adapter's `_resolveLiteralConst` (Mojolicious: `resolveLiteralConst`) is a flat name lookup against `ir.metadata.localConstants` with no notion of AST scope — it inlined an outer same-file const's literal value even at an occurrence that is actually an enclosing `.map()`/`.filter()` loop callback's own (shadowing) parameter of the same name, so every iteration rendered the same hard-coded literal instead of the per-item value. Twig, Jinja, Blade, Xslate, and Rust (minijinja) are guarded with the same coarse `collectLoopBoundNames` exclusion #2212 already established for `collectStringValueNames`: a name any loop binds anywhere in the component never inlines, falling back to the bare identifier — coarse (a genuinely non-shadowed same-named const elsewhere in the component also stops inlining) but safe.

  Mojolicious's own `resolveLiteralConst` / `resolveStaticRecordLiteral` were already immune — they consult a _live_, ref-counted `loopBoundNames` map that `renderLoop` populates/depopulates as it descends/ascends into each loop body (#1749), which is scope-precise rather than coarse, so no change was needed there. The actual gap found in that adapter was a sibling call site: `emitSpread`'s bare-identifier local-const resolution (`{...attrs}` forwarding a function-scope conditional-object const's hashref, #checkbox/icon) read `localConstants` directly with no loop-shadowing guard at all. Fixed with the same `loopBoundNames` guard as its neighboring call sites.

  Not fixed here (reported, tracked separately): a `key={name}` (or any bare-identifier JSX attribute value) shadowed by an enclosing loop param of the same name is folded to the OUTER const's literal at IR-generation time (`tryResolveIdentifierAsTemplateLiteral` → `findLocalConst` in `packages/jsx/src/jsx-to-ir.ts`), before any adapter runs — this affects every adapter, including Hono's native JSX re-emission, and needs a shared-compiler fix rather than a per-adapter guard. The Go template adapter has its own independent instance of this issue's bug class in `convertExpressionToGo`'s bare-identifier fast path (`packages/adapter-go-template/src/adapter/go-template-adapter.ts`), which lacks the loop-shadowing guards its sibling `resolveModuleStringConst`/`resolveModuleNumericConst` already have. The Twig-family's `_resolveStaticRecordLiteral` / `lookupStaticRecordLiteral` (module-scope object-literal consts, e.g. `variantClasses.ghost`) have the identical unguarded flat-lookup hazard when the object name itself is loop-bound (confirmed reproducible on Twig). None of these are fixed in this patch.

- dfbd8de: Fix #2237: every Twig-family adapter's `_resolveStaticRecordLiteral` (`IDENT.key` lookup on a module-scope object-literal const, e.g. `variantClasses.ghost` — #1896/#1897) is a flat name lookup on `objectName` against `ir.metadata.localConstants` with no notion of AST scope — the record-literal sibling of #2221's `_resolveLiteralConst` bug. It inlined an outer same-file const's member value even at an occurrence that is actually an enclosing `.map()`/`.filter()` loop callback's own (shadowing) parameter of the same name, so every iteration rendered the same hard-coded literal instead of the per-item value. Twig, Jinja, Blade, Xslate, and Rust (minijinja) are guarded with the same coarse `staticLoopSourceBoundNames` exclusion #2221 already established for `_resolveLiteralConst`: an object name any loop binds anywhere in the component never inlines its member lookups, falling back to the bare member expression — coarse (a genuinely non-shadowed same-named const elsewhere in the component also stops inlining) but safe.

  Mojolicious's `resolveStaticRecordLiteral` was already immune — flagged as such in the #2221 sweep and confirmed here with a compile repro plus a regression pin (no code change needed): it consults the same _live_, ref-counted `loopBoundNames` map that `resolveLiteralConst` and `renderLoop` already use (#1749), which is scope-precise rather than coarse, so a name loop-bound only inside one loop still inlines its member lookup correctly outside it.

- 1cab45b: Fix #2209: the conformance test harness (`test-render.ts`, not any build/compile path) can now seed a signal initializer or prop default whose source is a compound expression over `props` — e.g. `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))` — instead of only recognizing a small fixed catalogue of regex-matched shapes (`props.x`, `props.x ?? default`, a bare literal).

  `@barefootjs/jsx` adds `evaluateSignalInit`/`tryEvaluateSignalInit` (`signal-init-eval.ts`), a test-harness-only sandboxed real-JS evaluator (`new Function`, with a blocked-globals allowlist and a JSON-shaped-value transport check) that replaces 7 near-duplicate regex-based evaluators previously copy-pasted across each template-string adapter's `test-render.ts`. Every prior recognized shape still works identically; the compound `.map()`/spread shape (and any future shape over `props` + literals) now resolves correctly instead of silently seeding `null`/unset.

  Go template additionally replicates, in its generated test-harness render program, the documented "the route handler populates a signal-backed loop-body child-component slice at request time" contract (`buildDynamicChildLoopSeeding`) — the constructor already seeded the loop's datum slice correctly; only the child-component Props slice the template ranges over had no harness-side population path.

  `todo-app` / `todo-app-ssr` graduate out of `render-divergences.ts` on all 8 adapters and now render byte-correct against the Hono reference.

- 752ee52: Fix #2208: a `.map()` loop source that is a fully-static array/object literal — either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a function-scope local `const` with no prop/signal/function-call dependency in its initializer — no longer refuses with BF101 on any of the 8 non-Hono template adapters.

  `@barefootjs/jsx` adds `evaluateStaticLiteral`/`resolveStaticLoopSource` (`static-literal.ts`), a shared compile-time evaluator for a `ParsedExpr` that resolves to a fully compile-time-known JS value. The 7 template-string adapters (Jinja, minijinja/Rust, Twig, Blade, ERB, Mojolicious, Xslate) each serialize the resolved value into their own native array/object literal syntax and inline it directly in the loop header, the same way a module-scope const's value is already seeded. A runtime-computed local (`Object.entries(props.tags).filter(...)`, #2069) is unaffected and still refuses.

  Go template additionally bakes each item's child-component props and `data-key` directly into the generated `New<Name>Props` constructor when the loop body is a single child component with a plain-value prop set (`analyzeBakeableStaticChildLoop`), since Go's `{{range .ListItems}}` template already exists for that shape and only needed the constructor data. A plain-element loop body (no child component) is out of scope for this fix on Go — see the follow-up issue for that narrower gap.

  - @barefootjs/shared@0.18.7

## 0.18.6

### Patch Changes

- 4144cb2: Lower `dangerouslySetInnerHTML={{ __html: '...' }}` on the 8 non-Hono template adapters (blade, erb, go-template, jinja, minijinja, mojolicious, twig, xslate) when `__html` is a compile-time string literal — previously this refused with `BF101` on every template adapter (Hono/CSR already rendered it correctly). The literal is spliced directly into the adapter's own template source as trusted text, guarded per-adapter against that language's own template metacharacters (`{{`/`{%`/`{#` for Go/Jinja/minijinja/Twig, `<%` for ERB/Mojolicious, `{{`/`{!!`/`<?`/`@directive` for Blade, `<:` for Xslate) so a literal containing one of those sequences refuses loudly instead of being silently reinterpreted as a live template construct. A dynamic (non-literal — signal, prop, template literal with substitutions, local `const`) `__html` value still refuses with a purpose-built `BF101` on all 8 template adapters; Hono/CSR continue to support it. Recognition, static-literal extraction, and the per-adapter metachar guards all live in one shared module (`packages/jsx/src/adapters/dangerous-inner-html.ts`) so the injection-safety-relevant policy is defined in exactly one place. Dynamic-value support on template adapters is tracked separately: https://github.com/piconic-ai/barefootjs/issues/2215.
- 20a3d27: Resolve a bare-identifier callback passed to a value-position higher-order array method (`tags.map(format).join(' ')`, where `format` is a same-file `const`/`function` declaration rather than an inline arrow) to its declaration, one hop, reusing the same scope-resolution machinery #2090 established for `.sort(fnref)` comparators. Previously this refused with `BF101` on every non-Hono template adapter since there was no arrow body to serialize into the runtime evaluator. Generalizes to every method in the higher-order callback set (`map`, `filter`, `sort`, `toSorted`, `reduce`, `reduceRight`, `every`, `some`, `find`, `findIndex`, `findLast`, `findLastIndex`, `flatMap`), not just `.map`. Resolution respects lexical scoping — a bare identifier bound by an enclosing callback arrow's own parameter, or by an enclosing loop's item/index variable, is left unresolved rather than mis-resolved against a same-named module-scope const/function. Also fixes all 7 non-go-template adapters (Blade, Twig, Jinja, minijinja, ERB, Mojolicious, Xslate) whose text-position expression rendering wasn't threading the IR-carried pre-parsed expression tree through, silently discarding the resolution (and any other future `.parsed`-carried optimization) for that position.
- 3c42d3f: Fix the conformance test harness (`test-render.ts`, `conformance-pins.ts`, `render-divergences.ts`) to pass `siblingTemplatesRegistered: true` when rendering fixtures with sibling components, matching `bf build`'s real semantics. This was a test-only gap — no adapter runtime or codegen behavior changes — that spuriously refused `static-array-children`, `todo-app`, and `todo-app-ssr` with `BF103` in the conformance suite even though the shape works in real usage (#2205).
- 60a0919: Fix #2212: `a + b` where BOTH operands are bare identifiers (destructured string props, or same-file string `const`s) — not a string literal, template literal, zero-arg getter, or `props.x` member — now correctly lowers to Twig's `~`, Blade's `.`, Mojolicious's `.`, or Xslate's `~` concat operator instead of falling through to native numeric `+`, which fatals at PHP render time and silently coerces to `0` at Perl render time. Residual of #2163/#2176: `isStringTypedOperand` (`@barefootjs/jsx`) had no `identifier` arm, so a component's own destructured string props (`{ first, last }: { first: string; last: string }`) and same-file string consts were never recognized even though `isStringConcatBinary` already existed to route them correctly. Jinja/minijinja and ERB are unaffected — their native `+`/string interpolation already concatenates strings correctly without any static compile-time decision, so this issue's original "Twig, Blade only" scope is corrected to include Mojolicious and Xslate (Perl's `+`, like PHP's, is numeric-only).
  - @barefootjs/shared@0.18.6

## 0.18.5

### Patch Changes

- 7bd1762: Decode JSX character references in Phase 1 and escape static content on emit. JSX defines `&copy;` in literal text (and in quoted attribute values) as the character `©` — Babel, esbuild, and TypeScript's JSX emit all decode at parse time — but the compiler carried the RAW source text through the IR, so every template adapter re-emitted the undecoded entity (`html-entity-text` divergence) and none escaped HTML metacharacters in static attribute values (`static-attr-escape`: `title="Fish & Chips"` reached the output unescaped). Phase 1 now decodes via the new `decodeEntities` (`@barefootjs/shared`; numeric references fully, named references from a curated table — unknown names degrade consistently on every backend), so `IRText.value` and static attribute values carry the semantics. Emission escapes per context: the eight template adapters and the client-JS `innerHTML` template builders route static text and attribute values through the shared `escapeHtml` (`& < > "`), and the Hono adapter re-encodes for JSX source (adding `{`/`}`). Both fixtures graduate from all eight adapters' `renderDivergences` declarations and from the CSR conformance skip list.
- 69bfd35: Thread the `.map()` index param through the list-item event-delegation dispatcher. When a delegated handler closed over the callback's index (`items().map((item, i) => <button onClick={() => handle(i)} />)`), `bf build` lowered the per-item handler into a single delegated listener that re-derived the _item_ from `data-key`/DOM position but dropped the _index_ — so `i` was a dangling reference and the handler threw `ReferenceError: i is not defined` the first time it fired (item-property access like `item.id` worked because that was re-derived). The dispatcher now re-derives the index from the same runtime source the item comes from — `arr.findIndex(...)` for keyed lookups, the already-computed DOM position for the index-based lookups — and binds it under the user's param name. Output is unchanged for handlers that don't reference the index.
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

- 9a9f7ce: Fix nested-loop `data-key` attributes to carry the depth suffix (`data-key-1`, `data-key-2`, ...) that the Hono/JS reference already emits for a `.map()` nested inside another `.map()`. Both the CSR client-JS path (`ir-to-client-js`'s `loopDepth` recursion counter) and the Hono SSR adapter (a `loopKeyStack`) already derived this independently at render time; the eight template (non-JS) adapters had no such mechanism at all and always emitted plain `data-key` regardless of nesting, so an inner loop's items were indistinguishable from the outer loop's for client-side reconciliation.

  `IRLoop` gains a `depth` field (0 = outermost), computed once in Phase 1 (`jsx-to-ir.ts`, a `ctx.loopDepth` counter incremented/decremented in lockstep with `ctx.loopParams` around each `.map()` callback) — the single IR-computed source of truth every adapter now reads instead of re-deriving nesting depth on its own. Each of the eight adapters threads the loop's own `depth` through its `renderLoop`/`renderAttributes` call (a per-adapter save/restore field mirroring the existing `inLoop` boolean), so `key` → `data-key`/`data-key-N` matches `keyAttrName()` in `ir-to-client-js/utils.ts` exactly.

  Also fixes a related, previously-undiscovered Jinja bug this fixture exposed: the adapter's member-access emitter lowered `obj.field` through Jinja's `.` (attribute-then-item) resolution, so a dict-shaped JS object with a field literally named `items`/`keys`/`values`/`get`/... resolved to Python's _built-in dict method_ of the same name instead of the field's value (`group.items` → `TypeError: 'builtin_function_or_method' object is not iterable`). Both Jinja member-access emitters now lower to bracket/item access (`obj['field']`, Jinja's `getitem`, key-first), which cannot collide with a dict method name.

  `nested-loop-outer-binding` graduates from a render divergence to a passing render on all eight template adapters.

- 3779c8d: Fix `Object.entries(prop).map(([k, v]) => …)` (and `.keys()`/`.values()`) over an object-shaped prop — previously broken on all 8 template adapters (empty output, wrong keys, or a Go runtime crash).

  The compiler only recognized the array instance-method form (`arr.entries()`/`.keys()`/`.values()`, zero-arg property access) as an iteration-shape loop source — never the static method form `Object.entries(x)`/`.keys(x)`/`.values(x)` on a plain object (one argument, callee `Object.<method>`). Unrecognized, it silently parsed as a generic call and fell through every adapter's expression lowering treating the literal `Object` identifier as a bogus prop reference.

  - Added `IRLoop.objectIteration?: 'entries' | 'keys' | 'values'`, a shared IR field distinct from the existing array-only `iterationShape` (the object case's "index" is a string key, and the collection is a map/dict/hash, not an array/slice — a genuinely different lowering shape, not a variant of the array one). A new `isObjectIteratorCall` recognizer (mirroring the existing `isIteratorShapeCall`) strips the `Object.<method>(...)` wrapper in `transformMapCall`.
  - **Jinja / Twig / minijinja(Rust) / Blade**: lower straight to native map/dict iteration (Python `dict.items()`, PHP `foreach`, minijinja's `|items` filter) — these four preserve JS `Object.entries()`'s insertion-order semantics natively, verified per-language.
  - **Text::Xslate**: `.kv()`/`.keys()`/`.values()` Kolon methods — verified to give deterministic alphabetically-sorted order.
  - **Go**: needed no adapter code changes — the existing generic `{{range $k, $v := .Field}}` lowering already works, since Go's `range` is polymorphic over maps (sorted-by-key via the stdlib's own `fmtsort`).
  - **Mojolicious**: `sort keys %{$hash}`, mirroring the existing `sort keys` convention already used elsewhere in the shared Perl runtime for the same reason (hashes have no native order).
  - **Blade / Twig (PHP)**: added `entries()`/`keys()`/`values()` helper methods to the shared `@barefootjs/php` runtime (`BarefootJS.php`) — Twig's `{% for %}` can't iterate a plain `stdClass` (not `Traversable`); these do a defensive `(array)` cast, which preserves PHP's own insertion order.
  - Go, Rust, and Mojolicious/Xslate lower to a **deterministic sorted-by-key** iteration rather than true JS insertion order, which is physically unrecoverable from those languages' native map types once constructed — documented as a permanent known limitation on `IRLoop.objectIteration`'s docstring, not a follow-up.
  - Fixed a related client-JS regression this surfaced: an object-shaped loop source that happens to be a static module-scope const (e.g. `const chartConfig = {...}`) was previously miscategorized as a "static array" (which assumes a real array, calling `.forEach()`/`.map()` on it) — `isStaticArray` now excludes any `objectIteration`-shaped loop, routing it through the dynamic `mapArray()` reconciliation path instead, whose array-expression reconstruction (`applyObjectIterationWrap`) already handles it correctly.

  `object-entries-map` graduates from a render divergence to a passing render on all 8 adapters; `ui/compat.lock.json` and the divergence declarations are updated accordingly.

  Also fixed the SAME gap in `@barefootjs/hono` (the JSX/JS reference renderer used for `expectedHtml` generation and real Hono apps) — it re-emits real JS for SSR, so it needed the identical `Object.entries/keys/values(x)` reconstruction as the client-JS emitter, caught by its own conformance suite in CI.

- 7e12b55: Fix `user?.name ?? '…'` (optional chaining into an object-shaped prop) failing at render time on the Go and Ruby ERB adapters.

  The shared `ParsedExpr` `member` variant gains an `optional: boolean` field, set from the source `?.` token (`ts.isPropertyAccessExpression`/`ts.isElementAccessExpression`'s `questionDotToken`) and threaded through every rewrite/copy site so it survives destructure and callback-body rewrites. `ParsedExprEmitter.member()` now receives this flag; six of the eight adapters (Jinja, Twig, minijinja, Text::Xslate, Blade, Mojolicious) ignore it outright because their existing member-access lowering is already null-safe by construction — Jinja/Twig/minijinja/Xslate's `[]`/`.` accessor swallows a `None`/`undef` receiver, and Blade already routes every access through the null-safe `data_get()` helper.

  Go and ERB act on the flag:

  - **Go**: an `optional` access routes through the runtime's existing nil-safe reflection getter (`bf_get`/`getFieldValue`, `bf.go`) instead of a literal `.Field` dot-chain, which panics evaluating a field on a nil interface/pointer (`nil pointer evaluating interface {}.Name`).
  - **ERB**: an `optional` access emits Ruby's native safe-navigation form (`obj&.[](:key)`) instead of plain `obj[:key]`, which raises `NoMethodError` on a `nil` receiver.

  Both routes only guard the single hop actually written with `?.` — a following plain `.c` after an optional `a?.b` is not (yet) short-circuited, so this does not yet match JS's whole-chain short-circuit semantics; see the `member` variant's docstring.

  `optional-chaining-prop` graduates from a render divergence to a passing render on both adapters.

- be2b48d: Support `String.prototype.replaceAll(pattern, replacement)` with a string pattern. Previously refused at compile time with BF101 (no lowering existed); the string-pattern form now lowers through a new `replaceAll` `ArrayMethod` IR member — parsed with the same arity/regex/object-literal gates as `.replace` (a regex-literal pattern stays refused, matching `.replace`'s deferred-form treatment) — to a dedicated all-occurrences helper on every backend: Go `bf_replace_all` (`strings.ReplaceAll`), the shared Perl runtime's `replace_all` (Mojolicious + Text::Xslate, index/substr loop keeping the replacement literal), Python's `bf.replace_all` (native `str.replace`, already global by default), Ruby's `bf.replace_all` (an index/splice loop — deliberately not `String#gsub`, which interprets `\1`/`\&` backreferences in the replacement even for a literal pattern), the shared PHP runtime's `replace_all` (`str_replace`, with the empty-pattern case hand-rolled since PHP's `str_replace("")` is a no-op unlike JS), and Rust's `bf.replace_all` (native `str::replace`, already global by default).

  A dedicated helper, not the existing `.replace` lowering with a flag — reusing the first-occurrence helper would have silently truncated the replacement to one match. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) mirror `.replace`'s cases with a multi-occurrence receiver as the flagship, catching that exact swapped-lowering bug on every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP) plus a matching Rust vector. The `string-replaceall` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- 56241b8: Dispatch `.slice()` to a string branch in every backend's runtime helper. `word.slice(0, 4)` on a `string` prop rendered empty (Go/Ruby/Perl/PHP/Rust) or `[]` (Python/Perl EP text) instead of the substring — the adapter can't disambiguate a string receiver from an array receiver at compile time (both lower through the same `bf_slice`/`bf.slice` call), so the compiled template already emits the correct polymorphic call; only the runtime helper itself needed a string branch, the same way `.includes()` already dispatches on the runtime value's type. Negative start (`slice(-4)`), an absent end (`slice(4)`), out-of-range clamping, and multi-byte characters (indexed by code point, not byte offset) all match the JS reference. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts`) pin the string-receiver shape across every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP), plus a matching Rust test. The `string-slice` fixture graduates from all eight template adapters' `renderDivergences` declarations.
- 9b3707a: Support `String.prototype.trimStart()` / `.trimEnd()`. Previously refused at compile time with BF101 (no lowering existed); each now lowers through a dedicated `trimStart` / `trimEnd` `ArrayMethod` IR member — separate members, not a shared `trim` member with a `side` flag, matching the existing `padStart`/`padEnd` and `startsWith`/`endsWith` precedent — to a dedicated one-sided helper on every backend: Go `bf_trim_start` / `bf_trim_end` (`strings.TrimLeftFunc` / `TrimRightFunc` with `unicode.IsSpace`), the shared Perl runtime's `trim_start` / `trim_end` (Mojolicious + Text::Xslate, one-sided `\s` regex), Python's `bf.trim_start` / `bf.trim_end` (native `str.lstrip()` / `rstrip()`), Ruby's `bf.trim_start` / `bf.trim_end` (one-sided `\p{Space}` regex), the shared PHP runtime's `trim_start` / `trim_end` (one-sided `preg_replace`), and Rust's `bf.trim_start` / `bf.trim_end` (native `str::trim_start()` / `trim_end()`).

  Neither has an array equivalent, so unlike `.slice()` there's no receiver-type ambiguity to resolve — each is a plain new method with runtime-type dispatch shared with `.trim()`. Dedicated one-sided helpers, not the existing `.trim()` lowering with a flag — reusing the both-sides helper would have silently stripped whitespace from the wrong side. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) and hand-written runtime unit tests mirror `.trim()`'s cases with a both-sided-whitespace receiver as the flagship, catching that exact swapped-lowering bug on every runtime. The `string-trim-sided` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- Updated dependencies [7bd1762]
  - @barefootjs/shared@0.18.5

## 0.18.4

### Patch Changes

- a9383fd: Lower JS string-concatenation `+` to the target language's concat operator on backends whose `+` is numeric-only. `'Hello, ' + name + '!'` reached Perl `+` (renders `0` — both strings numeric-coerce) and PHP `+` (fatals with "Unsupported operand types: string + string"). The string-typed-operand classification lives in the shared layer (`isStringTypedOperand` / `isStringConcatBinary`, exported from `@barefootjs/jsx` — promoted from the Mojo/Xslate adapters' local copies and extended with template-literal and nested-`+` arms); each emitter only maps the shared decision to its own operator: Perl EP `.`, Kolon `~`, Twig `~`, Blade `.`. The `string-concat-plus` fixture graduates from those four adapters' `renderDivergences` declarations (Jinja, minijinja, and ERB already concatenate natively; the Go adapter has the same symptom but lowers expressions through its own pipeline, so its entry stays for a follow-up).
- 23cc4dc: Normalize intrinsic-element attribute names ONCE in Phase 1: `IRAttribute.name` now carries the HTML/SVG attribute name, so every adapter emits it verbatim. The shared `dom-prop` classifier grows an `HTML_CAMEL_ALIASES` table (React-style camelCase → HTML: `tabIndex` → `tabindex`, `maxLength` → `maxlength`, `autoComplete` → `autocomplete`, `readOnly` → the boolean `readonly`, `spellCheck` → the enumerated `spellcheck`, …) consulted by both `toHTMLAttrName` (now applied in `jsx-to-ir`'s `processAttributes`) and `toHTMLAttrNameRuntime` (spread paths). Previously each adapter mapped at most `className` → `class` itself and every other alias leaked into the emitted HTML as an unknown attribute the browser ignores — `htmlFor` never became `for` (broken label association on template backends), `readOnly` rendered as `readOnly="true"` vs bare presence depending on backend, and SVG `strokeWidth`/`strokeLinecap` passed through unmapped. Component props (`IRProp`) keep the user's API names; unknown names (`data-*`, custom-element attributes, `viewBox`-style case-sensitive SVG XML names) pass through unchanged. The `camelcase-attributes`, `svg-icon`, and `boolean-attr-literals` fixtures graduate from every adapter's `renderDivergences` declaration and the CSR skip list.
- 438f2fe: Preserve source grouping when re-emitting binary expressions as infix template text. `(count() + 2) * 3` parses into an unambiguous `ParsedExpr` tree, but the EP/Jinja-family emitters joined operands textually (`l op r`), re-exposing the text to the target language's precedence — the SSR output silently computed `count + 2 * 3` (10 instead of 18) on Mojolicious, Text::Xslate, Twig, Jinja, Blade, and minijinja (ERB and Go already parenthesized). The grouping decision now lives in the shared layer as `groupBinaryOperand` (exported from `@barefootjs/jsx`): a compound operand (binary/logical/conditional) is parenthesized, leaf operands stay unwrapped so existing simple emissions are byte-identical. The `arithmetic-text` fixture graduates from those six adapters' `renderDivergences` declarations.
- Updated dependencies [23cc4dc]
  - @barefootjs/shared@0.18.4

## 0.18.3

### Patch Changes

- a46d4a5: Fold the JSX render-nothing literals in Phase 1: `{null}`, `{undefined}`, `{true}`, and `{false}` in child position now produce NO IR node, matching JSX semantics (`{0}` still renders "0"). Previously the literal fell through to the scalar-expression fallback and each backend stringified it its own way — the Hono reference rendered the text "null" for `{null}` while template adapters rendered "false" for `{false}` (the `falsy-text-values` divergence from the Priority-12 sweep). With the fold living in the IR producer, every adapter — including CSR client JS — agrees by construction; the fixture graduates from every adapter's `renderDivergences` declaration and the CSR skip list.
  - @barefootjs/shared@0.18.3

## 0.18.2

### Patch Changes

- 31372ca: Declare two build-time refusal contracts in every template adapter's conformance-pins set, surfaced by the Priority-12 edge-case conformance sweep: `dangerouslySetInnerHTML` (raw-HTML output needs a deliberate per-template-language affordance; the compiler already refuses the shape with BF101) and `String.prototype.replaceAll` (only first-occurrence `.replace` is wired to the runtime helpers; already refused with BF101 rather than silently reusing the first-only lowering). Test-contract metadata only — no adapter runtime or codegen behavior changes; the pins make the pre-existing refusals part of each adapter's asserted conformance surface (and visible to `bf compat`).
- 4c722c8: Publish each template adapter's render-level conformance divergences as a machine-readable `renderDivergences` export (new `RenderDivergences` type in `@barefootjs/jsx`) — the render-level sibling of `conformancePins`. The Priority-12 edge-case sweep (#2168) skipped fixtures that render differently from the Hono reference via per-test-file `skipJsx` literals, which made the docs compatibility matrix look all-green while divergences were only visible in test-file comments. Each adapter now declares those fixtures (with a one-line rationale) in `src/render-divergences.ts`; its conformance suite derives `skipJsx` from the same object so the published declaration and the test skips cannot drift, and `packages/compat` publishes both pins and render divergences in a new `fixtureDivergences` section of `ui/compat.lock.json`, rendered honestly on the docs compatibility-matrix page. No adapter runtime or codegen behavior changes.
  - @barefootjs/shared@0.18.2

## 0.18.1

### Patch Changes

- @barefootjs/shared@0.18.1

## 0.18.0

### Minor Changes

- 99cfd04: Support `x ?? {}` (an empty object-literal `??` fallback) on every SSR template adapter (#2087), fixing the `chart` UI component's `<ChartConfigContext.Provider value={{ config: props.config ?? {} }}>`, the last remaining `ui/compat.lock.json` failures (erb, jinja, minijinja, mojolicious, twig, xslate all now `ok: true` — 496/496).

  The shared `isSupported` gate (`packages/jsx/src/expression-parser.ts`) previously refused any expression containing a standalone object literal, including one used only as `??`'s fallback operand. `logical` now narrowly admits an EMPTY object-literal right operand of `??` specifically — not `&&`/`||`, and not a non-empty object literal, both of which still refuse. Every template adapter's `??` lowering already had a correct definedness test; only the right-operand VALUE emit needed to change: erb/jinja/minijinja/twig/xslate/mojolicious's `objectLiteral` dispatcher now emits the language's real empty dict/hashref literal (`{}`) for the zero-property case, matching the `'{}'` convention their spread-codegen (`objectLiteralToXxx`) already used, instead of the filter-context truthy sentinel leaking into value position.

  Go templates have no object/map literal syntax at all, so `GoTemplateAdapter.objectLiteral` now self-reports BF101 for a bare value-position `x ?? {}` (the shared gate no longer does, since it now considers the expression supported) and falls back to the safe `""` string sentinel, so the emitted action stays valid Go template syntax instead of splicing an `[UNSUPPORTED: …]` marker into an `or`/`and` operand.

  Go's own object-shaped context PROVIDER value now actually lowers, closing the gap the first draft of this change left open: `ContextConsumer` (`packages/jsx/src/augment-inherited-props.ts`) gained a `defaultKind: 'object'` marker so the Go adapter can tell an object-shaped `createContext` default apart from "no default" (previously both collapsed to `defaultValue: null`); the other six SSR adapters don't consult it; their consumer seed's default only matters with no enclosing Provider, which none of this fixture's shapes exercise. `GoTemplateAdapter.contextConsumerGoType`/`contextConsumerGoDefault` now type such a consumer field `map[string]interface{}` (default the nil-safe empty map) instead of the scalar `string` fallback that crashed real `go run` execution (`can't evaluate field Config in type string`). `extendProviderContext` now also lowers an OBJECT-LITERAL provider value via the new `providerObjectValueToGoMap` / `lowerProviderMapMemberValue` (reusing `objectLiteralToGoMap` / `parsedLiteralToGo` for literal members, plus a dedicated `props.X ?? {}` type-assert-and-fallback shape for #2087's exact chart pattern) into a `map[string]interface{}` Go expression baked into the descendant's constructor call; any member outside that narrow surface (a getter, a callback, an unresolvable expression) still bails the whole value, leaving the consumer on its `createContext` default — unchanged from before this fix. The consumer's own `ctx.config.label` read now lowers through the runtime's case-tolerant `bf_get` (`getFieldValue`, `runtime/bf.go` — already used by the sort/project helpers, now also registered as a template func) instead of a plain `.Ctx.Config.Label` dot-chain, which would require an exact-cased struct/map field that never exists.

  New conformance fixture `context-provider-nullish-object-fallback` pins the exact chart shape (a context-provider value member falling back to `?? {}`, consumed by a child reading a missing key off it) across all seven template adapters, including go-template — no adapter skips it; `go run` executes the generated component for real.

- 477406d: Dynamic `.flat(depth)` and a widened `ParsedExpr` runtime evaluator, across all six runtime implementations (#2094, refs #2069).

  - **Dynamic `.flat(depth)`**: a non-literal depth expression (a numeric prop, signal read, arithmetic, …) that itself resolves to a supported `ParsedExpr` is now accepted instead of refusing with BF101 — the depth is coerced at render time per JS `ToIntegerOrInfinity` (truncate toward zero; NaN / negative → `0`; `Infinity` / a huge finite value → flatten fully). The `array-method`/`flat` IR node gains an optional `depthExpr`; the shared `flatMethod` emitter interface widens to `FlatDepth | { expr: ParsedExpr }`. Every runtime routes a dynamic depth through a NEW `flat_dynamic`-family helper (Go `bf_flat_dynamic`/`FlatDynamicDepth`, Perl `bf->flat_dynamic`, Ruby/Python/PHP `flat_dynamic`, Rust `bf.flat_dynamic`) — deliberately separate from the existing `flat` helper (whose `-1` argument is a compile-time sentinel meaning "flatten fully", the opposite of what a genuinely dynamic `-1` means per JS). Coercion parity is pinned by new `flat_dynamic` golden helper vectors run by every backend.
  - **Evaluator nested-callback widening**: the higher-order-callback runtime evaluator (`serializeParsedExpr`/`toEvalNode`) now serializes `.map(cb)` / `.filter(cb)` (1- or 2-param arrows, recursively — nesting is unbounded) and `.join(sep?)` instead of refusing them, so a predicate/projection body like `x => x.tags.filter(t => t.active).length > 0` or `posts.flatMap(p => p.tags.map(t => '#' + t)).join(' ')` now lowers on every template adapter instead of surfacing BF101. `.map`/`.filter` reuse the ordinary `call`/`member`/`arrow` node shape (not a bespoke wrapper), matching the shape the `eval-vectors.json` golden corpus already carries. A nested `.some`/`.find`/`.every`/`.sort`/`.reduce`/`.flat`/`.flatMap` inside a callback body is still refused. All six runtime evaluators implement the new node shapes (Go `eval.go` as the reference, ported to Perl `BarefootJS::Evaluator` — shared by Mojolicious and Xslate — plus Ruby, Python, PHP, and Rust), with 11 new golden eval-vector cases pinning cross-backend parity (join semantics incl. null→`''`, 2-param arrows, the `.length` composition, and a doubly-nested map+join).
  - **`.flatMap(fn, thisArg)`**: the already-correct 2-arg form (the parser has always kept `thisArg`, and every adapter has always ignored it — arrows ignore `this`) is now pinned by a conformance fixture.

  New conformance fixtures (`array-flat-dynamic-depth`, `array-flatmap-nested-map`, `array-flatmap-nested-filter-join`, `array-flatmap-thisarg`) run on every adapter.

- 2d64f28: Lower `{...props}` component-spread props on the Jinja, MiniJinja, and Xslate adapters instead of refusing them with BF101 — porting the segment-based fold the Twig adapter shipped with previously.

  Jinja and MiniJinja have no dict-splat syntax that flattens past a single `**` per call (CPython's `dict()` builtin raises `TemplateSyntaxError` on more than one `**` argument), so `renderComponent` now builds each child's props dict as an ordered sequence of segments — literal `{'k': v, ...}` dict entries and spread expressions — and folds them into one expression via NESTED `dict(base, **top)` calls, later segment winning on key conflict (matching JSX's `{...a, ...b}` / `Object.assign` semantics). A spread operand is wrapped `(EXPR or {})` before unpacking: `**`-unpacking an undefined/none bag raises even though Jinja's `ChainableUndefined` (Python) / `UndefinedBehavior::Chainable` (minijinja) tolerate chained member access on it, so the `or {}` guard normalises a missing bag (e.g. `children.props` when `children` was never passed) to an empty dict first. Verified against real jinja2 3.1.6 (Python) and the minijinja crate v2 (Rust).

  Xslate's Kolon dialect has no hash-splat syntax at all (`%$hash`-into-hashref-literal is a parse error), so its `renderComponent` instead folds the same ordered segments via chained `.merge(...)` calls — Kolon's builtin hash method, later argument wins. A spread operand is wrapped `(EXPR // {})`: `.merge(undef)` warns "Merging value is not a HASH reference" on real Text::Xslate 3.5.9, so the defined-or guard is required.

  This unblocks the site/ui `Slot` polymorphism pattern (`<Slot className={classes} {...props}>`) used by `badge`, `breadcrumb`, `button`, `button-group`, `icon`, `item`, `kbd`, and `slot` itself, all of which previously failed to compile on these three adapters. The `button` and `kbd` pins in each package's `conformance-pins.ts` graduate from an expected-BF101 diagnostic contract to real rendered-HTML conformance.

- 36fec0e: Lower array-index / nested / rest destructure `.map()` callback params on all template adapters (#2087, refs #2069).

  `LoopParamBinding` gains a structured `segments` path (field/index steps with `isIdent` classification) and the shared gate — renamed `isLowerableLoopDestructure`, old name kept as a deprecated alias — now admits fixed bindings at any path depth (`([k, v])`, `{ cells: [head] }`, `{ user: { name } }`), array-rest (`[first, ...tail]`, lowered as the exact slice), and object-rest used as member access or as a `{...rest}` spread onto an intrinsic element (lowered as a true residual bag via a new per-adapter `omit` runtime helper feeding the existing `spread_attrs` pipeline; ERB uses native `Hash#except`).

  The `rest-destructure-{object-spread,array,nested}-in-map` conformance fixtures graduate from BF104 pins to real-engine HTML comparison on all seven template adapters, alongside the new `destructure-array-index-in-map` / `destructure-nested-object-in-map` fixtures. Still refused (BF104): bare value uses of an object-rest name, spreads onto components/providers, `.filter().map(destructure)` chains, and `__bf_`-prefixed binding names.

  Collateral hardening: `static-array-from-props(-with-component)`'s destructure no longer trips BF104, which exposed an orthogonal gap — a loop array bound to a computed function-scope const would silently render empty. Template adapters now raise a narrow BF101 for that shape instead.

- fa393c0: Template-primitive registry V2: user-imported helpers via the lowering-plugin registry (#2069, catalog entry for #1187).

  - **`RelocateEnv.loweringMatchers`**: `isCallAcceptedByAdapter` (`packages/jsx/src/relocate.ts`) now consults a component's bound `LoweringPlugin` matchers (`prepareLoweringMatchers`, #2057) as a third acceptance path alongside `templatePrimitives` / `acceptsTemplateCall`. A bespoke user-imported helper (`const serialized = customSerialize(props.config)`) that was never — and can never be — added to any adapter's string-keyed `templatePrimitives` map now inlines into the generated client template instead of falling back to `(undefined)`, provided a `LoweringPlugin` recognises the call (import-aware via `prepare(metadata)`, same seam the built-in `queryHref` plugin uses). The shadow guard applies identically: a local binding that shadows the plugin's expected import name is not accepted.
  - **One-hop alias resolution (`RelocateEnv.aliasTargets`)**: `const fmt = customSerialize; fmt(x)` now resolves `fmt` to `customSerialize` for both the `templatePrimitives` key lookup and the matcher dispatch — exactly one hop (an alias-of-an-alias, or an alias to a still-component-scoped name, stays refused; there is no transitive chain resolution).
  - **Fixed a `_p._p` double-rewrite latent bug** in the props-object bare-lift path (`relocate.ts`'s `decideAction`) that the `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` conformance case pins against, for the case where an accepted call's object-literal argument mixes bare-props-object and per-key member access.
  - **Generic `helper-call` rendering**: all 7 template adapters (Go, Mojolicious, Xslate, ERB, Jinja, Rust/MiniJinja, Twig) render the neutral `LoweringNode` `helper-call` variant (previously unused) alongside the existing `guard-list` — a plugin's `helper` id maps to the adapter's own runtime-helper naming convention (Go `bf_<helper>`, Perl `bf-><helper>`, Kolon `$bf.<helper>`, everyone else `bf.<helper>`), mirroring exactly how the built-in `query` helper (`queryHref`) already renders. The framework renders the invocation; the plugin author is responsible for registering the backend function (e.g. into Go's `FuncMap`). Client-side, the call is left untouched — the browser executes the real imported function, same as `queryHref`.
  - Conformance: `USER_IMPORT_VIA_CONST` and `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` (`packages/adapter-tests/src/cases/template-primitives.ts`) now register a small test-only `customSerialize` `LoweringPlugin` around each compile (restored via `try`/`finally` so a failure can't leak the plugin into unrelated suites) and are unskipped on all 7 template adapters — Hono, whose broad `acceptsTemplateCall` already covered this shape, stays green with the same case setup.

  `TemplatePrimitiveRegistry` / `TemplateCallAcceptor` remain V1 (identifier-path, fixed at adapter-construction time) — see the updated doc comments on `packages/jsx/src/adapters/interface.ts` and the `spec/compiler.md` capability-flags section for the full V1/V2 split.

### Patch Changes

- 6c13ce7: `@barefootjs/jsx` exports `ConformancePin` / `ConformancePins` types, and each adapter package now exports its conformance `expectedDiagnostics` pin set as a structured `conformancePins` module (with `issue:` URLs) consumed by its own conformance test. These structured pins also feed a repo-internal component × adapter compile-compatibility matrix (`ui/compat.lock.json`, regenerated with `bun run compat:lock` and drift-checked in CI) that is not part of the published CLI or any published package's runtime surface.
  - @barefootjs/shared@0.18.0

## 0.17.1

### Patch Changes

- 56e00aa: Emit the `<!--bf-loop:<id>-->` / `<!--bf-/loop:<id>-->` boundary marker pair for clientOnly (`/* @client */`) loops (#2066). Both adapters previously rendered nothing at the loop position, so the client runtime's `mapArray()` resolved `anchor = null` and appended hydrated items after sibling markers (#872 defect class). The pair now matches Hono / Go emission, with per-call-site marker ids (#1087) keeping sibling `.map()` ranges distinct.
- 6b3bba3: Lower value-producing `.map(cb)` on the template-string adapters via the #2018 runtime evaluator (#2073). A `.map()` whose callback returns a value (the blog-showcase shape `` p.tags.map((t) => `#${t}`).join(' ') ``) previously refused with BF101 on Go / Mojo / Xslate; `map` now joins `CALLBACK_METHODS`, the projection body serializes per element through the new `map_eval` helpers (`bf->map_eval` / `$bf.map_eval` / `bf_map_eval` + `BarefootJS::Evaluator::map_json` / Go `MapEval`), one result per element with no flatten, composing through the existing `.join` lowering. The JSX-returning `.map` is an IRLoop upstream and unaffected; the fall-throughs (a bare `arr.map` reference or a function-reference callback) still refuse loudly.
- d0fde8a: Surface BF101 for a filter predicate whose body contains a nested higher-order callback the adapter can only degrade (#2038). The runtime evaluator refuses nested arrows, and the legacy predicate fallbacks silently rewrote such predicates — Xslate's Kolon-lambda emit collapsed the inner call to its receiver (`!other.some(r => …)` → `!other`), Mojo degraded nested `find*` / sort / reduce / flatMap the same way, and the Go filter-expr `call` arm dropped the arrow argument entirely. Each adapter is now loud at its exact degrade points, with `/* @client */` as the escape hatch. Faithful nested lowerings are untouched: Mojo's inline `grep` for nested `filter` / `every` / `some` and Go's `len (bf_filter_eval …)` for `.filter(cb).length` still render (pinned by the new `filter-nested-callback-predicate` conformance fixture).
- 882847c: SSR-compute memos derived from the `createSearchParams()` env signal (#2075), building on the #1922 per-request readers — including LIST-valued filter memos on Go. Env-signal handling is now open-closed: a new `ENV_SIGNAL_READERS` registry in `@barefootjs/jsx` (`envSignalReaderFor` / `envSignalLocalNames`) supplies the canonical reader name and method set, so a future env signal registers once instead of growing per-adapter branches. Mojo/Xslate seed derived memos in-template from the registry-resolved canonical reader (aliased getters canonicalise), with the seed-availability check allowing lowering-internal bindings (arrow/lambda params, Perl's `$_`, Kolon's `$bf`). Go lowers scalar derived memos (`get('k')` bare and `?? '<lit>'` defaulted) and list-filter memos (`props.items.filter(p => …tag()…)` → `bf.FilterEval` with the predicate's getter calls materialized into the env) in the generated constructor, typing filter memos `[]any`. The runtime evaluator gains its first `array-method` — `.includes` (array SameValueZero membership / string substring) — implemented isomorphically in Go and Perl and pinned by new golden vectors; `.every`/`.some` predicates using `.includes` now route through the evaluator on the Perl adapters too. The pre-existing template-position helpers (`bf_includes`, `$bf->includes`) now share the same SameValueZero equality — previously Go used `reflect.DeepEqual` (int/float64 never matched, `[NaN].includes(NaN)` was false) and Perl used stringy `eq` (`[2].includes("2")` was wrongly true) — so `.includes` returns the JS answer regardless of position.
  - @barefootjs/shared@0.17.1

## 0.17.0

### Minor Changes

- ec6072b: Add the shared Perl ParsedExpr evaluator for both backends (#2018, Track C).

  `BarefootJS::Evaluator` lands in `packages/adapter-perl/lib/BarefootJS/`
  (the engine-agnostic core, alongside `SearchParams.pm`) as **one**
  implementation both the Mojo and Xslate backends share. It evaluates a
  pure `ParsedExpr` callback body (`reduce` / `sort` / `map` / `filter` /
  `find`) against an environment (`{acc, item, …captured free vars}`),
  plus `fold` / `sort_by` — the evaluator-driven generalization of the
  `bf->reduce` / `bf->sort` callback catalogue (any reducer / comparator
  body, lifting the op and pattern restrictions).

  The coercion is JS-faithful (ToNumber / ToString / ToBoolean, strict
  equality, `Math.round` half-toward-+Infinity) and deliberately distinct
  from the divergent `bf->string` / `number` helpers. It distinguishes a JS
  _string_ `"10"` from a JS _number_ `10` via SV flags, so relational
  comparison and the `+` overload match JS even for numeric strings —
  proven isomorphic with the Go evaluator by the shared Track A golden
  vectors (a new `t/eval_vectors.t` runs every `eval-vectors.json` case and
  matches the JS reference exactly; same input → same output as Go).

  Purely additive (core Perl only: `B` / `POSIX` / `Scalar::Util`); not yet
  wired into emit, so existing template output is unchanged. The emit
  migration is the follow-up integration (Track E).

- 59b4efc: `queryHref` SSR parity for the Mojolicious and Xslate adapters (#2042).

  `queryHref(base, { … })` now lowers to a `query` runtime helper on the Perl adapters, matching the go-template `bf_query` lowering shipped in #2044:

  - **Mojolicious** lowers it to `bf->query(base, …)`, **Xslate** to `$bf.query(base, …)`. Each object property becomes a `(guard, key, value)` triple; the helper includes a pair iff its guard is truthy AND its value is a non-empty string — so a plain `key: v` passes guard `1`, and a conditional `key: cond ? v : undefined` passes the lowered condition (mirroring the client's `if (value)`).
  - A new `query` helper in the shared Perl runtime (`BarefootJS.pm`) builds the URL with `URLSearchParams.set` overwrite semantics and `application/x-www-form-urlencoded` encoding (space → `+`, UTF-8 byte-wise), so the rendered query string equals the browser / Hono render byte-for-byte.
  - `@barefootjs/jsx` gains a backend-neutral `matchQueryHrefCall` / `queryHrefArgs` helper shared by the SSR adapters' lowering.

  Recognition handles aliased imports and both the `@barefootjs/client` and `@barefootjs/client/runtime` entry points. A non-literal params object falls back to the generic lowering.

### Patch Changes

- 679bb2d: Render carousel demos byte-identical to the Hono SSR reference on the Perl adapters (#1971).

  - **Both adapters:** an inline object-literal child prop (carousel's `opts={{ align: 'start' }}`) is now lowered to a Perl/Kolon hashref instead of being refused with BF101, so the child can serialize it for `data-opts`.
  - **Mojolicious:** a `<Ctx.Provider value>` member that references a client-only function — a local handler const (`scrollPrev`) or a signal setter (`setCanScrollPrev`) — is now lowered to `undef` instead of an undeclared `$scrollPrev`, which previously tripped Perl strict mode at render time. Members that resolve to a prop / signal getter / memo are unaffected.

  All three carousel demos now render byte-identical HTML on Mojolicious, Text::Xslate, Go, and Hono (covered by `carousel-cross-adapter.test.ts`).

- e0a8ec6: Collapse the two expression models into a single generic `ParsedExpr` (#2018 P5).

  The compiler carried two parallel expression trees — the folded `ParsedExpr`
  (which pre-extracted higher-order callbacks into specialized `higher-order` /
  structured `array-method` kinds at parse time) and the generic `ParsedExpr2`
  (call + member + multi-param arrow + regex, no folding). Now that the runtime
  evaluator drives every higher-order callback body on both SSR backends (Go
  `eval.go`, Perl `Evaluator.pm`), the folding workaround is retired and the two
  models are unified on the single generic `ParsedExpr`.

  - Higher-order callbacks (`.filter`/`.find`/`.findIndex`/`.findLast`/
    `.findLastIndex`/`.every`/`.some`/`.sort`/`.toSorted`/`.reduce`/`.reduceRight`/
    `.flatMap`) now parse to a generic `call` whose argument is a generic `arrow`;
    the adapter serializes the arrow body to the runtime evaluator (eval-first)
    and recovers a structured comparator (`sortComparatorFromArrow`) only for the
    `localeCompare` sort fallback the evaluator can't model.
  - Deleted the folded kinds (`higher-order`, `arrow-fn`, the structured sort /
    reduce / flatMap `array-method` variants), their `extract*FromTS` extractors,
    the `ParsedExpr2` tree, and the `parseExpression2` / bridge functions. The Go
    constructor lowering now reads the single generic `parsed` tree.

  Behavior-neutral: emitted SSR template text changes (`bf_sort …` →
  `bf_sort_eval … "<json>"`), but rendered HTML is identical across Go, Mojo, and
  Xslate (CSR conformance, real Go/Perl render parity, and `eval-vectors`
  Go==Perl==JS gate it).

- 96696bd: Normalize block-bodied `.filter()` predicates to a single boolean expression at IR-build time (#2040), retiring the per-adapter block-condition renderers.

  A `filter(t => { … })` predicate is now folded with `foldBlockToExpr` (let-inline + early-return/`if` → ternary) and the boolean-context ternary is rewritten to `&&`/`||` via the new `predicateTernaryToLogical`, so it flows through the same expression-predicate path as `filter(t => !t.done)`. The IR's `filterPredicate.blockBody` field is removed — adapters only ever see `filterPredicate.predicate`.

  `foldBlockToExpr` gains an optional `pureCallNames` oracle: an idempotent reactive getter read (`const f = filter()`) counts as pure, so a signal read on several branches still folds (the canonical TodoApp `active`/`completed`/`all` filter). `jsx-to-ir` supplies the analyzer's signal/memo names.

  The Go / Mojolicious / Xslate adapters drop their now-dead `renderBlockBodyCondition` / `collectReturnPaths` / `buildSinglePathCondition` / `buildOrCondition` / `renderConditionsAnd` helpers; the shared expression-predicate renderer subsumes them. Render parity is unchanged (adapter conformance — Go + Perl — green; the boolean condition is truth-table-equivalent to the old OR-of-ANDs). Genuinely imperative filter blocks (loops, `break`, mutation) now refuse with BF021/BF101 instead of falling through.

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
- b725f3c: Lower the `.sort().map()` loop-hoist comparator through the runtime evaluator
  (#2018, P3). The chained-sort site that wraps a loop's iterable now serializes
  the comparator body and emits `bf_sort_eval` / `bf->sort_eval` / `$bf.sort_eval`
  (the same path the standalone `.sort(cmp)` value call uses since P1), with
  captured free vars threaded as the env argument. A comparator the evaluator
  can't model (e.g. `localeCompare`, including a `||`-chain that ends in one)
  falls back to the legacy structured `bf_sort` / `bf->sort` path, so behavior
  there is unchanged. Rendered HTML is unchanged; only the emitted template text
  moves to the evaluator helper. The `.filter().map()` loop gate stays an inline
  `{{if}}` / `: if` on the raw predicate (already de-folded). This removes the
  last standalone consumer of the structured `SortComparator` outside the parser,
  ahead of collapsing the folded `ParsedExpr` model.
- 25a9c0f: Introduce a backend-neutral call-lowering plugin registry (#2057, part 2).

  The compiler core no longer hardcodes how a pure builder call like `queryHref(base, { … })` is recognized and lowered. A lowering plugin _matches_ a call to a backend-neutral `LoweringNode`; each adapter _renders_ that node in its own template syntax (`bf_query` / `bf->query` / `$bf.query`). This is a two-layer split — recognition is adapter-agnostic, rendering is plugin-agnostic — so SSR/CSR parity is enforced once, not per plugin.

  New `@barefootjs/jsx` exports: `registerLoweringPlugin`, `prepareLoweringMatchers`, `matchLoweringCall`, `getLoweringPlugins`, and the `LoweringPlugin` / `LoweringNode` / `LoweringMatcher` types. `queryHref` is still registered by core for now; a later change relocates that registration to the router layer so core carries no runtime-API names.

  Output is byte-identical: the Go / Mojolicious / Xslate adapters now obtain their query lowering through the registry instead of a hardcoded `queryHref` recognizer, producing the same templates as before.

- f3b26ac: Refactor the Mojolicious and Text::Xslate adapters: decompose the monolithic single-file `MojoAdapter` (~2994 lines) and `XslateAdapter` (~2561 lines) into the same focused domain modules the Go adapter uses, behind a narrow `*EmitContext` seam (issue #2018 track D).

  Internal-only, output byte-identical (verified by the adapter conformance suites — mojo 527 pass / 0 fail, xslate 353 pass / 0 fail). No behavioural or public-API change (`MojoAdapterOptions` / `XslateAdapterOptions` re-exported unchanged):

  - `emit-context.ts` — `*EmitContext` / `*SpreadContext` / `*MemoContext`: the contracts the extracted modules depend on instead of the concrete adapter class.
  - `lib/types.ts` / `lib/constants.ts` / `lib/{perl,kolon}-naming.ts` / `lib/ir-scope.ts` — render-context & options types, the template-primitive tables, Perl/Kolon hash-key quoting, and IR scope traversal.
  - `analysis/component-tree.ts` — `hasClientInteractivity` and the BF103 imported-loop-child check.
  - `value/parsed-literal.ts` — const-initializer string-literal lowering and string-type helpers.
  - `expr/operand.ts` / `expr/array-method.ts` / `expr/emitters.ts` — operand-type classification, the array/string method lowering, and the filter- and top-level `ParsedExpr` emitters.
  - `memo/seed.ts` — in-template derived-memo / context seeding.
  - `spread/spread-codegen.ts` — conditional-spread / object-literal → Perl/Kolon hashref lowering.
  - `props/prop-classes.ts` — per-compile prop classification sets.

  `type/` is intentionally absent: unlike the Go adapter, these template targets are dynamically typed and emit no struct/type codegen.

  Helpers that are byte-identical across the two Perl-family adapters are marked `SHARED CANDIDATE` as groundwork for a future shared Perl-evaluator codegen module.

- b19b256: Lower conditional-spread and inline object-literal expressions from the IR-carried structured `ParsedExpr` tree instead of re-parsing source with `ts.createSourceFile` at emit time (#2018, mirroring go-template's U5/U6/Roadmap-A). Behaviour and output are unchanged — the condition and scalar values still route through `convertExpressionToPerl` / `convertExpressionToKolon`, which re-parse, so the emitted Perl/Kolon stays byte-identical. The now-orphaned `parsePureStringLiteral` (superseded by the shared `collectModuleStringConsts`) was removed from the Mojo adapter.
- dc845ef: Remove the spread-lowering `ParsedExpr` round-trip in the Mojolicious and Xslate adapters (#2018).

  The conditional-spread / object-literal spread codegen previously re-stringified the IR-carried `ParsedExpr` tree (`stringifyParsedExpr`) and routed it back through `convertExpressionToPerl` / `convertExpressionToKolon`, which re-parsed the text. The seam now matches go-template's `convertExpressionToGo(jsExpr, out?, preParsed?)`: the converters accept an optional `preParsed?: ParsedExpr` and thread the carried tree straight through, eliminating the stringify→re-parse round-trip. Output is byte-identical (the carried tree is exactly what re-parsing the stringified text produced). `stringifyParsedExpr` is retained only for BF101 diagnostic message text.

- fd4655c: Add an `object-literal` kind to `ParsedExpr` (Roadmap A-1). The expression
  parser now structures plain object literals (`{ a: 1, b: x }` / shorthand
  `{ a }`) into `{ kind: 'object-literal', properties, raw }` instead of falling
  through to `unsupported`; spread, computed-key, method, and getter/setter
  literals still fall through unchanged. A matching `objectLiteral` method was
  added to the shared `ParsedExprEmitter` dispatcher, so every adapter
  (`go-template`, `mojolicious`, `xslate`) handles the new kind explicitly — the
  same drift defence used for `array-literal` / `array-method`.

  This is the foundational, byte-identical step that unblocks carrying signal
  and local-`const` object/array values structurally on the IR (so the Go
  adapter can drop its remaining `ts.createSourceFile` / value-regex lowering).
  Adapters currently emit the new kind exactly as they emitted an object literal
  before — through their `unsupported` path — and the IR-carry gates still treat
  it like `unsupported`, so no emitted output changes.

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

- d330fe1: Lower `queryHref` through a default-applied built-in `LoweringPlugin` instead of a per-adapter recognition branch (#2057). Its runtime stays in `@barefootjs/client`; the compiler registers `queryHrefPlugin` by default, so each adapter (go-template / mojolicious / xslate) recognises `queryHref(base, { … })` through the same registry matcher loop as any userland plugin and renders it to its query helper (`bf_query` / `bf->query` / `$bf.query`). Adapters no longer carry a queryHref-specific branch. Output is unchanged — `queryHref` still lowers identically.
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

- Updated dependencies [c8c7d50]
  - @barefootjs/shared@0.17.0

## 0.16.0

### Patch Changes

- a7c90a6: Honor `/* @client */` on attribute bindings (#1966).

  The inline directive deferred a JSX child/text expression to hydration but was silently ignored on attribute initializers: a Go-unsupported predicate in `data-x={/* @client */ pred(x)}` still got lowered and raised BF101/BF102, making the BF102 remediation misleading for attribute-only reactive state.

  The `clientOnly` flag was already set in the IR and honored by the client-JS reactive-attribute path (the CSR template omits the attribute and a mount effect sets/patches it on hydrate). The gap was in the adapters: `renderAttributes` lowered every attribute. All four adapters (Go, Mojo, Xslate, Hono) now skip SSR emission for `clientOnly` attributes, so the server omits the attribute, the unsupported-expression lowering is never reached, and the client sets it on hydrate.

  - @barefootjs/shared@0.16.0

## 0.15.2

### Patch Changes

- @barefootjs/shared@0.15.2

## 0.15.1

### Patch Changes

- @barefootjs/shared@0.15.1

## 0.15.0

### Minor Changes

- 166177d: Composed `site/ui` demo-corpus parity for the perl adapters (#1897):

  - **Xslate now renders the ENTIRE shared conformance corpus to Hono parity** (`skipJsx` is empty). `tabs` / `accordion` / `pagination` came off via: ARIA `aria-selected`/`aria-expanded` and boolean-TYPED prop routing through `bool_str`, compile-time resolution of module object-literal const property access (`variantClasses.ghost`), composed template-literal module consts, `attr={cond ? v : undefined}` attribute omission, and literal-const inlining (`totalPages`).
  - **Mojolicious closes the strict-vars seeding gap**: child renders now seed declared props (JSX default or `undef`), inherited `props.<x>` accesses (via the shared augmentation pass), signal initials, and memo `ssrDefaults` under the caller's props — `tabs` / `tooltip` / `pagination` render to parity and `skipJsx` is empty. The remaining composed fixtures stay pinned on the context-provider object-literal lowering (BF101), the tracked #1897 feature.
  - `@barefootjs/jsx` exports the shared static-const machinery all three SSR adapters now use: `collectModuleStringConsts` (fixed-point, incl. composed template-literal consts and `[...].join(sep)`) and `lookupStaticRecordLiteral` (module object-literal property/index lookup). The Go adapter delegates to it (no behavior change).

- 8d2cbe8: `searchParams()` (router v0.5) now renders at SSR on the Mojolicious and Xslate template adapters, so the cross-adapter `search-params` conformance fixture (`{searchParams().get('sort') ?? 'none'}`) runs on Perl too instead of being skipped (#1922, follow-up to the Go support).

  - **Lowering** (`@barefootjs/jsx` shared helpers `importsSearchParams` / `matchSearchParamsMethodCall`, consumed by both Perl adapters): `searchParams().get(k)` is recognised as an env-signal method call and lowered to a real method call on the per-request reader — `$searchParams->get('sort')` (Mojo) / `$searchParams.get('sort')` (Xslate) — instead of the broken generic deref (`$searchParams->{get}` / `$searchParams.get`, which dropped the call + argument). Scoped to components that import `searchParams` from `@barefootjs/client`.
  - **Runtime** (`@barefootjs/perl`): new `BarefootJS::SearchParams` — a core-Perl, framework-agnostic reader. `new($query)` parses an `application/x-www-form-urlencoded` query (leading `?`, `+`/`%XX` decoding tolerated); `get($key)` returns the first value, or `undef` when absent. Because the adapters lower `??` to Perl's defined-or `//` (which coalesces only `undef`), this matches JS `??` exactly — an absent key falls back to the author's default while a present-but-empty value (`?sort=`) keeps the empty string (a closer match than the Go adapter, whose `or` lowering also coalesces `''`).
  - **Mojolicious wiring** (`@barefootjs/mojolicious`): the plugin's `before_render` hook seeds the `$searchParams` template var per request from `$c->req->query_params`, so `searchParams()` resolves the live query during SSR (the client re-reads `window.location` on hydration). A caller-set value wins (`//=`).
  - **Xslate**: the backend is framework-agnostic, so the host passes a `searchParams => BarefootJS::SearchParams->new($query)` template var (the conformance harness seeds an empty-query reader; production hosts thread their request query).

- 77974ee: Context-provider object-literal lowering for the Perl adapters (#1897):

  - `@barefootjs/jsx` exports `parseProviderObjectLiteral`, a structural (TS AST) classifier for `<Ctx.Provider value={{ … }}>` members: zero-param expression-body arrows are getters (SSR snapshot of the body), other function shapes are client-only behavior, everything else is a plain expression.
  - The Mojolicious and Xslate adapters lower object-literal provider values to Perl/Kolon hashrefs instead of refusing with BF101: getter members snapshot their body's SSR value, handler (`on[A-Z]`) and function-shaped members lower to `undef`/`nil`. Keys keep their JS names so consumer-side accesses map onto the same hashref keys.
  - `ref={fn}` props on imported components are skipped at SSR like `on*` handlers (Hono renders neither; client JS wires them at hydration).

  This un-pins the composed `site/ui` demo fixtures that were BF101-blocked on their context providers (`radio-group`, `accordion`, `dialog`, `popover`, `select`, `dropdown-menu`, `combobox`, `command`).

- 071a1a3: `<Region>` now lowers to a `bf-region` page-lifecycle boundary (spec/router.md), the smallest end-to-end proof for the router RFC's compiler-derived nested regions. Following the `<Async>` built-in precedent, the compiler recognises `<Region>` (and its self-closing form) by tag name and lowers it to a wrapper `<div>` carrying a deterministic `bf-region="<file scope>:<index>"` id — the `computeFileScope` FNV hash of the source path plus a per-file structural index. Because a layout compiles to one shared partial, every page composing it emits the _same_ id, which is what a client router matches a region on across page documents.

  The id is a static string, so all four adapters (Hono, Go template, Mojolicious, Xslate) emit byte-identical `bf-region="<id>"` markers — no per-adapter template interpolation. Covered by a cross-adapter conformance fixture (`region-boundary`) in addition to the Hono-only emit assertion in `packages/jsx`.

  Recognition is by capitalized tag name; import-scoped disambiguation, a runtime `<Region>` export, nested/sibling runtime diffing, and the scope-ownership dispose/rehydrate path are follow-ups.

- 6547370: Variable element-access + `.toFixed`, and `/* @client */`-guarded memo SSR folding (#1897, data-table):

  - `@barefootjs/jsx`: new `index-access` `ParsedExpr` kind for element access with a non-literal index (`selected()[index]`, `rows[i + 1]`). Previously refused as "Complex computed property access"; now supported and dispatched through a new `ParsedExprEmitter.indexAccess` arm. The Perl adapters disambiguate array (`->[$i]`) from hash (`->{$k}`) deref by the index's type; Xslate/Hono use the language's polymorphic `[]`; Go emits the `index` builtin.
  - `@barefootjs/jsx`: `.toFixed(digits?)` lowers as a new `array-method` across all adapters — `bf->to_fixed` / `$bf.to_fixed` (new Perl runtime helper), `bf_to_fixed` (new Go runtime helper, `fmt.Sprintf("%.*f", …)`), native `.toFixed` on Hono.
  - `@barefootjs/jsx`: `extractSsrDefaults` now folds a block-body memo through a statically-resolvable `if (cond) return …` guard, so a `/* @client */`-guarded memo (`const key = sortKey(); if (!key) return rows; … sort …`) seeds its default-state early-return value instead of `null`.
  - `@barefootjs/mojolicious`: the test harness seeds a root signal whose initial is `null` / unevaluable as `undef` (rather than skipping it), so a getter read only in a child-prop expression doesn't fault strict vars.

  With these, the composed `data-table` demo compiles clean on both Perl adapters and renders structurally byte-identical to Hono on real Mojolicious / Text::Xslate. It stays pinned in `skipJsx` on a single remaining divergence — the scope-ID of imported components inside the keyed `.map` (a hydration-scope concern tracked with #1896), not an expression-lowering gap.

### Patch Changes

- cda5316: Fix scope-ID divergence for body children of loop-item components (#1896). Both Perl adapters now reset `inLoop` before rendering body children in `renderComponent`, so nested components (e.g. `<TableCell>` inside a looped `<TableRow>`) receive `_bf_slot` for deterministic parent-scope-derived IDs matching Hono. Removes `data-table` from `skipJsx` in both adapter conformance tests.
- 1f8b1e0: Nested `render_child` calls now resolve and carry correct slot identity. Two fixes (#1897):

  - A child template rendering another imported component (AccordionTrigger → ChevronDownIcon) executed against a fresh `BarefootJS` instance whose child-renderer registry started empty — the registry is now shared with each child instance (test harnesses + `register_components_from_manifest`).
  - `render_child` now invokes the renderer as `$renderer->($props, $invoking_bf)`, and renderer closures derive the child's scope/slot identity from the caller's scope id instead of the registrant's. A grandchild now mounts as `root_s0_s0` rather than collapsing to `root_s0` and colliding `(host, slot)` pairs (#1249 slot-identity contract). Renderer contract note: unpack `@_` (`my ($props, $caller) = @_;`) — a one-argument subroutine signature (`sub ($props)`) enforces arity and will die on the second argument.

- Updated dependencies [071a1a3]
  - @barefootjs/shared@0.15.0

## 0.14.0

### Patch Changes

- @barefootjs/shared@0.14.0

## 0.13.0

### Patch Changes

- @barefootjs/shared@0.13.0

## 0.12.0

### Patch Changes

- @barefootjs/shared@0.12.0

## 0.11.0

### Patch Changes

- eb9d66a: Lower the object-rest `.map()` destructure param read via member access on all three SSR adapters, graduating the `rest-destructure-object-in-map` conformance fixture (previously pinned to BF104).

  `tasks().map(({ id, title, ...rest }) => <li>{title}:{rest.flag}</li>)` now resolves each binding against a per-item loop variable instead of refusing the destructure pattern:

  - **Go**: `{{range $_, $__bf_item0 := …}}` with `$__bf_item0.Title` / `$__bf_item0.Flag` (the `rest` binding maps to the bare range var so the member emitter renders `rest.flag` → `$__bf_item0.Flag`).
  - **Mojo**: a per-binding Perl `my` local off the item (`my $rest = $__bf_item;` so `$rest->{flag}` resolves).
  - **Xslate**: the equivalent Kolon `: my` binding locals.

  The synthetic per-item variable uses a reserved `__bf_item` name (depth-suffixed on Go) to avoid colliding with a user binding of the same name.

  Only the object-rest-via-member shape is graduated. The other three rest-destructure fixtures stay refused (BF104), because they need machinery the SSR `range`/`for` can't express inline:

  - `rest-destructure-object-spread-in-map` (`{...rest}`) needs a residual object excluding the consumed keys,
  - `rest-destructure-array-in-map` (`[a, ...t]`) needs index/slice,
  - `rest-destructure-nested-in-map` (`{ cells: [h, ...r] }`) needs nested index paths.

  A shared IR-level gate (`isLowerableObjectRestDestructure`, exported from `@barefootjs/jsx`) keeps every other shape on the existing BF104 diagnostic. It walks the whole loop subtree (elements, components, conditionals, async, providers, template literals) and refuses when the rest binding is spread or used as a bare value (`String(rest)`, `{rest}`) — those need a residual object — as well as when the loop also has a `.filter()` predicate. The Go adapter suffixes its synthetic range var with the nesting depth (`$__bf_item0`, `$__bf_item1`) so nested destructure loops don't shadow each other. Verified against real Go 1.25.6 / Mojolicious 9.35 / Text::Xslate v3.5.9; Hono reference snapshots unchanged.

- 207802f: Lower JSX `style={{ … }}` object literals to a CSS string on all three SSR adapters, graduating the `style-object-dynamic` and `style-3-signals` conformance fixtures (previously pinned to BF101 because a bare object literal in attribute position had no template form).

  A new shared `parseStyleObjectEntries` helper (`@barefootjs/jsx`) parses the object literal (wrapping in parens to force expression context, since a bare `{…}` parses as a block), kebab-cases each key (`backgroundColor` → `background-color`), and classifies each value as a static string literal or a JS expression. Each adapter assembles the CSS string with its own interpolation for dynamic values:

  - **Go**: `background-color:{{.Color}};padding:8px`
  - **Mojo**: `background-color:<%= $color %>;padding:8px`
  - **Xslate**: `background-color:<: $color :>;padding:8px`

  Each value expression is pre-checked with `isSupported`, so an unsupported value (or an unsupported object shape — spread, shorthand, computed key) keeps the existing BF101 refusal rather than emitting partial output.

  Static CSS key/value segments are HTML-attribute escaped before being inlined into the `style="…"` attribute (a value like `'"'` would otherwise break the attribute quoting / inject markup); dynamic values are escaped by each engine's own attribute context. The shared `cssKebabCase` also special-cases the `ms` vendor prefix (`msTransform` → `-ms-transform`) and is now reused by the compile-time static-style serializer so both paths agree. Verified against real Go 1.25.6 / Mojolicious 9.35 / Text::Xslate v3.5.9; Hono reference snapshots unchanged.

- Updated dependencies [07b95ad]
- Updated dependencies [7079ca0]
- Updated dependencies [1919a0c]
  - @barefootjs/shared@0.11.0

## 0.10.1

### Patch Changes

- @barefootjs/shared@0.10.1

## 0.10.0

### Patch Changes

- @barefootjs/shared@0.10.0

## 0.9.6

### Patch Changes

- @barefootjs/shared@0.9.6

## 0.9.5

### Patch Changes

- @barefootjs/shared@0.9.5

## 0.9.4

### Patch Changes

- @barefootjs/shared@0.9.4

## 0.9.3

### Patch Changes

- 46d1a0d: Add `override` modifier to `renderAsync` in the Go-template, Mojolicious
  and Xslate adapters. Required by Deno's stricter `noImplicitOverride`
  default — without it `deno publish` (and `deno check`) fail with TS4114
  since `renderAsync` is provided as a concrete fallback on `BaseAdapter`,
  not declared abstract. No runtime change — `override` is a type-only
  annotation.
- 3fda4d5: `scripts/jsr-publish.ts`: drop dev-tooling-only export keys (`./build`,
  `./test-render`) and `bun:`-only conditions from the generated JSR
  manifests.

  These entries are Bun-runtime-shaped (test-render uses `Bun.*` /
  `import.meta.dir` directly; the per-adapter build helpers are wired
  for the `bf` CLI which ships as an npm executable) and never load
  cleanly under Deno's type-checker. They were the residual cause of
  `deno publish` type-check failures even after #1792 fixed import
  extensions — JSR was being asked to publish files it had no business
  type-checking against Deno's runtime.

  The npm-published surface is unchanged — these exports remain
  available to Bun / Node consumers exactly as before.

- 03c7a3c: Propagate SSR context (`<Ctx.Provider value>` → `useContext`) on the Mojolicious and Text::Xslate adapters, graduating the `context-provider` conformance fixture to Hono parity.

  Both adapters previously emitted a child template that read an un-seeded consumer variable (`$theme`), so the provider value never reached the descendant — the fixture was skipped (Go already implemented this in #1768; the Perl side was a deferred follow-up).

  The Perl runtime now mirrors the client `provideContext` / `useContext`:

  - `BarefootJS.pm` gains `provide_context` / `revoke_context` / `use_context`, backed by a package-level value stack. SSR rendering is synchronous and the provider's push/pop are perfectly balanced, so the stack always unwinds at the end of each provider subtree — and a package global (rather than `$c->stash` or the backend) is the one store reliably shared between a parent template and the child templates it renders via `render_child` (the Xslate backend runs with `c => undef`; the Mojo path lazily builds a backend per instance).
  - **Mojo**: `emitProvider` brackets the children with `<% bf->provide_context('Ctx', <value>); %>` … `<% bf->revoke_context('Ctx'); %>`, and each `useContext` consumer is seeded with `% my $x = bf->use_context('Ctx', <default>);`.
  - **Xslate**: same, using the inline `<: $bf.provide_context(...) :>` / `<: $bf.revoke_context(...) :>` form (both return `''`, so the interpolation emits nothing) and a `: my $x = $bf.use_context('Ctx', <default>);` line-statement seed.

  Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

- f00e74d: Compute prop/signal-derived memos at SSR time on the Mojolicious and Text::Xslate adapters, graduating the `props-reactivity-comparison` conformance fixture to Hono parity.

  A memo whose body isn't statically foldable — e.g. `createMemo(() => props.value * 10)` — gets a `null` static SSR default from `extractSsrDefaults` (a bare prop access resolves to `undefined`). The Perl SSR model seeds child memos from those static defaults, so `$displayValue` was never declared and the child rendered empty (Go matches Hono because it generates a child constructor that computes the memo from the passed prop; the Perl static path had no equivalent — the reason both adapters skipped the fixture).

  Each adapter now seeds such memos in-template from the already-seeded prop/signal vars:

  - **Mojo**: `% my $displayValue = $value * 10;`
  - **Xslate**: `: my $displayValue = $value * 10;`

  The seed is emitted only when the memo's static default is `null` (statically-foldable memos stay on the existing ssr-defaults path) and when every variable the lowered expression references is already in scope (props params + signals + prior memos), so a memo over an out-of-scope binding stays on the null path rather than tripping Perl strict mode. Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

  The memo body is extracted with a new AST-backed `extractArrowBodyExpression` helper exported from `@barefootjs/jsx` (it parses the `() => …` computation with the TypeScript parser and returns the body node text), replacing a brittle `^\(...\)\s*=>` regex that desynced on parameter defaults containing calls or nested-arrow bodies. Shared by both Perl adapters.

- 42e0ed9: Graduate the `toggle-shared` conformance fixture to Hono parity on the Mojolicious and Text::Xslate adapters — a keyed `.map` of sibling `ToggleItem` children, each with a per-item prop-derived signal. Three gaps were closed (#1297):

  1. **Prop-derived signal SSR seeding.** A signal whose init derives from a prop (`createSignal(props.defaultOn ?? false)`) is now seeded in-template from the passed prop (`% my $on = ($defaultOn // 0);` / `: my $on = ($defaultOn // 0);`), so a loop child honours its own per-item prop instead of the static default. The lowering is gated by `isSupported` (object/array/constant inits never reach `convertExpression*`, so they don't record a spurious BF101 and keep their existing ssr-defaults seeding) and skipped on Text::Xslate for a same-name signal (Kolon can't express `: my $x = … $x …`; those stay on the harness/manifest seeding, which already resolves them from the prop).

  2. **Loop-child scope id.** A loop child now gets a fresh `<ComponentName>_<rand>` scope id (the PascalCase component name) instead of a parent-slot id, matching the Hono reference (`normalizeHTML` canonicalises `<ComponentName>_<rand>` → `<ComponentName>_*`).

  3. **`data-key`.** The JSX `key` (a reserved prop) now lands as `data-key="…"` on the child scope root, for keyed-loop reconciliation parity. `BarefootJS.pm` gains a `_data_key` field + `data_key_attr` helper; `render_child` sets it from the `key` prop; the component root emits it (`bf->data_key_attr` / `$bf.data_key_attr()`), so non-keyed renders add nothing.

  Note: prop-derived signals/memos are now computed in-template from the props they derive from, so a host seeds the _prop_ (e.g. `initial`) rather than the signal value directly. Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

  - @barefootjs/shared@0.9.3

## 0.9.2

### Patch Changes

- f63ece5: Honour the fixture `componentName` in the Go / Mojolicious / Xslate SSR test-render harnesses, and graduate the `props-reactivity-comparison` conformance fixture on the Go adapter.

  The three SSR test-renderers picked their entry-point IR by default-export → first-exported → first IR, ignoring the requested `componentName`. For a multi-export source (`ReactiveProps.tsx` exports both `ReactiveProps` and `PropsReactivityComparison`) this always rendered the first export, so the `PropsReactivityComparison` fixture compared the wrong component against the Hono reference. Each renderer now selects the IR whose `componentName` matches the requested name first (mirroring the Hono reference's selection), falling back to the previous heuristics for single-export sources.

  With the correct component selected, `props-reactivity-comparison` renders byte-for-byte against the Hono reference on **Go** (the generated child constructors compute the `displayValue = props.value * 10` memo from the passed prop), so it is unskipped there.

  It stays skipped on **Mojolicious / Xslate**: the child memo `displayValue = props.value * 10` is prop-derived, so `extractSsrDefaults` yields `null` and the Perl SSR model — which seeds child memos from those static defaults — never declares `$displayValue` (Kolon renders it empty; Mojo aborts under strict mode). The skip rationales are refreshed to describe this real failure mode, and the stale `toggle-shared` / `children-jsx-expression` rationales are corrected to match current behaviour (Go drops a hoisted `children={<span/>}` body rather than emitting it as literal text; `toggle-shared`'s loop-child slice types as `[]any` not `[]ToggleItemInput`). Hono reference snapshots are unchanged.

  - @barefootjs/shared@0.9.2

## 0.9.1

### Patch Changes

- 6bd31dd: Drop the vestigial `@barefootjs/perl` npm dependency from the Mojolicious and Xslate adapters. The TS adapters never import the Perl runtime as JS — `BarefootJS.pm` is resolved at the Perl layer (each `cpanfile`'s `requires 'BarefootJS'` for CPAN consumers, and `prove -I ../adapter-perl/lib` / a cpanm-installed core in CI), while the TS `test-render` locates it through a relative `../../adapter-perl/lib` path. Version lock-step is already guaranteed by the changesets `fixed` group, so the npm dependency carried no weight. Keeping it made the generated JSR manifests reference a `jsr:@barefootjs/perl` that will never exist on JSR (the Perl distribution ships `lib/*.pm`, no TS exports) and pulled a JS-less package into npm installs.

  The JSR publish script (`scripts/jsr-publish.ts`) now also only emits a `jsr:` specifier for scoped siblings that are themselves JSR-published, so a future cross-language sibling can't silently re-introduce a dangling import.

  - @barefootjs/shared@0.9.1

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

### Patch Changes

- 52ec729: Bring the `switch` site/ui primitive to SSR conformance parity across the Go, Mojolicious, and Xslate template adapters.

  `switch` assembles its track/thumb classes in function-scope plain consts (`trackClasses`, `thumbClasses`) rather than a `Record`-indexed memo, so it needs no `Record` SSR lowering — only two gaps blocked cross-adapter parity:

  - **Function-scope const prop enumeration.** `augmentInheritedPropAccesses` (`@barefootjs/jsx`) previously scanned memos, signals, init statements, effects, and template attributes for inherited `props.X` reads, but not function-scope const initializers. The `props.className` read inside `const trackClasses = \`… ${props.className ?? ''}\``was therefore never enumerated, so the generated struct/stash had no field to bind a caller's`className`to. It now also scans non-module local consts (module consts can't reference the function-scoped`props`, so they're skipped).

  - **`[...].join(' ')` module-const inlining on the Perl adapters.** Module consts assembled as `const stateClasses = ['[&[data-state=…]]:…', …].join(' ')` were emitted as references (`$trackStateClasses`) to bindings that don't exist server-side. A new shared `evalStringArrayJoin` helper statically evaluates the join and inlines the flattened string byte-for-byte, matching the Hono reference and the Go adapter's existing private behaviour. Wired into the Mojolicious and Xslate `parsePureStringLiteral` module-const collectors.

  `switch` is unskipped on all three adapter conformance suites. Hono reference snapshots are unchanged.

- 0cb8081: Bring the `toggle` site/ui primitive to SSR conformance parity across the Go, Mojolicious, and Xslate template adapters.

  `toggle`'s `classes` is a block-bodied `createMemo` that indexes module-scope `Record<T, string>` maps by a memo-local key with a default: `const variant = props.variant ?? 'default'; … ${variantClasses[variant]} ${sizeClasses[size]} …`. Lowering it to an SSR value required three extensions:

  - **`parseRecordIndexAccess` (`@barefootjs/jsx`)** gains an optional key resolver so the index key can be a memo-local const (resolved to its underlying prop + `?? '<lit>'` default), not only a bare prop. The result now carries that `defaultKey`. The resolver takes precedence over the same-named prop, since only the local binding carries the fallback.

  - **Go adapter** template-literal memo path now handles block-bodied arrows (collecting leading `const X = props.Y ?? 'lit'` key bindings, then resolving the single returned template literal) and emits `recordConst[key]` as an inline `map[string]string{…}[fmt.Sprint(in.Field)]`. When the key has a `'default'` fallback, the map also maps the empty key `""` to that default entry's value, so an unset prop (Go zero value `""`) renders the default instead of an empty string — matching Hono's `props.X ?? 'default'` runtime evaluation. `inferMemoType` recognises a template-literal memo as `string` (so the class-string `/` in `ring-ring/50` no longer trips the arithmetic-int heuristic).

  - **`extractSsrDefaults` (`@barefootjs/jsx`)**, the Mojo / Xslate SSR stash seed, now statically evaluates block-bodied arrows (leading `const` declarations into a local scope, then the `return` expression) and indexes a resolved object / array with a resolved scalar key, so the seeded `classes` is a concrete string. The Xslate adapter consumes this through the same SSR-seed path as Mojo.

  Also adds an HTML character-reference canonicalisation to the shared `normalizeHTML` conformance helper: a literal `"` in an attribute value (the `[class*="size-"]` in `toggle`'s base classes) is escaped as the named `&quot;` by Hono but as the numeric `&#34;` by Go's `html/template`. Both decode to the same character, so the interchangeable numeric (decimal + hex) forms are now collapsed to one canonical named form on both sides of the comparison — adapter-neutral, same motivation as the existing boolean-attribute / void-element canonicalisation.

  `toggle` is unskipped on all three adapter conformance suites. Hono reference snapshots are unchanged.

- 6561b34: Bring the Text::Xslate (Kolon) adapter to parity with the Mojolicious adapter on the Phase 2b `textarea` and `checkbox` conformance fixtures, which it previously skipped.

  Ported (in Kolon form) from the Mojo adapter:

  - **Conditional inline-object spread** — `{...(cond ? { 'aria-describedby': x } : {})}` (and the function-scope local-const form `const sizeAttrs = size ? { ... } : {}; {...sizeAttrs}`) now lowers to a Kolon inline ternary of hashrefs through `$bf.spread_attrs(...)` instead of raising `BF101`.
  - **`Record<staticKeys, scalar>[propKey]` spread value** — CheckIcon's `sizeMap[size]` lowers via the shared `parseRecordIndexAccess` to an inline bracket-indexed Kolon hashref `{ 'sm' => 16, ... }[$size]`. Note: Kolon indexes a hashref literal with bracket syntax `{…}[$key]`, not Perl's arrow-deref `{…}->{$key}` (which Kolon's parser rejects).
  - **Nullish optional-attribute omission** — an optional, no-default, nillable prop (e.g. textarea's `rows`) is now guarded with a Kolon `: if (defined $rows) { … : }` block so the attribute drops when unset rather than rendering `rows=""`.
  - **Props-object inherited-attribute enumeration** — `function Checkbox(props: CheckboxProps)` now calls the shared `augmentInheritedPropAccesses(ir)` so inherited bare optional attributes (`id={props.id}`) get the `defined`-guard.
  - **Hyphenated child rest-bag routing** — a hyphenated child prop name (`<CheckIcon data-slot="checkbox-indicator" />`) is now quoted in the `render_child` hashref (`'data-slot' => …`); an unquoted key parses as subtraction in Kolon.

  The test renderer now defers the child-compile error gate and re-checks only the components a fixture transitively references, so a sibling source file that exports an unreferenced component which legitimately can't lower to Kolon (e.g. `../icon`'s generic `Icon`, which splats `{...props}` onto child components — no Kolon form) no longer blocks a fixture that never renders it.

- Updated dependencies [848896b]
  - @barefootjs/perl@0.9.0
  - @barefootjs/shared@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [3ed9659]
  - @barefootjs/perl@0.8.0
  - @barefootjs/shared@0.8.0

## 0.7.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [ac91bc6]
- Updated dependencies [199644e]
  - @barefootjs/perl@0.7.0
  - @barefootjs/shared@0.7.0
