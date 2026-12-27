---
"@barefootjs/go-template": patch
---

Report BF101 for element rows of `Object.entries/keys/values(o).map(...)` when `o` is a fixed-shape object prop (an object type, interface or alias). The adapter holds it as a Go struct, so the loop failed at render with no diagnostic. Type it as `Record<string, V>`, or mark the loop `/* @client */`. Component rows compile as before.
