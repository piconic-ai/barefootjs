---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

Run a row's handler once after the condition around its list was closed and opened again. `<ul>{open() && items.map((i) => <li key={i} onClick={…}>…</li>)}</ul>` ran the handler one more time for every reopening.
