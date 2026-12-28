---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

A bound `src`, `srcdoc` or `data` on an `<iframe>`, `<object>` or `<embed>` with no load or error handler, `ref` or spread is no longer assigned the value the element already holds, so hydration or inserting a conditional branch does not navigate it a second time. A spread bag on these elements is treated the same when it carries none of those. Other elements are written as before.
