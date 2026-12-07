---
"@barefootjs/client": patch
"@barefootjs/shared": minor
"@barefootjs/jsx": patch
---

`findScope` no longer takes a root component's scope element for the scope of a different component when the root's id suffix happens to begin with `s` and a digit (e.g. `Counter_s1x9ab`). A slot-derived scope id must now end in one or more `_s<N>` segments after a `Name_<suffix>` base (`TodoApp_xyz123_s5`, `TodoApp_xyz123_s5_s2`) instead of containing `_s<digit>` anywhere. The rule is `isSlotDerivedScopeId` in `@barefootjs/shared`, used by the client runtime and by the code the compiler's test adapter generates. It scans the id once from the end, in time linear in its length.
