---
"@barefootjs/jsx": patch
---

Client rendering now keeps JSX as elements when a `.map()` callback assigns it with `??=`, `||=` or `&&=` (`let el; el ??= <b />`), as server rendering does.
