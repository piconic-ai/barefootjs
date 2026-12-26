---
'@barefootjs/jsx': patch
---

Fix `([, value])` and `([key])` over `Object.entries()` / `.entries()` rendering the wrong slot, or nothing, on template adapters.
