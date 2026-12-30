---
"@barefootjs/jsx": patch
---

Fix component rows of a static loop nested in another static loop: the initialiser now walks the inner `.filter()` / `.toSorted()` chain the template rendered, gives each sibling inner loop only its own components (two loops over one array threw `ReferenceError`), and attaches handlers when the row component's element carries the same slot id as the loop's container.
