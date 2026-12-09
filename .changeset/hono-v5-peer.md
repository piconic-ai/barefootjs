---
"@barefootjs/hono": patch
---

`@barefootjs/hono` accepts Hono v5 as a peer and states the Hono 4 versions it actually works on: `hono: ^4.13.0 || ^5.0.0`. The adapter only uses `hono/jsx`, `hono/jsx/streaming`, `hono/jsx-renderer`, `hono/html`, `hono/utils/html` and the `Context` / `MiddlewareHandler` types, none of which v5's breaking changes touch, and its test suite passes on Hono 4.13 and Hono 5.

Before 4.13, SSR was already broken: Hono cannot render an array returned by a function component, so a compiled component whose `data-bf-permanent` key came out empty threw `str.search is not a function`, and on Hono 4.12.24 and earlier a `BfAsync` retry mints non-deterministic scope ids. `BfUnit` and `BfDomain` now wrap a list of children in a Fragment when they pass it through, which fixes the first problem on any Hono version.
