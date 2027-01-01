---
"@barefootjs/jsx": patch
---

Start the rows of a `.map()` of components inside a condition (`{open() && items.map((i) => <Part key={i} />)}`). Their handlers and effects never ran, after hydration and after the branch was closed and opened again.
