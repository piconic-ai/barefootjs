---
"@barefootjs/jsx": patch
---

A destructured callback parameter read inside a nested arrow (`({ id }) => ({ read: () => id })`, `({ id }) => () => id`) is now rewritten to the synthetic parameter like every other read, minus the names the nested arrow's own parameters shadow. The name used to stay as written, so `freeIdentifiers` reported a dependency that does not exist and a prop or const named `id` in scope could be captured. The destructure rewrite, the rest-usage check and the binding inliner now share one shadow-aware walk instead of three copies.
