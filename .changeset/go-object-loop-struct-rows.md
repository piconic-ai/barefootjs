---
"@barefootjs/go-template": patch
---

Render element rows of `Object.entries/keys/values(o).map(...)` when `o` is a fixed-shape object (an object type, interface or alias), which the Go adapter holds as a struct. The loop failed at render with "range can't iterate over". Keys are the struct's JSON names, array-index keys first and the rest in field order, and members `omitempty` / `omitzero` drop are skipped.
A struct whose JSON can't hold the authored keys (a key starting uppercase, `-`, one with a comma, or an optional member without `omitempty`) still fails at render.
