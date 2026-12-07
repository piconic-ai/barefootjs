---
"@barefootjs/router": patch
---

`data-bf-permanent` nodes are now matched across the whole page on each navigation, not per swapped region. A permanent element that moves from one region to another keeps its live node (and its state and portals) instead of being disposed and recreated, and a permanent nested inside another kept permanent that the next page renders in a different region moves there instead of being duplicated, so a page never ends up with two live nodes (and duplicate scope ids) for one permanent key.
