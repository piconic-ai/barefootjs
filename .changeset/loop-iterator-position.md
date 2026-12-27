---
"@barefootjs/jsx": patch
---

Bind the position param of `Object.entries(o).map(([k, v], i) => …)`, which was dropped on the server render and in the client JS (`ReferenceError`, or a read of a prop or outer variable of the same name). This covers a `.map()` directly over `Object.entries(x)`, `x` a name or property path. Template adapters now refuse a row of plain elements that reads the position with `BF101` (add `/* @client */`). A component row (`<Row n={i} />`) on the Go template adapter is not covered: its server render still lists no rows. `Object.keys()`, `Object.values()`, `entries()`, `keys()` and chained sources are unchanged.
