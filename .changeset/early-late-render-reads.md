---
"@barefootjs/jsx": patch
---

Preserve declaration-time reads across supported straight-line component reassignments. Constants, signal seeds and memos see the value at their declarations, and statically resolved calls through immutable closure aliases see the value at each call. Writes with unproven callback timing and mutations outside the supported assignment forms still report BF101.
