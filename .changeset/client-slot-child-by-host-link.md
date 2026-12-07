---
"@barefootjs/client": patch
---

A parent's lookup of a slot child (`$c(scope, 'sN')`) now falls back to the child's host link (`bf-h` / `bf-m`) when no scope id ends in `<parent id>_sN`. A child rendered in another unit than its host (a `data-bf-permanent` player inside an article, a component inside a `<Region>`) carries an id of its own, minted in its unit, so its id no longer ends in the host's; the host link already named it, and the identity contract in `markers.ts` says the id value is not load-bearing for slot resolution.
