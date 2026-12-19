---
"@barefootjs/jsx": patch
---

Preserve JavaScript values for straight-line compound assignments and writes to uninitialized locals, including prop values captured by event handlers before a later call or mutation. Allow reads of signal getters and memo accessors in later seeds, and report BF101 when reassignment timing cannot be represented.
