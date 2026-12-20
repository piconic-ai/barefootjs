---
"@barefootjs/jsx": patch
---

Preserve short-circuit evaluation when a markup expression reads a local function. Function reads used as JSX children or tests keep their JavaScript behavior, and observable function values whose runtime source cannot be established report BF101.
