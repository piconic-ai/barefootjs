---
"@barefootjs/jsx": patch
---

Allow client-only reads of destructured bindings when client initialization preserves writes made by defaults. Continue to refuse server reads and out-of-order client reads that would lose the write, including writes reached through a directly called local helper.
