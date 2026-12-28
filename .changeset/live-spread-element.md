---
'@barefootjs/client': patch
'@barefootjs/jsx': patch
---

Keep an intrinsic element in step with a reactive spread (`<iframe {...s()} />`): attributes are now updated, added and removed when the signal or prop changes, instead of being rendered once. Spreads inside loops or conditionals, and elements with two spreads, are unchanged.
