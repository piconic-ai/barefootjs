---
title: Java Adapter
description: Render BarefootJS components from Java via Pebble — no framework required (Spring Boot, Ktor, plain Servlet apps).
---

# Java Adapter

`@barefootjs/pebble` compiles components to [Pebble](https://pebbletemplates.io/) templates (`.peb`) rendered by a small Java runtime (`dev.barefootjs.pebble`) over a plain `PebbleEngine`. Spring Boot, Ktor or a plain Servlet app all work the same way.

## Install

```sh
npm install @barefootjs/pebble
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/pebble/vite'

export default defineConfig({
  plugins: barefoot({ components: ['components'], templates: 'src/main/resources/templates' }),
})
```

The runtime is not published to Maven Central. Vendor the `java/` sources from the npm package into your Gradle or Maven build (or include its Gradle project as a composite build); its one dependency is `io.pebbletemplates:pebble`.

## Render from your server

```java
import dev.barefootjs.pebble.Bf;
import dev.barefootjs.pebble.ManifestLoader;
import dev.barefootjs.pebble.ext.JsLogicalExtension;
import dev.barefootjs.pebble.ext.SetBlockExtension;
import io.pebbletemplates.pebble.PebbleEngine;
import io.pebbletemplates.pebble.loader.FileLoader;

import java.nio.file.Path;
import java.util.Map;

FileLoader loader = new FileLoader("/abs/path/to/src/main/resources/templates");
loader.setSuffix(".peb");
PebbleEngine engine = new PebbleEngine.Builder()
    .loader(loader)
    .strictVariables(false)
    .extension(new SetBlockExtension())
    .extension(new JsLogicalExtension())
    .build();

var manifest = ManifestLoader.loadFromBuildManifest(
    Path.of("/abs/path/to/src/main/resources/templates/manifest.json"));

Bf bf = new Bf(engine, manifest); // one per request
String body = bf.island("Counter", Map.of("initial", 0)).toString();
String html = "<!doctype html><body>" + body + bf.scripts() + "</body>";
```

`island` also works from the app's own Pebble templates, so an existing page can embed components where it needs them. Evaluate the host template with the same `bf`:

```twig
{% for entry in entries %}
  <h2>{{ entry.title }}</h2>
  {{ bf.island('LikeButton', {'id': entry.id, 'initial': entry.likes}) }}
{% endfor %}
{{ bf.scripts() | raw }}
```

Each call is its own hydration root; every island's scripts land in the one `bf.scripts()` output. Two islands of one name get their ids from the order they render in, so a page that needs the same ids on every request renders its islands sequentially, in page order (a host that renders sibling roots on several threads, or out of order, gets ids that follow that order). The result is a Pebble `SafeString`, so it needs no `raw`. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

Four settings are required. `strictVariables(false)` lets a missing prop render empty instead of throwing. `SetBlockExtension` adds the `{% set name %}…{% endset %}` block-capture form that stock Pebble lacks; children and slots do not render without it. `JsLogicalExtension` adds the `||` / `&&` operators the templates use for a JS `a || b` / `a && b` in a value position, which yield an operand by JS truthiness (Pebble's own `or` / `and` yield a boolean); a template that uses one fails to parse without it. The `bf` context entry is `Bf(engine, manifest)` (there is no scope-id argument: the runtime mints every `bf-s` from where the component renders, so the same page renders to the same ids on every request): the engine resolves component templates for `island` and `render_child`, and the manifest maps components to their prop defaults — `ManifestLoader.loadFromBuildManifest` over the `manifest.json` that `vite build` writes next to the templates (`ManifestLoader.load` reads the `_bf_manifest.json` sidecar the conformance harness writes instead).

## Notes

- `FileLoader` rejects a relative prefix; pass an absolute path.
- Template names are the snake_cased component name: `UserCard` → `user_card.peb`.
- Pebble has no `??`, no strict equality and no lambdas; the adapter routes those through `bf.*` helpers, so nothing needs configuring.
- Variadic helpers take a single Pebble list literal, because Pebble's method resolver requires an exact parameter count.
- No Gradle wrapper is committed; build with a `gradle` on `PATH` (CI uses Java 21).

Example: [`integrations/spring`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/spring).
