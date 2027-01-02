---
"@barefootjs/client": patch
"@barefootjs/jsx": patch
---

Write `false` that arrives through a spread as `"false"` on `aria-*`, `data-*`, `spellcheck`, `draggable` and `contenteditable`. The browser removed it, so a spread `aria-expanded={false}` was gone after hydration and `spellcheck={false}` was checked again. Every other attribute is still removed for `false`.

On a backend other than Hono whose server drops a spread boolean `false`, these attributes now appear as `"false"` at hydration.

An element's own `x || undefined` attribute beside a spread is left off the client-built markup while `x` is falsy.
