---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

Preserve outer props captured by filter predicates in client templates and during hydration, allow repeatable calls to the shared evaluator's global built-ins, and report BF101 when a server template cannot evaluate a non-synchronous array callback.
