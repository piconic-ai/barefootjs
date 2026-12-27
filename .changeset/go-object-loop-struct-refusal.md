---
"@barefootjs/go-template": patch
---

Report BF101 for `Object.entries/keys/values(o).map(...)` when `o` is a fixed-shape object prop (an object type, interface or alias). The adapter holds it as a Go struct, so the loop rendered no rows or failed at render with no diagnostic. Type it as `Record<string, V>`, or mark the loop `/* @client */`. This also refuses component rows that a route handler filled into the rows field by hand.
