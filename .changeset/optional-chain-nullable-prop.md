---
"@barefootjs/jsx": patch
---

An optional chain on a destructured object prop (`room?.items.find(...)`) no longer throws in the browser when the prop is `null` or omitted.

The client JS read the prop as `(_p.room ?? {})?.items`, and `{}` passed the `?.`. The read a `?.` tests now stays `_p.room`; other reads of the prop are unchanged.
