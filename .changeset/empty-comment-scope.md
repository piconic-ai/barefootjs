---
"@barefootjs/client": patch
---

The client runtime accepts a component that renders nothing, written as an empty `bf-scope:` comment pair.

The compiler does not emit this shape yet, so current output behaves as before.
