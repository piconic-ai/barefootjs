---
"@barefootjs/jsx": patch
"@barefootjs/hono": patch
"@barefootjs/client": patch
---

Report BF101 when render templates cannot preserve the identity of a statically evaluated component constant, including client registrations emitted for Hono. Keep scalar reads such as array length available when the reference comparison occurs only in an event handler or effect.
