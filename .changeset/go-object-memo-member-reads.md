---
"@barefootjs/go-template": patch
---

Go: a member read off a memo that returns an object (`createMemo(() => ({ n: count() }))`, read as `m().n`) now renders its value instead of nothing.

This covers text, attributes, conditions, loops and child props, spreads of an object prop (`({ ...props.item, n: 1 })`), and objects read through another memo. In a file with a loop, the same memo used to be refused with BF101; it now compiles.

The generated field keeps its Go type. A memo that returns its object from a block body now holds the source keys (`"title"`) in that map, not the capitalized ones (`"Title"`), which matters only to Go code that reads the field itself. A memo that reads `searchParams()` directly keeps the capitalized keys.
