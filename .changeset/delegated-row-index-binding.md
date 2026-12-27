---
'@barefootjs/jsx': patch
---

Fix delegated row clicks that threw `ReferenceError` when the `.map()` callback's pre-return statements or a nested loop's handler or key read a loop index, and when a row param was named after the array source (`box().kids.map(box => …)`).
