---
"@barefootjs/perl": minor
"@barefootjs/mojolicious": minor
"@barefootjs/xslate": minor
"@barefootjs/erb": minor
"@barefootjs/jinja": minor
"@barefootjs/php": minor
"@barefootjs/twig": minor
"@barefootjs/blade": minor
"@barefootjs/go-template": minor
"@barefootjs/rust": minor
"@barefootjs/pebble": minor
---

Add `island(name, props)` to the Perl runtime: render a compiled component as a self-contained island inside a template the host app already renders (partial adoption). Each call assigns a fresh scope id, records the props for `bf-p`, seeds the component's `ssrDefaults` from the build manifest, and shares the request's script / preload / portal collectors, so one `scripts` in the layout emits each asset once. It returns the engine's raw-HTML value, so `<%= bf->island('LikeButton', id => 1) %>` (Mojolicious) and `<: $bf.island('LikeButton', { id => 1 }) :>` (Kolon) work from a host template with no app-side helper. `Mojolicious::Plugin::BarefootJS` supplies the manifest to the `bf` helper; an Xslate/PSGI host passes `manifest => $hashref` to `BarefootJS->new`.

The Ruby (`BarefootJS::Context#island`, returning an `html_safe?` string so a Rails view emits it as-is) and Python (`BarefootJS.island`, returning `Markup`) runtimes gain the same operation; pass the parsed manifest as `Context.new(backend, manifest: ...)` / `BarefootJS(None, {"backend": ..., "manifest": ...})`.

The PHP runtime (`BarefootJS::island`) returns Twig `Markup` / Blade `HtmlString`; pass the decoded manifest as `new BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest])`. The first island promotes the page's script / preload / portal collectors to `ArrayObject`, so they are shared by reference without the host seeding them.

The Go runtime gains `bf.Islands` (`NewIslands`, `ScriptTags`, `PortalTags`), `Renderer.Island(name, props, islands)` and a `bf_island` function in `TemplateFuncMap(root)`: `{{bf_island "LikeButton" .Like $.Islands}}` renders a copy of the component's Props (built with its generated constructor, which seeds defaults and the `bf-p` payload) as its own hydration root into the request's shared collectors.

The Rust runtime gains `bf.island(name, props)` as a template method: give the request's `RenderSession` the manifest with `session.set_manifest(Arc<JsValue>)` (and optionally `set_request_query`), and the island renders into the session's shared collectors.

The Java runtime gains `Bf.island(name[, props])`, returning a Pebble `SafeString`: `{{ bf.island('LikeButton', {'id': 1}) }}` renders the component as its own hydration root through `Bf.newRoot`, sharing the page's collectors, with `ssrDefaults` from the manifest passed to `new Bf(scopeId, engine, manifest)`.

In every runtime that resolves islands against the build manifest, the first island of a request registers every component the manifest lists as a child renderer (each export's own `components` row: template and `ssrDefaults`), so an island whose template calls `render_child` for a component from its own source file (`ToggleItem` in `Toggle.tsx`) or one imported from another file renders without hand-registering it. A renderer the request already holds under that name is kept. Rust's `register_components_from_manifest` and Java's `ManifestLoader.loadFromBuildManifest` now read the row named after each entry instead of the file's first export, and Java's `ChildMeta` carries the build's template path (`ui/button/Button`), so `island` and `render_child` load the file Vite wrote rather than a snake_case alias. Ruby accepts a manifest parsed without `symbolize_names`.

Go's `Island` renders a deep copy of the props under a fresh scope id on every call and re-identifies every instance in it: ids the generated constructor derived from an ancestor follow it, ids it minted on its own (loop rows) are minted again, so one Props value rendered twice gives two hydration roots that share no scope id. A manifest-registered child without a slot id is scoped by its export name (`Chip_<suffix>`), not its template path, so the client hydrates it.
