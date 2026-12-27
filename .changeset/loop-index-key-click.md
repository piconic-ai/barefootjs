---
"@barefootjs/jsx": patch
---

Fix delegated event handlers on loop rows whose `key` reads the loop index (`key={i}`): clicking the row no longer throws `ReferenceError`.
