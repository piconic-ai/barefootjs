---
title: PHP Adapter
description: Render BarefootJS components from PHP — one runtime with Twig and Laravel Blade backends.
---

# PHP Adapter

Two packages compile components to PHP templates and share one runtime (Composer package `barefootjs/php`): `@barefootjs/twig` emits Twig (`.twig`) and `@barefootjs/blade` emits Laravel Blade (`.blade.php`). Neither needs a framework.

## Install

```sh
npm install @barefootjs/twig          # or @barefootjs/blade
composer require barefootjs/twig      # or barefootjs/blade — both pull in barefootjs/php
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/twig/vite' // or '@barefootjs/blade/vite'

export default defineConfig({
  plugins: barefoot({ components: ['components'], templates: 'dist/templates' }),
})
```

## Render from your server

Point a backend at the emitted templates, construct one runtime per request over it with the build manifest, and render a component with `island`. Twig and Blade differ only in the backend class:

```php
use Barefoot\BarefootJS;
use Barefoot\TwigBackend;   // or Barefoot\BladeBackend

$backend = new TwigBackend(['paths' => ['dist/templates']]);
$manifest = json_decode(file_get_contents('dist/templates/manifest.json'));

$bf = new BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest]);
$body = $bf->island('Counter', ['initial' => 0]);
$html = "<!doctype html><body>{$body}{$bf->scripts()}</body>";
```

`island` also works from the app's own templates, so a page can keep its layout and markup and embed components where they are needed. Pass the same `$bf` to the host template:

```twig
{% for entry in entries %}
  <h2>{{ entry.title }}</h2>
  {{ bf.island('LikeButton', {id: entry.id, initial: entry.likes}) }}
{% endfor %}
{{ bf.scripts() | raw }}
```

In Blade the call is `{{ $bf->island('LikeButton', ['id' => $entry['id']]) }}`. Each call is its own hydration root; every island's scripts land in the one `scripts()` output. See [Partial adoption](../adapters.md#partial-adoption-islands-in-an-existing-app).

## Scope ids

The runtime names every instance itself: a `bf-s` id is derived from the instance's position (`Name_` plus six base36 characters), so rendering the same page twice gives the same ids and two islands of one component get different ones. A host never passes a scope id. A hand-written child renderer builds its child from its caller (`child_of`) instead of constructing a runtime and setting its scope. A client component rendered inside a `<Region>` (or another unit) of its host is its own hydration root; passing it a signal, a memo value or a function raises a `TypeError` at render (see [Scope ids](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md)).

## Notes

- `TwigBackend` builds a `Twig\Environment` with `autoescape: 'html'` and `strict_variables: false`, the settings the templates assume. Pass `'env' => $env` to supply a pre-built Environment, or `'environment_options' => ['cache' => false, 'auto_reload' => true]` in development so rebuilt templates render on the next request.
- `BladeBackend` runs on `illuminate/view` standalone: it wires the `Filesystem`, `EngineResolver`, `BladeCompiler` and `FileViewFinder` itself, so no Laravel application or service container is required. Inside a Laravel app, [`integrations/laravel`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/laravel) shows the wiring.
- Template names are the snake_cased component name: `UserCard` → `user_card.twig` / `user_card.blade.php`.
- Prop names that collide with engine keywords are mangled at render time (Twig: `for` → `for_`; Blade: `loop` → `__bf_loop`).
- `===`/`!==` route through `bf.eq`/`bf.neq` because PHP's own comparisons diverge from JS strict equality; nothing to configure.

Examples: [`integrations/php`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/php) (Twig) and [`integrations/blade`](https://github.com/piconic-ai/barefootjs/tree/main/integrations/blade).
