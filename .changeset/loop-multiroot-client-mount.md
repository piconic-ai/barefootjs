---
"@barefootjs/jsx": patch
---

Fix a client-mounted list of multi-root rows (`items.map(x => <><li/><li/></>)`) keeping only as many elements as it has items. The client template now writes the per-item `<!--bf-loop-i-->` marker that SSR writes.
