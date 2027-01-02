---
"@barefootjs/go-template": patch
---

A memo ternary that tests a string, a number or a passed-through prop (`createMemo(() => name() ? 'a' : 'b')`) now builds and takes the arm JavaScript takes. The generated Go put the value straight into `if`, which does not compile for anything but a `bool`.
