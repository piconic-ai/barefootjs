---
"@barefootjs/jsx": patch
---

Template adapters no longer render a memo or signal such as `'n=' + tags().length` or `rows().filter(r => tags().includes(r)).join('|')` as empty or `NaN`.

Their type was guessed from an operand inside them. A memo or signal guessed `number` is now typed a string when its expression proves it is one, and one guessed `boolean` when it is a `.filter(…).join(…)` call. Local constants are unchanged.

On go-template the field of such a value on the generated `Props` struct (not `Input`) becomes `string`, so hand-written code assigning a number or bool to it stops compiling.

On Mojolicious and Xslate, booleans filtered and joined into such a string are now spelled `1`, not `true`, wherever the string is concatenated, interpolated or passed to `String()`.
