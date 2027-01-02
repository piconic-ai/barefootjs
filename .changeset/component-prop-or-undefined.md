---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
---

Keep `|| undefined` on a child component's prop. `<Input aria-invalid={err() || undefined} />` passed the child `false` (or `''` / `0`) instead of `undefined`, so a child that spreads its props rendered `aria-invalid="false"` on the server and the client. Intrinsic element attributes are unchanged. On Go, a prop that reads a loop row still reads the operand where the row constructor or a child's own default needs it. On Jinja, `children={x || undefined}` with a falsy `x` renders empty instead of raising `UndefinedError`.
