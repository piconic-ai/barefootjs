---
"@barefootjs/client": patch
---

A client list now removes its rows when its source goes back to `null` or `undefined`. A loop such as `data()?.items.map(...)` or `items()?.filter(Boolean).toSorted().map(...)` kept the previous rows on screen. Rows rendered by the server are still left in place while the source has not yet yielded a list.
