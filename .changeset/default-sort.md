---
"@barefootjs/jsx": patch
---

`.toSorted()` with no comparator now renders on the template adapters, ordering by each element's string value as JavaScript does; so does a no-argument `.sort()` on the result of another array method, a `?? []` fallback, or a signal read. These rendered an empty value or failed at render time. A `.sort()` directly on a prop (`props.tags.sort()`) is unchanged; write `.toSorted()` there.
