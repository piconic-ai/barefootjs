---
'@barefootjs/jsx': patch
'@barefootjs/client': patch
'@barefootjs/go-template': patch
---

Fix a list passed as `children` to a component: its rows are now found wherever that component renders them, instead of throwing `ReferenceError`, duplicating rows or running a handler for the wrong item.

The loop comment markers of such a list are now `bf-loop:l<n>_<hash>`. Rebuild templates and client JS together: client JS built before this change does not recognise templates built after it.
