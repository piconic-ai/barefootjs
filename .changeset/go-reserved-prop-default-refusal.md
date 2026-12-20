---
"@barefootjs/go-template": patch
---

Report BF101 for server reads that require both the raw and defaulted values of a reserved Go prop field or seed a signal from its computed default binding. Parent-supplied children can arrive after the Go props constructor, so a constructor-derived value can be stale.
