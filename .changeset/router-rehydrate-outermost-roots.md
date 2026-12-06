---
'@barefootjs/router': patch
---

Pass only the outermost committed regions to `rehydrate`. A region inside a morph-kept `data-bf-permanent` node can be committed beside the region enclosing it, and a custom `rehydrate` that scans each subtree used to receive the inner region's freshly inserted nodes twice.
