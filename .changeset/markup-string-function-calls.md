---
"@barefootjs/jsx": patch
---

Template adapters now render a call of a function that returns a markup-looking string, such as `'<s>missing</s>'`, instead of leaving it empty.

The function was mistaken for a JSX helper because its body contained `</` or `/>` inside a string, comment or regular expression.
