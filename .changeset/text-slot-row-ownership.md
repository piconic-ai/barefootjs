---
"@barefootjs/client": patch
---

`$t` no longer resolves a text slot of a root without `bf-s` (a loop row) to a nested child component's marker with the same slot id. Slot ids are counted per component, so a row and a child rendered in it can share one, and `$t` skipped its ownership check for such a root: the first `<!--bf:sN-->` in document order won, even inside the child's subtree. It now asks `isOwnedByScope` for every root, the rule `claimSlots`' marker scan already applied, so both resolve the same marker. A parent-owned (`^`-prefixed) id inside a child is still found.

The shared ownership rule (`isOwnedByScope`) now also skips a fragment-root child's closed `<!--bf-scope:X-->` … `<!--bf-/scope:X-->` range. Such a child has no `bf-s` element, so a same-numbered marker inside it used to win for `$t` and `claimSlots`' marker scan, on a loop row and on a component scope alike. A range with no `<!--bf-/scope-->` end marker (older SSR output) is not skipped, as for a conditional's anchors.
