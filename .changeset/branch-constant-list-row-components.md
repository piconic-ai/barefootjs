---
"@barefootjs/jsx": patch
---

Start the components inside the rows of a constant list in a condition (`{open() && NAMES.map((n) => <li key={n}><Part label={n} /></li>)}`). Their handlers and effects never ran.
