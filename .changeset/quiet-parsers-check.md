---
"@barefootjs/jsx": patch
---

A component whose generated client JS is not plain JavaScript used to compile without a diagnostic. It now reports BF021, naming the component and the offending line:

- a warning when the output keeps JSX (for example `Array.from(x, i => <li/>)`, a render-prop child, or `<li/> ?? x`). Only a JSX transform can compile it, and it may render wrongly;
- an error when the output does not parse even as JSX.
