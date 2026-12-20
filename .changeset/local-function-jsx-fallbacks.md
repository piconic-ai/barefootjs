---
"@barefootjs/jsx": patch
---

Resolve bare local functions consistently in JSX text, branch tests, scalar and JSX fallbacks, and template-literal interpolations. A function renders as an empty child, remains truthy and non-nullish for branch selection, and contributes its source when interpolated into a string.
