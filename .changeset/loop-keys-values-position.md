---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
---

Bind the position param of `Object.keys(o).map((k, i) => …)` and `Object.values(o).map((v, i) => …)` when `o` is typed as a record: `i` was the map key on the Go template adapter, empty or an error elsewhere. Template adapters now refuse a row that renders the position with `BF101` (add `/* @client */`). A position read only by an event handler or `ref`, and array sources, compile as before. A component row on the Go template adapter is not covered: its server render still lists no rows. A `keys` row that leaves the position unrendered now gets the key, not the value, on Go, and renders on Mojolicious.
