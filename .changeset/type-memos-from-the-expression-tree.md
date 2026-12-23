---
"@barefootjs/jsx": patch
---

Template adapters no longer render a memo or signal such as `'n=' + tags().length` or `rows().filter(r => tags().includes(r)).join('|')` as empty or `NaN`.

Their type was guessed from an operand inside them. A memo or signal guessed `number` is now typed a string when its expression proves it is one, and one guessed `boolean` when it is a `.filter(…).join(…)` call. On go-template the generated field of such a value becomes `string`. Local constants are unchanged.
