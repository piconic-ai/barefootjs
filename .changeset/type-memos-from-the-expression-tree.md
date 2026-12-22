---
"@barefootjs/jsx": patch
---

Template adapters no longer render a string memo or signal empty or `NaN` because it was typed from an operand inside it.

`'n=' + tags().length` was typed a number and `rows().filter(r => tags().includes(r)).join('|')` a boolean. Both are now typed strings. Every other inferred type is unchanged.
