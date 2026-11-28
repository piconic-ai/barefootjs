---
"@barefootjs/client": patch
---

`$t` no longer resolves a text slot of a root without `bf-s` (a loop row) to a nested child component's marker with the same slot id. Slot ids are counted per component, so a row and a child rendered in it can share one, and `$t` skipped its ownership check for such a root: the first `<!--bf:sN-->` in document order won, even inside the child's subtree. It now asks `isOwnedByScope` for every root, the rule `claimSlots`' marker scan already applied, so both resolve the same marker. A parent-owned (`^`-prefixed) id inside a child is still found.
