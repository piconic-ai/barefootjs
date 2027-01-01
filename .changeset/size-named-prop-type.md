---
"@barefootjs/jsx": patch
---

A signal or memo seeded from a string prop named `size` or `length` (`createSignal(props.size)`) is no longer typed a number, so the Go template output builds and renders the passed string.
