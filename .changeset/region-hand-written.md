---
"@barefootjs/client": minor
"@barefootjs/hono": minor
"@barefootjs/shared": minor
---

`<Region>` works in a hand-written hono/jsx template (a `jsxRenderer` shell or a page rendered with `renderToHtml`), not only in a compiled tree. There it renders through a renderer `@barefootjs/hono` publishes, needs an explicit `id`, and supports `asChild` like the compiled form: `<Region id="nav" asChild><aside>…</aside></Region>` renders `<aside bf-region="nav">`. A missing or invalid id, or `asChild` without exactly one HTML element child, throws at render. `isValidRegionId` in `@barefootjs/shared` is the id rule the compiler and the runtime renderer share. `@barefootjs/hono` now requires `@barefootjs/shared` 0.43.0 or later as a peer, the first release with `isValidRegionId`.
