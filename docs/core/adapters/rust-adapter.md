---
title: Rust Adapter
description: Render BarefootJS components from Rust via minijinja — no framework required (axum, actix-web, warp).
---

# Rust Adapter

`@barefootjs/rust` compiles components to minijinja templates (`.j2`) rendered by the `barefootjs` crate over a [`minijinja::Environment`](https://docs.rs/minijinja). axum, actix-web, warp or bare `hyper` all work the same way.

## Install

```sh
npm install @barefootjs/rust
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/rust/vite'

export default defineConfig({
  plugins: barefoot({ components: ['components'], templates: 'dist/templates' }),
})
```

Add the crate as a path dependency on the npm package's `runtime/` directory:

```toml
[dependencies]
barefootjs = { path = "node_modules/@barefootjs/rust/runtime" }
```

## Render from your server

Always build the `Environment` with `build_environment`. It sets `ChainableUndefined`, `trim_blocks`/`lstrip_blocks`, forced HTML auto-escaping and a formatter that escapes and formats numbers the way the other adapters do; a hand-built `Environment` renders differently. Each request gets a `RenderSession`, and `BfInstance::root` is the `bf` value for the root component:

```rust
use axum::{routing::get, Router};
use barefootjs::{backend_minijinja, BfInstance, JsValue, RenderSession};
use minijinja::Environment;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

async fn counter(env: Arc<Environment<'static>>) -> axum::response::Html<String> {
    let session = RenderSession::new();
    let root = BfInstance::root(Arc::clone(&session));
    let vars = JsValue::Object(BTreeMap::from([("initial".to_string(), JsValue::Number(0.0))]));

    let body = backend_minijinja::render_named(&env, "counter", root.as_mj_value(), &vars).unwrap();
    axum::response::Html(format!("<!doctype html><body>{body}{}</body>", root.scripts()))
}

#[tokio::main]
async fn main() {
    let env = Arc::new(backend_minijinja::build_environment(&PathBuf::from("dist/templates")));
    let app = Router::new().route("/", get(move || counter(env.clone())));
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
```

To keep the app's own templates and embed components inside them, give the session the build manifest and call `bf.island` from the host template. Put the host templates on the same `Environment` path as the compiled ones:

```rust
use barefootjs::load_manifest;
use std::path::Path;

let manifest = Arc::new(load_manifest(Path::new("dist/templates/manifest.json")).unwrap());

// per request
let session = RenderSession::new();
session.set_manifest(Arc::clone(&manifest));
let root = BfInstance::root(Arc::clone(&session));
let body = backend_minijinja::render_named(&env, "entries", root.as_mj_value(), &vars).unwrap();
```

```jinja
{% for entry in entries %}
  <h2>{{ entry.title }}</h2>
  {{ bf.island('LikeButton', {'id': entry.id, 'initial': entry.likes}) }}
{% endfor %}
{{ bf.scripts() }}
```

Each call is its own hydration root with its own scope id; every island's scripts land in the session's one `bf.scripts()` output. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

## Scope ids

The runtime names every instance itself: a `bf-s` id is derived from the instance's position (`Name_` plus six base36 characters), so rendering the same page twice gives the same ids and two islands of one component get different ones. `BfInstance::root(session)` takes no id, and the old `RenderSession::next_rand_hex6` is gone: the component's own template mints its root id first thing (`{% set bf = bf.client_root('Name') %}`), from its name and the session's used-set, so roots of one name are told apart by render order. A host that writes a root's markup by hand asks for one with `session.mint_root("Name")`. A client component rendered inside a `<Region>` (or another unit) of its host is its own hydration root; passing it a signal or memo value, or a function, fails the render with an error naming the component, the prop and the unit (see [Scope ids](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md)). A hand-written template that renders children with `bf.render_child` starts with the same `{% set bf = bf.client_root('Name') %}` (or `server_root`) line a compiled one does.

## Notes

- Template names are the snake_cased component name: `UserCard` → `user_card.j2`.
- Props are `JsValue`s (a JSON-shaped value type); numbers are `f64`.
- Child components are resolved from the `manifest.json` that `vite build` writes next to the templates — `register_components_from_manifest` on the session; see `src/render.rs` in the axum example.
- The crate depends on `minijinja`, `serde` and `serde_json` only.

Example: [`integrations/axum`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/axum).
