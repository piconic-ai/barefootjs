---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

Render child props from component-local object and array literals that read signals or memos, including nested const references and object spreads. Report BF101 when the template cannot access a binding required to build the value. Allow Go type generation to consume serialized IR for client-only memos that read these literals.
