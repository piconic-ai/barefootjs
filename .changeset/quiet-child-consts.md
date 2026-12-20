---
"@barefootjs/jsx": patch
"@barefootjs/mojolicious": patch
---

Skip evaluating non-literal local consts passed to child props that template rendering never reads. Hydration still receives the original value, including objects and functions read by client handlers.
