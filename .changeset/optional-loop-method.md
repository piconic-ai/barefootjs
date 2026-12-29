---
"@barefootjs/jsx": patch
---

A list whose method is behind `?.`, such as `items?.map(...)` or `items?.filter(...).map(...)`, no longer throws while `items` is null or undefined: the client JS, and server rendering on JS-runtime adapters such as Hono, render an empty list.
