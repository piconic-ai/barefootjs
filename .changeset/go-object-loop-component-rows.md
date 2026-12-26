---
"@barefootjs/go-template": patch
---

Fix `Object.entries/keys/values(record).map(...)` over a component rendering no rows (or failing `go build`). The template now ranges over the map itself, so there is no `<Name>s` rows field for these loops on the generated `Input` / `Props` structs: a handler that filled it by hand should remove that code.
