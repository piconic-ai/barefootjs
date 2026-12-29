---
"@barefootjs/jsx": patch
---

A list over an optional chain such as `x?.items.map(...)` no longer renders the text `undefined` on the client while `x` is null or undefined; it renders an empty list, as server rendering does.
