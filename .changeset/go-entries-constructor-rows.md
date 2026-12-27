---
"@barefootjs/go-template": patch
---

Render a child component per `Object.entries(o).map(([k, v]) => <Item />)` row instead of an empty list. When `o` is a prop holding string, number or boolean values, `New<Name>Props` now builds the rows from the map: array-index keys first in numeric order, then the rest sorted. A rows field the caller fills still wins. The generated code calls the new `bf.MapEntries`, so update the Go runtime together with the adapter.
