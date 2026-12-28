---
"@barefootjs/go-template": patch
---

Render a child component per `Object.values(o).map(...)` / `Object.keys(o).map(...)` row. The list was empty. As with `Object.entries`, the `New<Name>Props` constructor now builds the typed rows from the map when `o` is a prop read directly and the values the row reads are strings, numbers or booleans. Rows come in sorted key order, array-index keys first.

Hand-written Go that appended these rows after the constructor now gets them twice; remove the append.
