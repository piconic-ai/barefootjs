---
"@barefootjs/client": patch
---

Keep the children of a conditional with no wrapper element (`{props.open ? props.children : null}`, `{props.open && props.children}`) on the first client render. Mounting or hydrating such a component emptied it.
