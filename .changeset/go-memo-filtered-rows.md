---
"@barefootjs/go-template": patch
---

A memo that filters or slices a signal or module const of objects (`createMemo(() => todos().filter(...))`) now renders its rows' fields. The constructor built those rows as maps keyed by the source names, which the template's field reads missed, so every row and its `data-key` rendered empty. This applies when every field of the row type is a required string, number or boolean.
