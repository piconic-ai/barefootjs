---
"@barefootjs/jsx": patch
---

Client rendering now keeps JSX as elements, and data strings as text, when a `.map()` callback assigns the array after declaring it (`let out; out = [<b />, label]`), as server rendering does.
