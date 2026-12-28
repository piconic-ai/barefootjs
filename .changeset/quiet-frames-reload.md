---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
"@barefootjs/shared": patch
---

A bound `src`, `srcdoc` or `data` attribute is no longer assigned the value the element already holds, so hydration or inserting a conditional branch does not load an `<iframe>` or `<video>` a second time.
