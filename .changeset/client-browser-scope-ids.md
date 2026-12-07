---
"@barefootjs/client": patch
---

Components the browser creates (`createComponent`, `render`, a client-side placeholder) are now named `Name_<n>!`, from a page-lifetime counter and the reserved `!` tag, instead of a random suffix (`spec/scope-ids.md`). A browser-created id can no longer collide with a server-rendered id or with another browser-created id.
