---
"@barefootjs/go-template": patch
---

Using a field of a `find()` / `findLast()` result inside a larger expression, such as `items().find(t => t.done)?.title ?? '-'`, string concatenation, a method call, `!`, a ternary branch or an array element, now renders on the Go adapter. The template failed to parse.
