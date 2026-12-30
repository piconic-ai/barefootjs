---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

`if (c) return null` before a single returned element is now honoured, on the server and reactively on the client; it was silently ignored. The guarded component is scoped by a comment pair, its element carries `bf-c` instead of `bf-s`, and the rest of the component body runs whether or not the element is rendered. Guards whose element uses a JSX spread, `children` or a context provider, and components with another `return`, compile as before.

Also fixes, for fragment-root components: a binding on a conditional's element kept writing to the removed element after the branch came back. A `render()` whose `init` throws is no longer retried without props.
