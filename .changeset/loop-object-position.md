---
"@barefootjs/jsx": patch
---

`Object.keys/values/entries(o).map((row, i) => …)` now keeps `i` as the row position, or refuses with BF101, in more shapes where it was silently lost: `o` written as `o ?? {}`, `o!`, `(o)` or `o()`, an optional record, and `i` tested to pick the row's element (`i === 0 ? … : …`, `i > 0 && …`, `if (i % 2)`). Before, Go bound `i` to the object key, and Hono threw `ReferenceError` or other template adapters rendered it empty or failed to render. These new cases apply only where every row is an element and evaluates the read, and, for `keys` / `values`, the type of `o` admits no array. Write `/* @client */` before the call to run it in the browser.
