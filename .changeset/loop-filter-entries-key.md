---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
---

`items.filter(p).entries().map(([k, v]) => …)` now renders `k` as the row's place among the kept elements on Go, Mojolicious and Xslate, not its index before filtering.
