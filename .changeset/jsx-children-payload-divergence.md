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

Declare a known payload difference: when a component without `"use client"` passes several JSX children to a `"use client"` component, the template adapters leave `children` out of its `bf-p`, where Hono writes each JSX value as `null`. Recorded as the limitation `jsx-children-dropped-from-client-payload`; rendered markup is unchanged.
