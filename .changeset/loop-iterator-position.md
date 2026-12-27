---
"@barefootjs/jsx": patch
---

Bind the position param of `.map()` over `entries()`, `keys()`, `Object.entries()`, `Object.keys()` and `Object.values()`. `Object.entries(o).map(([k, v], i) => …)` dropped `i` on the server render and in the client JS, which threw `ReferenceError` or read a prop or outer variable of the same name. Template adapters now refuse a row of plain elements that reads the position with `BF101` (add `/* @client */`). A component row (`<Row n={i} />`) on the Go template adapter is not covered: its server render still lists no rows. An unread position param over `keys()` / `Object.keys()` / `Object.values()` no longer shifts what the Go template and Mojolicious adapters bind.
