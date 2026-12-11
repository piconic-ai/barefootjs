---
"@barefootjs/jsx": patch
---

A component's IR metadata gains an observational `serverValueShadow` list, and each `opaque` step of the SSR seed plan records why the plan left it opaque (`cause`).

The shadow says what each opaque step would become under the planned strict design (`unread`, `static` or `refuse`) and is computed on the live IR. No adapter reads either field and compiled templates and client JS are unchanged.
