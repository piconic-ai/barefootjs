---
"@barefootjs/jsx": patch
---

Apply a default in a destructured `.map()` param on the client. `items.map(({ id, size = 'md' }) => <li key={id}>{size}</li>)` lost the default for every row the client hydrated, added or updated.
