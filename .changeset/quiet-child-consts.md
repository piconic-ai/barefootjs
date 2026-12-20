---
"@barefootjs/jsx": patch
"@barefootjs/mojolicious": patch
---

Skip evaluating non-literal local consts passed to same-file child props that template rendering never reads, while preserving inputs needed for independent hydration. The separately imported child case remains tracked in the conformance registry.
