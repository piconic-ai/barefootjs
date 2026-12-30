---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

Fix events from a non-first root of a multi-root list row (`items.map(x => <><li key={x}/><li><button/></li></>)`). A button there did nothing, and in unkeyed and static lists a click could run another row's handler. A row added later that renders a single root now also keeps its own range.

A static list with a click handler inside a nested list is not changed.
