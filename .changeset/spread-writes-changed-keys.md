---
"@barefootjs/client": patch
---

Write only the changed attributes of a forwarded `{...props}` spread, as for attributes written on the element. A change to one of them, such as `disabled`, no longer resets what the reader typed into an uncontrolled field, ticks an unticked box again, or reloads an `<iframe>`.
