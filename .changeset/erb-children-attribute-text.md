---
"@barefootjs/erb": minor
---

ERB: a string or number passed as the `children` attribute now renders as text, as Hono renders it.

`<Box children={s} />`, a spread that carries `children`, and a wrapper that forwards it all print the value as text. Children written as JSX (`<Box><b>x</b></Box>`) render as markup, as before.

**Breaking.** A Ruby host that passes finished markup as `children` says so on the value:

- Wrap a plain string with the backend: `bf.island('Card', children: bf.backend.mark_raw(html))`.
- A string that answers `html_safe?` (Rails' `capture { ... }`) needs no change.

Recompile the templates to get the new output.
