---
"@barefootjs/client": patch
"@barefootjs/jsx": patch
---

Plain text passed as a component's children now updates in a list row added on the client, as it does in a server-rendered row. This applies when the children are only static text and reads declared as a non-nullish `string` or `number` (for example fields of `createSignal<Item[]>(…)` or of a typed prop). All other children are inserted as before.
