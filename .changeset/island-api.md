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

In every runtime that resolves islands against the build manifest, the components that share a source file with the island (`ToggleItem` for `Toggle`, both exported from `Toggle.tsx`) are registered as its children with their own `ssrDefaults`, so an island whose template calls `render_child` for a sibling renders without hand-registering that child. A renderer the request already holds under that name is kept. The Java `ManifestLoader.loadFromBuildManifest` now reads each export's own `components` row the same way.
