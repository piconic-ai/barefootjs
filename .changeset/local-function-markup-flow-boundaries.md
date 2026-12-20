---
"@barefootjs/jsx": patch
---

Keep named callbacks and other opaque function reads available to the existing adapter lowering paths. Report BF101 for explicit function string coercion or a call that a JSX fallback would evaluate twice. Fold short-circuited function reads before checking for reachable calls.
