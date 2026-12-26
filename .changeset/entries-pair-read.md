---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

Template adapters now report BF104 for an `entries()` row bound to one name and read in the body (`pair => pair[0]`), which rendered the wrong value. Destructure it instead: `([key, value]) => ...`.
