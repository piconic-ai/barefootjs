---
"@barefootjs/jsx": patch
---

A component ending in `if (a) { return <p/> } else { return <div/> }` now compiles like `if (a) { return <p/> } return <div/>` instead of producing no output and no error. Where the two forms would differ (for example a statement in the `else` block), it is now a `BF021` error.
