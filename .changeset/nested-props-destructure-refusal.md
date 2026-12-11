---
"@barefootjs/jsx": patch
---

A nested object pattern over props (`function N({ o: { x = 1 } = {} })`, `const { o: { c } } = props`) is now refused with BF101 on every adapter.

Before, the leaf name (`x`, `c`) was bound in no output: Hono read it unbound (a 500 at render), CSR threw a `ReferenceError` on mount, and the template adapters emitted a read of a name nothing declared, with no diagnostic. Read the outer prop and its fields explicitly (`props.o?.c`) until the nested form is supported.
