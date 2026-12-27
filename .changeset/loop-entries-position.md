---
"@barefootjs/jsx": patch
---

`items.entries().map(([, v], i) => …)` now binds `i`; it was dropped, so SSR and the client threw `ReferenceError`, Go failed at render and other template adapters rendered it empty.

The other rows over an array's `.entries()` / `.keys()` that render a second param (beside a named key or pair, over `keys()`, or behind a `.filter()`) now fail to compile. Drop `.entries()` / `.keys()` and use the second param of the array's own `.map()`. Reads in event handlers, `ref` and `/* @client */` compile as before.
