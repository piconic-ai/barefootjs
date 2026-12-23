---
"@barefootjs/jsx": patch
"@barefootjs/hono": patch
---

Fix module-level `var` declarations in a loop header producing a Hono module that fails to parse, or one that runs the header initializer a second time.

A destructured `for-of` / `for-in` header (`for (var [a] of list)`) that has to be kept for server rendering is now kept as the whole loop instead of a bare `var [a]`. A `catch` binding pattern with a writing default is kept the same way. When the loop is already kept, its header declaration is no longer repeated after it.
