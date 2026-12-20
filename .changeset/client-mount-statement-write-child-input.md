---
"@barefootjs/jsx": patch
---

Allow client-only mounts to pass values written during component initialization to children. For server templates, check the winning child input after static spreads and follow direct same-file forwarding to the component that reads it.
