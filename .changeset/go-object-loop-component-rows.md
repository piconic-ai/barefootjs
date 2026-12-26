---
"@barefootjs/go-template": patch
---

Fix `Object.entries/keys/values(record).map(...)` over a component rendering no rows on a `Record`-typed source. The generated template now ranges over the map itself when the `<Name>s` rows field is empty; rows a handler puts in that field are still rendered as before.
