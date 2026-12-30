---
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/blade": patch
"@barefootjs/twig": patch
"@barefootjs/pebble": patch
---

`!(...)` around a comparison now negates the whole comparison. `!(a === b)` on Mojolicious and Xslate, and `!(a > b)` on Blade and Twig, negated only the left operand and rendered the wrong output; `!(a > b)` on Pebble failed at render time.
