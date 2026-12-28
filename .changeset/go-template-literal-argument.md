---
"@barefootjs/go-template": patch
---

A template literal used as an argument now renders on the Go adapter. A style value (`style={{ width: `${pct}%` }}`), a call argument (`Math.round(`${n}`)`, `JSON.stringify(`${n}px`)`), a `.toString()` / `.length` / index receiver, a `Record` lookup key and a loop-item key used to emit a `{{ }}` action inside another action, so the template failed to parse.
