---
"@barefootjs/go-template": patch
---

A memo that filters or slices objects written as literals, in a module const or a signal (`createMemo(() => todos().filter(...))`), now renders its rows' fields. The constructor built those rows as maps keyed by the source names, which the template's field reads missed, so every row and its `data-key` rendered empty. This applies when each row lists exactly the row type's required string, number and boolean fields, in the type's order and spelled as their JSON names (`id`, not `ID`), and the component only reads those fields off each row in a plain loop (and the list's `.length`). Any other use of the rows, such as `Object.entries(row)`, spreading a row, a child component or another memo over them, leaves them as before.
