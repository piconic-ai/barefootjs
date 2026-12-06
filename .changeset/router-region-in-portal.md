---
"@barefootjs/router": patch
---

A named region rendered inside a portal is now a boundary in the region diff, like a nested region. A change only inside it swaps that region alone, instead of also swapping the region that owns the portal and importing the inner region's portals twice. When both change, the outer swap carries the portal, and the inner region is not swapped a second time, unless morph keeps the portal (its owner is a matching `data-bf-permanent` node): then the inner region is swapped on its own. Which permanent nodes morph keeps is predicted with morph's own matching rules. A portal owned by a scope on a nested region element itself (directly or inside a portal) stays in the enclosing region's diff.
