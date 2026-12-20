---
"@barefootjs/jsx": patch
---

Report BF101 when a child can read a prop whose value depends on a component-body statement that does not run during server rendering. Continue to accept child props known to be read only on the client.
