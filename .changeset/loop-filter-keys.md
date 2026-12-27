---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

`items.filter(p).keys().map(k => …)` renders the positions in the filtered
array: the predicate reads the element and `k` counts the kept rows. Template
adapters listed every source row or the source positions, and the client runtime
bound `k` to the element. On Go, `items.filter(p).map((x, i) => …)` also binds
`i` to the position among the kept rows.
