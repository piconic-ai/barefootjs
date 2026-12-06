---
"@barefootjs/hono": patch
---

`<Portal>` ids are now counted per request. The SSR `<Portal>` numbered its `bf-pi` / `bf-pp` ids (`bf-portal-N`) from a module-level counter that grew for the life of the server process, so rendering the same page twice produced different HTML. Each request now starts at `bf-portal-1`, and concurrent requests no longer share a count. `resetPortalCounter()` is kept as a deprecated no-op.
