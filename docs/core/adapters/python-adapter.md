---
title: Python Adapter
description: Render BarefootJS components from Python via Jinja2 — no framework required (Flask, Django, FastAPI, bare WSGI).
---

# Python Adapter

`@barefootjs/jinja` compiles components to Jinja2 templates (`.jinja`) rendered by a small Python package (`barefootjs`) over a plain `jinja2.Environment`. Flask, Django, FastAPI or bare WSGI all work the same way.

## Install

```sh
npm install @barefootjs/jinja
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/jinja/vite'

export default defineConfig({
  plugins: barefoot({ components: ['components'], templates: 'dist/templates' }),
})
```

## Render from your server

Vendor `python/barefootjs/` from the npm package into your app; its only dependency is `jinja2`.

```python
import json

from barefootjs import BarefootJS
from barefootjs.backend_jinja import JinjaBackend

backend = JinjaBackend(paths=["dist/templates"])
with open("dist/templates/manifest.json") as f:
    manifest = json.load(f)

bf = BarefootJS(None, {"backend": backend, "manifest": manifest})
body = bf.island("Counter", {"initial": 0})
html = f"<!doctype html><body>{body}{bf.scripts()}</body>"
```

Create one `BarefootJS` per request. `island` also works from the app's own Jinja templates, so an existing page can embed components where it needs them. Render the host template with the same `bf`:

```jinja
{% for entry in entries %}
  <h2>{{ entry.title }}</h2>
  {{ bf.island('LikeButton', {'id': entry.id, 'initial': entry.likes}) }}
{% endfor %}
{{ bf.scripts() | safe }}
```

Each call is its own hydration root; every island's scripts land in the one `bf.scripts()` output. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

The templates assume four `Environment` settings. `JinjaBackend` applies all four by default when constructed with `paths=`; set all four yourself when you hand it a pre-built `Environment` via `env=` instead:

| Setting | Why |
|---------|-----|
| `autoescape=True` | Templates rely on engine escaping; helpers that emit markup return `Markup`. |
| `undefined=ChainableUndefined` | A missing nested attribute (`missing.deep`) renders empty instead of raising. |
| `trim_blocks=True` | `{% … %}` tags sit on their own source line; without this every tag leaks a newline into the HTML. |
| `lstrip_blocks=True` | Same for the indentation before each tag. |

## Scope ids

The runtime names every instance itself: a `bf-s` id is derived from the instance's position (`Name_` plus six base36 characters), so rendering the same page twice gives the same ids and two islands of one component get different ones. A host never passes a scope id. A host that renders several roots of one response shares the page's scripts and used ids with `root.share_with(island)`; a hand-written child renderer builds its child with `bf.child_of(caller, props)` instead of constructing a `BarefootJS` itself. A client component rendered inside a `<Region>` (or another unit) of its host is its own hydration root; passing it a signal, a memo value or a function raises a `TypeError` at render (see [Scope ids](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md)).

## Notes

- Template names are the snake_cased component name: `UserCard` → `user_card.jinja`.
- `render_named` mangles prop names that collide with Jinja/Python reserved words, so a prop named `class` or `none` still works.
- Interpolations and conditions route through `bf.string(...)` / `bf.truthy(...)` so the template follows JS truthiness and stringification, not Python's.
- In development pass `"auto_reload": True, "cache_size": 0` in `environment_options` so rebuilt templates render on the next request.

Examples: [`integrations/flask`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/flask), [`integrations/fastapi`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/fastapi) and [`integrations/django`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/django).
