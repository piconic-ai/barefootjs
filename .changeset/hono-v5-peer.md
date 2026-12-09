---
"@barefootjs/hono": patch
---

`@barefootjs/hono` accepts Hono v5 as a peer (`hono: ^4.0.0 || ^5.0.0`), so an app on Hono 5 installs it without an out-of-range peer warning. The adapter only uses `hono/jsx`, `hono/jsx/streaming`, `hono/jsx-renderer`, `hono/html`, `hono/utils/html` and the `Context` / `MiddlewareHandler` types, none of which v5's breaking changes touch, and its test suite passes on both Hono 4 and Hono 5.
