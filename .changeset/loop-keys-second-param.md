---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
---

Fix `Object.keys(o).map((k, i) => …)` rows rendering the value as `k` on Go, and leaving `k` unbound on Mojolicious. The first param is the key whatever params follow it. Mojolicious binds no position for the second one: a row whose template reads it keeps failing at render, as before.

A position read through a row-body `const` (`const pos = i; return <li>{pos}</li>`) over a record's `Object.keys` / `Object.values` is now refused with `BF101` on template adapters instead of rendering the key, or nothing, as the position. Iterate without the position, or add `/* @client */`. Hono now renders it.
