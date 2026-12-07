---
"@barefootjs/client": patch
---

`findScope` no longer takes a root component's scope element for the scope of a different component when the root's random id suffix happens to begin with `s` and a digit (e.g. `Counter_s1x9ab`). The slot-derived scope id check now requires the id to end in one or more `_s<N>` segments after a `Name_<suffix>` base (`TodoApp_xyz123_s5`, `TodoApp_xyz123_s5_s2`) instead of matching `_s<digit>` anywhere.
