---
"@barefootjs/hono": minor
---

`@barefootjs/hono` accepts Hono v5 as a peer, and requires Hono 4.13.19 or later on Hono 4 (`hono: ^4.13.19 || ^5.0.0`).

The adapter only uses `hono/jsx`, `hono/jsx/streaming`, `hono/jsx-renderer`, `hono/html`, `hono/utils/html` and the `Context` / `MiddlewareHandler` types, none of which v5's breaking changes touch, and its test suite passes on Hono 4.13.19+ and Hono 5. `BfUnit` and `BfDomain` now wrap a list of children in a Fragment when they pass it through, so they never return a bare array, which Hono before 4.13 could not render.

**Breaking.** Hono 4 versions before 4.13.19 are no longer in the peer range. They did not fully work before either: on Hono 4.12.24 and earlier a `BfAsync` retry mints a different scope id on every render, and before 4.13.19 TypeScript rejects `BfDomain` / `BfUnit` as JSX components (TS2786). Upgrade Hono to 4.13.19 or later (or to Hono 5) together with the adapter, or stay on the previous `@barefootjs/hono` release.
