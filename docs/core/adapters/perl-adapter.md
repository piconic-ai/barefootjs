---
title: Perl Adapter
description: Render BarefootJS components from Perl — one runtime with Mojolicious and Text::Xslate (PSGI/Plack) backends.
---

# Perl Adapter

Two packages compile components to Perl templates and share one runtime (`BarefootJS`): `@barefootjs/mojolicious` emits Mojolicious EP (`.html.ep`) and `@barefootjs/xslate` emits Text::Xslate Kolon (`.tx`), which runs under any PSGI/Plack app with no framework.

Scaffold a runnable starter:

```sh
npm create barefootjs@latest -- --adapter mojo     # Mojolicious
npm create barefootjs@latest -- --adapter xslate   # Plack/Starman + Text::Xslate
```

## Install

```sh
npm install @barefootjs/mojolicious   # or @barefootjs/xslate
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/mojolicious/vite' // or '@barefootjs/xslate/vite'

export default defineConfig({
  build: { outDir: 'dist/client' },
  plugins: barefoot({ components: ['components'], templates: 'dist/templates' }),
})
```

## Render from your server

**Mojolicious.** Load `Mojolicious::Plugin::BarefootJS`. It registers a `bf` helper (backed by `BarefootJS::Backend::Mojo`) that the generated templates call, and the templates render like any other `.html.ep`:

```perl
use Mojolicious::Lite -signatures;

plugin 'BarefootJS';
app->renderer->paths->[0] = app->home->child('dist/templates');

get '/' => sub ($c) {
    $c->render(template => 'Counter', layout => 'default', initial => 0);
};

app->start;
```

Print `<%== $c->bf->scripts %>` before `</body>` in the layout.

To keep the app's own templates and render components inside them, call the helper's `island` method. The plugin hands it the build manifest (`manifest_path`, default `dist/templates/manifest.json`), so omitted props take the component's defaults:

```perl
get '/entries' => sub ($c) {
    $c->render(template => 'entries', entries => load_entries());
};
```

```html
% for my $entry (@$entries) {
  <h2><%= $entry->{title} %></h2>
  <%= bf->island('LikeButton', { id => $entry->{id}, initial => $entry->{likes} }) %>
% }
<%== bf->scripts %>
```

Each call renders its own hydration root, and every island's scripts land in the one `bf->scripts` output. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

**Text::Xslate (PSGI/Plack).** The backend is a plain `Text::Xslate` instance, so any PSGI app can render:

```perl
use BarefootJS;
use BarefootJS::Backend::Xslate;
use JSON::PP qw(decode_json);

my $backend = BarefootJS::Backend::Xslate->new(path => ['dist/templates']);

my $manifest = do {
    open my $fh, '<:raw', 'dist/templates/manifest.json' or die $!;
    decode_json(do { local $/; <$fh> });
};

my $app = sub {
    my $bf = BarefootJS->new(undef, { backend => $backend, manifest => $manifest });
    my $body = $bf->island('Counter', { initial => 0 });
    my $html = "<!doctype html><body>$body" . $bf->scripts . '</body>';
    return [200, ['Content-Type' => 'text/html; charset=utf-8'], [$html]];
};
```

## Scope ids

The runtime names every instance itself: a `bf-s` id is derived from the instance's position (`Name_` plus six base36 characters), so rendering the same page twice gives the same ids and two islands of one component get different ones. Nothing in the host passes a scope id, and the old `scope_id_suffix` helper and `_scope_id` stash key are gone. A host that renders several roots of one response renders each with `island` (or shares one runtime between them with `share_with`), which keeps the page's scripts, child renderers and ids already taken. A hand-written child renderer builds its child with `$bf->child_of($caller_bf, $props)` instead of constructing a `BarefootJS` itself. A client component rendered inside a `<Region>` (or another unit) of its host is its own hydration root; passing it a signal or memo value raises an error at render, in both backends (see [Scope ids](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md)).

## Notes

- CPAN distributions: `BarefootJS` (the runtime, core Perl only), `BarefootJS-Backend-Xslate` (adds `Text::Xslate`), and `Mojolicious-Plugin-BarefootJS` (adds `Mojolicious`). The JS toolchain is needed at build time only.
- EP escapes `<%= %>` and prints raw with `<%== %>`; Kolon auto-escapes `<: :>`, and helpers that emit markup return `mark_raw` values.
- Dev auto-reload: `vite dev` rewrites `dist/.dev/build-id` after every rebuild and `BarefootJS::DevReload` pushes a reload over SSE. Mojolicious: `plugin 'BarefootJS::DevReload'` and `%== bf_dev_snippet` before `</body>`. Plack: mount `BarefootJS::DevReload->to_app(dist_dir => 'dist')` at an endpoint and print `BarefootJS::DevReload->snippet('/_bf/reload')` in the layout; use a prefork server (Starman) in dev. Both are no-ops in production.
- Disable the template cache in development (`xslate_options => { cache => 0 }`, or `app->renderer->cache->max_keys(0)` in Mojolicious) so rebuilt templates render on the next request.

Examples: [`integrations/mojolicious`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/mojolicious) and [`integrations/xslate`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/xslate).
