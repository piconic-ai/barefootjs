---
"@barefootjs/jsx": patch
---

Bind the position param of `Object.keys(o).map((k, i) => …)` and `Object.values(o).map((v, i) => …)` when `o` is typed as a record and the row renders `i` directly in a child or attribute of plain elements. Template adapters refuse such a row with `BF101` (add `/* @client */`).

Still unfixed, compiling as before: an `o` typed as optional, as a generic or with an unresolved type; component rows; a position read only by an event handler, a `ref`, a function, a row-body statement or a `/* @client */` expression; and on the Go and Mojolicious adapters, a `keys` row with an unread second param.
