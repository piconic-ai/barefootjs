---
"@barefootjs/jsx": patch
---

In a `'use client'` component, a child expression that uses a JSX-returning `.map()` as a value (for example `{items?.map(x => <li/>) ?? <li>none</li>}` or `{items.map(x => <li/>).length}`) used to write raw JSX into the client JS. It now reports BF021. `{items.map(x => <li/>) ?? []}` (also `||`, `null`, `undefined`) compiles to the plain loop.
