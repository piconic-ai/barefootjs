---
"@barefootjs/client": patch
"@barefootjs/jsx": patch
---

Write `false` that arrives through a spread as `"false"`, as the server renders it and as an attribute written on the element does. The browser removed it, so a spread `aria-expanded={false}` was gone after hydration and `spellcheck={false}` was checked again. Boolean attributes (`disabled`, `hidden`, `inert`), `style`, `value` and `checked` are still removed, and so are `null` and `undefined`.

An element's own `x || undefined` attribute beside a spread is left off the client-built markup while `x` is falsy.
