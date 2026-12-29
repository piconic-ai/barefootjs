---
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

`if (!props.user) return null` renders nothing. A component that ends by returning an element rendered that element even when such a guard was taken. Template adapters also closed a chain of three or more early returns twice, which failed at render time.
