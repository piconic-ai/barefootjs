---
"@barefootjs/jsx": patch
"@barefootjs/hono": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/erb": patch
"@barefootjs/twig": patch
"@barefootjs/blade": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
"@barefootjs/go-template": patch
---

Test declarations only, no runtime behavior change: `@barefootjs/jsx` exports the `ScopeIdLedger` type, and each template adapter exports a `scopeIdLedger` next to its `renderDivergences`, which the shared scope-id suite in `@barefootjs/adapter-tests` reads to hold every adapter to the Hono reference's scope ids. The Hono `test-render` gains a `calls` option that renders several sibling roots of one component in one response. Each template adapter's `renderDivergences` also names the new corpus fixtures it renders differently from the reference.
