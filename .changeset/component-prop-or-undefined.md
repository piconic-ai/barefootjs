---
"@barefootjs/jsx": patch
---

Keep `|| undefined` on a child component's prop. `<Input aria-invalid={err() || undefined} />` passed the child `false` (or `''` / `0`) instead of `undefined`, so a child that spreads its props rendered `aria-invalid="false"` on the server and the client. Intrinsic element attributes are unchanged.
