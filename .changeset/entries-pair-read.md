---
"@barefootjs/jsx": patch
"@barefootjs/hono": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/twig": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
---

An `entries()` row bound to one name (`pair => pair[0]`) now renders the `[key, value]` pair. Template adapters rendered only the value under that name, and `items.entries().map(pair => …)` dropped `.entries()` in the Hono and client output. In client rendering, such a row inside another loop or over a static array still binds the element, as before.
