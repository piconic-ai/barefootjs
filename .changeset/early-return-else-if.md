---
"@barefootjs/jsx": patch
---

A component-level `else if (…) return <…/>` branch was dropped by every adapter and the client template, so the final return rendered in its place. Fixed for chains whose conditions compare props with truthy literals and whose branches return plain elements; other chains compile as before.
