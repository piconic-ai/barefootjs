---
"@barefootjs/go-template": patch
---

Render a child component per `Object.entries(o).map(([k, v]) => <Item />)` row instead of an empty list. When `o` is a prop holding string, number or boolean values, `New<Name>Props` now builds the rows from the map in sorted key order. A rows field the caller fills still wins.
