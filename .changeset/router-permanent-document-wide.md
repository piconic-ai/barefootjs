---
"@barefootjs/router": patch
---

`data-bf-permanent` nodes are now matched across the whole page on each navigation, not per swapped region. A permanent element that moves from one region to another keeps its live node (and its state and portals) instead of being disposed and recreated, and a permanent nested inside another kept permanent that the next page renders in a different region moves there instead of being duplicated. A live node is reused at most once per key. The placeholder renders fresh where the live node cannot move (it encloses the destination region, or the moves would form a cycle), and for every incoming copy of a key after the first.
