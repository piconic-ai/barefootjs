---
"@barefootjs/jsx": patch
---

A signal or memo whose value is a comparison, a `!` or a `Boolean()` ending in a `.length` or `.indexOf()` (`createMemo(() => !items().length)`) is typed a boolean, not a number. The template adapters rendered it as `0` / `false` text, or `"0"` through `String()`, where Hono renders nothing and `"false"`.

go-template: the generated struct fields of such memos change from `float64` to `bool`.
