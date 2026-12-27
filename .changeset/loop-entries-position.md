---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
---

Bind the second param of `.map()` over an array's `.entries()` / `.keys()` (`items.entries().map(([k, v], i) => …)`). It was dropped: Hono SSR and the client threw `ReferenceError`, Go failed at render and other template adapters rendered it empty.

On the Go, Mojolicious and Xslate adapters, `items.filter(p).entries().map(([k, v]) => …)` rendered `k` as the index before filtering; it now counts the kept rows, as in JS.
