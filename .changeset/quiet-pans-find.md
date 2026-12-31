---
"@barefootjs/jsx": patch
---

A client-only render keeps an attribute that reads a component const holding a `find` / `findLast` / `findIndex` / `findLastIndex` / `some` / `every` call on an array prop, matching the server render.
