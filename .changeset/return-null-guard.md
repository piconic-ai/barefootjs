---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

`if (c) return null` before a single returned element is now honoured, on the server and reactively on the client, where that cannot make working code throw; it was silently ignored. It applies when nothing but further guards stands before the return, there is no `createEffect`, `onMount` or `@client` code, the condition is the truthiness of props or signals combined with `!`, `&&` and `||`, every `{…}` child is typed as a string, number or boolean (optionally nullish), and the element has no child component, JSX spread or `children`. Such a component is scoped by a comment pair and its element carries `bf-c` instead of `bf-s`. Every other shape compiles as before.

Also fixes, for fragment-root components: a binding on a conditional's element kept writing to the removed element after the branch came back. A `render()` whose `init` throws is no longer retried without props.
