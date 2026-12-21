---
"@barefootjs/jsx": patch
---

Report BF101 for server-template reads of component constants whose initializers contain an unavailable imported helper call. CSR continues evaluating those initializers and dynamic date fields in JavaScript.
