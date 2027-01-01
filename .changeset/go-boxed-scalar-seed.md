---
"@barefootjs/go-template": patch
---

Fix generated Go that failed `go build` when a signal or memo hands over an optional `string` / `number` / `boolean` prop with no default: a literal union (`'sm' | 'md'`, `1 | 2`) or local alias (`Size`) seed, an alias seed with `??` / `||`, a boolean memo, or an explicitly typed memo (`createMemo<string>(() => props.tone)`). The field is now `interface{}`, so an omitted prop renders nothing, as on Hono.
