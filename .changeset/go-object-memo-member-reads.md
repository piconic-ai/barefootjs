---
"@barefootjs/go-template": patch
---

Go: a member read off a memo that returns an object (`createMemo(() => ({ n: count() }))`, read as `m().n`) now renders its value in the component that owns the memo. It rendered nothing.

This covers text, attributes, conditions, loops, a member passed to a scalar child prop, and objects read through another memo. In a file with a loop, the same memo used to be refused with BF101; it now compiles.

The generated field keeps its Go type.
