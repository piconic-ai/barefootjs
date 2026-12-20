---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
"@barefootjs/hono": patch
---

Keep component render literals from replacing references that can be mutated or compared by identity. Preserve undefined in generated client literals and allow static mapped arrays to join with a local constant separator.
