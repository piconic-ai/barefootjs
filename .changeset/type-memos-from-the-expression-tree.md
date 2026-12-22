---
"@barefootjs/jsx": patch
---

Template adapters no longer render a memo or signal empty, `NaN` or `0` because its type was guessed from the end of its source text.

An untyped seed such as `'n=' + tags().length` was typed a number, and `rows().filter(r => tags().includes(r)).join('|')` a boolean. The type is now read from the expression's tree: both are strings, a comparison ending in `.length` is a boolean, and a filtered list is no longer typed a boolean, so go-template compiles a list that renders its rows through components.
