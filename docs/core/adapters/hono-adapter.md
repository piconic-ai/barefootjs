---
title: Hono Adapter
description: Generate Hono JSX templates from the compiler's IR for Hono-based servers.
---

# Hono Adapter

Generates Hono JSX (`.tsx`) templates from the compiler's IR. Works with Hono and any JSX-compatible TypeScript backend. It is the default adapter of the scaffold:

```sh
npm create barefootjs@latest
```

To add it by hand:

```sh
npm install @barefootjs/hono
```

```typescript
// vite.config.ts
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/hono/vite'

export default defineConfig({
  build: { outDir: 'public/components' },
  plugins: barefoot({ components: ['components'], templates: 'dist/components' }),
})
```

## Options

`barefoot()` constructs the `HonoAdapter` itself; pass adapter options under `adapterOptions` when you need to change the paths:

```typescript
barefoot({
  components: ['components'],
  templates: 'dist/components',
  adapterOptions: {
    clientJsBasePath: '/static/components/',
    barefootJsPath: '/static/components/barefoot.js',
  },
})
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `clientJsBasePath` | `string` | `'/static/components/'` | Base path for client JS files |
| `barefootJsPath` | `string` | `'/static/components/barefoot.js'` | Path to the BarefootJS runtime |
| `clientJsFilename` | `string` | `'{componentName}.client.js'` | Override the client JS filename |

Under Vite these defaults are superseded by the hashed asset URLs the plugin resolves.

## Compiled output

```tsx
"use client"
import { createSignal } from '@barefootjs/client'

export function Counter(props: { initial?: number }) {
  const [count, setCount] = createSignal(props.initial ?? 0)

  return (
    <div>
      <span>Count: {count()}</span>
      <button onClick={() => setCount(n => n + 1)}>+1</button>
    </div>
  )
}
```

```tsx
import { bfText, bfTextEnd } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'

export function Counter(__allProps: { initial?: number } & { __instanceId?: string; ... }) {
  const { __instanceId, ..., ...props } = __allProps
  const count = () => props.initial ?? 0    // signal → server-side stub
  const __bf = bfScope('Counter', { instance: __instanceId, ... })   // mints the scope id from the render position
  const __scopeId = __bf.id

  return (
    <div bf-s={__scopeId} bf-p={__bfPropsJson}>
      <span bf="s1">Count: {bfText("s0")}{count()}{bfTextEnd()}</span>
      <button onClick={() => {}} bf="s2">+1</button>
    </div>
  )
}
```

`bf-s` marks the component scope, `bf="sN"` the nodes the client JS targets, and `bf-p` the serialized props. Handlers are no-ops on the server; the client JS attaches the real ones.

The scope id is not random. `bfScope` derives it from where the instance renders: its parent's slot scope, the keys of the loops around it, the unit it sits in (the document, a `<Region>`, a `data-bf-permanent` node) and the async boundaries around it, so the same data renders the same bytes. A component that a unit boundary separates from its host becomes an independent root with its own `bf-p` instead of a host-linked child, and a function or signal passed across that boundary is refused. The `@barefootjs/hono/jsx` runtime tracks call paths; the render entry points (`renderToHtml`, `renderToStream`, `jsxRenderer`) install the per-render state that keeps ids unique. Only a compiled component stringified outside every entry point has no such state and draws a random suffix. Components written with `hono/jsx` directly inside an entry point get stable ids too, but their roots have no call path and are told apart by render order. See [spec/scope-ids.md](https://github.com/piconic-ai/barefootjs/blob/main/spec/scope-ids.md).

## Script collection

Rendering a client component registers its script in Hono's request context. Render `<BfScripts />` once, in the layout, and it emits each component's `<script>` tag once per page regardless of instance count:

```tsx
import { BfScripts } from '@barefootjs/hono/scripts'

export function Layout({ children }) {
  return (
    <html>
      <body>
        {children}
        <BfScripts />
      </body>
    </html>
  )
}
```

## Portal outlet

Content that the client moves to `document.body` (the content of a `Select`, `Popover`, `Dialog` or `DropdownMenu`, and `<Portal>` children) is collected during SSR and rendered at the `<BfPortals />` outlet, where hydration expects it. Render `<BfPortals />` once, just before `<BfScripts />`:

```tsx
import { BfPortals } from '@barefootjs/hono/portals'
import { BfScripts } from '@barefootjs/hono/scripts'

export function Layout({ children }) {
  return (
    <html>
      <body>
        {children}
        <BfPortals />
        <BfScripts />
      </body>
    </html>
  )
}
```

If a page collects portal content and no `<BfPortals />` has rendered by the time `<BfScripts />` renders, `<BfScripts />` renders that content ahead of the scripts and logs a warning once per process. Add the outlet to place the content yourself and silence the warning. A layout with neither component loses the collected content.

## Deploying to Cloudflare Workers

`barefoot()` writes the SSR templates under `templates` (a server-side source directory your app imports from) and the client build under Vite's `build.outDir`. Point Workers Assets' `assets.directory` at `build.outDir` only; the template directory must not be served. The two trees are separate directories, so no `.assetsignore` is needed:

```ts
// vite.config.ts
export default defineConfig({
  build: { outDir: 'dist/static/components' }, // → assets.directory
  plugins: barefoot({
    components: ['components'],
    templates: 'dist/components',              // server-only, not deployed as an asset
  }),
})
```

## Adding to an Existing Project

For an existing Hono + Cloudflare Workers app that renders with `hono/jsx-renderer`. `barefoot()` compiles individual components and never bundles the server app, so a whole-app Vite bundler plugin (e.g. `@hono/vite-build`) is removed and nothing replaces it. Paths below are the scaffold's.

**1. Install.**

```sh
npm install @barefootjs/client @barefootjs/hono @barefootjs/jsx @barefootjs/shared
npm install -D @barefootjs/vite
```

Pin `typescript` to `^5` (`@barefootjs/jsx`'s peer range): a newer major makes `vite build` crash at config-load time with `TypeError: ts.createPrinter is not a function`.

**2. Resolve components dist-first.** In `tsconfig.json`, map the alias to the compiled template when it exists and the source otherwise, and exclude the compiled copy from type-checking:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@barefootjs/hono/jsx",
    "baseUrl": ".",
    "paths": { "@/components/*": ["./dist/components/*", "./components/*"] }
  },
  "exclude": ["node_modules", "dist/components"]
}
```

Vite's dependency pre-scan ignores tsconfig `paths`, so `vite.config.ts` also needs `resolve.alias` pointing at the source tree:

```ts
resolve: { alias: { '@/components': resolve(HERE, 'components') } },
```

`adapterOptions`, `assets`, and `assetsOutputFile` are not needed for a retrofit — see [Vite Plugin](../advanced/vite-plugin.md).

**3. Wrangler.** `main` in `wrangler.jsonc` is your uncompiled Hono entry (e.g. `src/index.tsx`); wrangler's esbuild bundles it and follows the `paths` mapping into `dist/components/`. `assets.directory` covers `build.outDir`, not `templates`.

**4. Wire the app.** Render `<BfScripts />` once in the `jsxRenderer` layout and import components through the alias (`import { Counter } from '@/components/Counter'`). Existing components can move under `components/` one at a time; only files under a configured `components` directory are compiled.

**5. Build and verify.**

```sh
npx vite build      # writes dist/components/ (templates) and public/components/ (hydration JS)
npx wrangler dev    # or: npx wrangler deploy
```

A converted `"use client"` component renders with a `bf-s` attribute and responds to interaction. In development run `vite dev` alongside `wrangler dev` so `dist/components/` regenerates on change.
