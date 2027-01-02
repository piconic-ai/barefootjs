---
'@barefootjs/jsx': patch
---

Fix a `ReferenceError` at hydration when a list is passed as `children` to a component that is the whole of the caller's output.
