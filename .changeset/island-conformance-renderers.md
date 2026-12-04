---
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

Test harness only, no runtime behavior change: each adapter's `test-render` gains an island renderer for the shared island conformance suite in `@barefootjs/adapter-tests`. The renderer calls the runtime's `island(name, props)` from a host the test owns, against a project laid out the way `vite build` writes it. The Rust `bf-render` binary and the Pebble runtime jar's `Main` gain an island mode for that renderer; their existing single-render mode is unchanged.
