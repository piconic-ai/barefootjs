---
"@barefootjs/go-template": patch
---

Order element rows over `Object.entries()`, `keys()` and `values()` as JS does: array-index keys (`"2"`, `"10"`) come first in numeric order. They were sorted as strings, so server rows did not match the client's on hydration. Templates now call the new `bf_js_order` function, so update the Go runtime together with the adapter.
