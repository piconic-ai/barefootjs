---
"@barefootjs/client": patch
---

Fix a fragment-root conditional whose branch is a child component (`<>{props.open ? <C /> : null}</>`, or `&&`) being dead when it is mounted open: after hydration or a CSR mount the child's events and prop updates did nothing, including after closing and reopening it.
