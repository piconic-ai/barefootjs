---
"@barefootjs/go-template": patch
---

Read a key that is a Go initialism (`id`, `url`, `api`, ...) off a row that is a map keyed by Go field names (`ID`, `URL`), as in `items.find(i => i.id === 2)?.name` over `any[]`. The key was not found, so `find` / `findLast` rendered empty, `filter` matched nothing and `findIndex` gave `-1`.
