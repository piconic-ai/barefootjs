---
'@barefootjs/client': patch
'@barefootjs/jsx': patch
---

Keep an intrinsic element in step with a spread signal or memo (`<iframe {...s()} />`): attributes are now updated, added and removed when it changes, instead of being rendered once. Other spread expressions, spreads inside loops or conditionals, and elements with two spreads are unchanged.
