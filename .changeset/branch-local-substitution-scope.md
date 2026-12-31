---
"@barefootjs/jsx": patch
---

Inline an early-return branch's local only where the code reads it. A function declared inside the branch no longer has the local substituted into strings, template text, comments, regexes, object keys or shadowing bindings, which produced wrong or unparseable client JS. A spread of the local (`[...size]`) is now inlined, and a `.map()` callback binding with the same name keeps its own value.
