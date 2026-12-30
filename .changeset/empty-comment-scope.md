---
"@barefootjs/client": patch
---

The client runtime accepts a component that renders nothing, written as a `bf-scope:` comment pair around `<!--bf-empty-->`.

The compiler does not emit this shape yet, so current output behaves as before, comment pairs with no content included.
