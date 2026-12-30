---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
"@barefootjs/hono": patch
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/blade": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

A static `if (c) return null` guard now renders nothing instead of being ignored. It applies when the condition reads props only and the final return is an element; other guard shapes are unchanged. A component with `return null` as its final return also renders an empty scope pair, so it can be a list row and hydrate. Also fixes `!(a === b)` on the Mojolicious and Xslate adapters, which negated only the left operand.
