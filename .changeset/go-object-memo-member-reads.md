---
"@barefootjs/go-template": patch
---

Go: a member read off a memo that returns an object (`createMemo(() => ({ n: count() }))`, read as `m().n`), or off a prop typed `any` or `Record`, now renders its value instead of nothing.

This covers text, attributes, conditions, loops and child props, spreads of an object prop (`({ ...props.item, n: 1 })`), and objects read through another memo or passed whole to a child. In a file with a loop, the same memo used to be refused with BF101; it now compiles.

The generated field keeps its Go type, but its map always holds the keys as the source spells them (`"title"`, not `"Title"`). This matters only to Go code that reads or writes such a memo's field itself, for example a `searchParams()` memo's `Params`. Values that your Go code passes to an `any` prop work as before, as a struct or as a map with either spelling.
