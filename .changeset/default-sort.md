---
"@barefootjs/jsx": patch
---

A no-argument `.toSorted()` or `.sort()` on the result of another array method (`tags.slice().toSorted()`), a `?? []` fallback, or a signal read now renders on the template adapters, ordering by each element's string value as JavaScript does. These rendered an empty value or failed at render time. The call directly on a prop or other name (`props.tags.toSorted()`) is unchanged.
