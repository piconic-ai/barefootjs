---
"@barefootjs/client": patch
"@barefootjs/jsx": patch
---

A string or number passed as a component's children now updates in a list row added on the client, as it does in a server-rendered row. This applies when the types prove it (for example `createSignal<Item[]>(…)` or a typed prop). Conditionals, arrays, nodes and values of unknown type are inserted as before.
