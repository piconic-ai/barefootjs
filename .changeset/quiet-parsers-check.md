---
"@barefootjs/jsx": patch
---

A component whose generated client JS does not parse (usually raw JSX in a position the compiler cannot lower, such as `Array.from(x, i => <li/>)`, a render-prop child, or `<li/> ?? x`) used to compile without an error. It now reports BF021, naming the component and the offending line.
