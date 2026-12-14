---
"@barefootjs/jsx": minor
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

The SSR seed plan no longer has an `opaque` step kind: every step is `env-reader`, `derived`, `static`, `unread` or `refuse` (with a reason), the plan is JSON-serializable (an `env-reader` step's `reader.methods` is now an array), and `IRMetadata.serverValueShadow` is gone. Adapter output and compile diagnostics are unchanged; custom adapters that switch over `SsrSeedStep` must handle the new kinds.
