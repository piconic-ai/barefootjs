---
title: Ruby Adapter
description: Render BarefootJS components from Ruby via ERB — runs under any Rack app (Sinatra, Rails).
---

# Ruby Adapter

`@barefootjs/erb` compiles components to ERB templates rendered by a small Ruby runtime (`BarefootJS`) over stdlib `ERB`. No web framework is required; it runs under any Rack app.

## Install

```sh
npm install @barefootjs/erb
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/erb/vite'

export default defineConfig({
  plugins: barefoot({ components: ['components'], templates: 'dist/templates' }),
})
```

## Render from your server

Vendor `lib/` (`barefoot_js.rb` and the `barefoot_js/` directory) from the npm package into your app. The runtime depends only on Ruby stdlib (`erb`, `json`).

```ruby
require 'json'
require 'barefoot_js'
require 'barefoot_js/backend/erb'

backend = BarefootJS::Backend::Erb.new(path: 'dist/templates')
manifest = JSON.parse(File.read('dist/templates/manifest.json'), symbolize_names: true)

bf = BarefootJS::Context.new(backend, manifest: manifest)
body = bf.island('Counter', initial: 0)
html = "<!doctype html><body>#{body}#{bf.scripts}</body>"
```

Create one `Context` per request. `island` also works from the app's own ERB templates, so an existing page can embed components where it needs them. Render the host template with the same `bf`:

```erb
<% entries.each do |entry| %>
  <h2><%= bf.h(entry[:title]) %></h2>
  <%= bf.island('LikeButton', id: entry[:id], initial: entry[:likes]) %>
<% end %>
<%= bf.scripts %>
```

Each call is its own hydration root; every island's scripts land in the one `bf.scripts` output. The return value is `html_safe?`, so Rails views print it without `raw`. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

The runtime names every instance itself: a `bf-s` id is derived from the instance's position (`Name_` plus six base36 characters), so rendering the same page twice gives the same ids and two islands of one component get different ones. Nothing in the host passes a scope id, and `Context#_scope_id` is only for pinning an id in a test. A host that renders several roots of one response calls `bf.new_root` for each, which shares the page's scripts, child renderers and ids already taken; a hand-written child renderer builds its child with `caller.child_context` (see [Scope ids](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md)).

## Notes

- Stdlib ERB does not auto-escape, so the compiled templates call `bf.h(...)` wherever escaping is needed. There is no separate raw-output tag: `<%= %>` prints both escaped and already-safe values.
- Each template receives two locals: `bf` (the `BarefootJS::Context` for this render) and `v` (a symbol-keyed Hash holding every prop, signal and memo the template references), e.g. `<%= bf.h(v[:count]) %>`.
- Props and other values are JSON-shaped Ruby data with symbol keys.
- `Backend::Erb.new` takes `cache: false` to re-read templates on every request in development and `json_encoder:` to swap the JSON serializer.

Examples: [`integrations/sinatra`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/sinatra) and [`integrations/rails`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/rails).
