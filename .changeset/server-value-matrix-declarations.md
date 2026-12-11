---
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

Each template adapter's published conformance pins and render divergences now cover the server-value matrix: which shapes of a value the server reads (a signal seed, memo body, component const, module const or child prop) it refuses with BF101, and which it renders wrongly without a diagnostic.
