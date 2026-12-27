---
"@barefootjs/jsx": patch
---

In client JS, `items.keys().map(k => <li key={k}>…</li>)` over element rows now
binds `k` to the index instead of the element. This covers a `.map()` that is not
inside another loop, over a source typed as an array, with an expression body
keyed by `k`. Server templates are unchanged.
