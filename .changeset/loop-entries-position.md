---
"@barefootjs/jsx": patch
---

`items.entries().map(([, v], i) => …)`, with no `.filter()`, now binds `i`; it was dropped, so SSR and the client threw `ReferenceError`, Go failed at render and other template adapters rendered it empty.
