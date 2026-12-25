---
"@barefootjs/erb": minor
---

ERB: a string or number passed as the `children` attribute now renders as text, as Hono renders it.

`<Box children={s} />`, a spread that carries `children`, and a wrapper that forwards it all print the value as text. Children written as JSX (`<Box><b>x</b></Box>`) render as markup, as before.

**Breaking.** A Ruby host that passes finished markup as `children` says so on the value:

- Wrap a plain string with the backend: `bf.island('Card', children: bf.backend.mark_raw(html))`.
- The same goes for a Proc passed to `island` or `render_child` as `children`: return `bf.backend.mark_raw(html)` from it. A plain string it returns renders as text.
- The result of `bf.island` can be passed as it is, but a string built from it (`+`, `join`, `strip`, `to_s`, interpolation) is a plain string, so wrap that too.
- A string that answers `html_safe?` (Rails' `capture { ... }`) needs no change when it is passed to `island` or `render_child`. A host that fills the template variables itself wraps it; that includes `derive_vars_from_defaults(...).merge(props)` passed straight to `render_named`.

Recompile the templates to get the new output.
