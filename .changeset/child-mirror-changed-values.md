---
"@barefootjs/jsx": patch
---

A change to another prop of a child component no longer writes the `value` or `checked` the parent passed back onto the child's `<input>` or `<textarea>` root, so what the reader typed or ticked stays (#4372). A `value` is still written when what it is computed from changes. A child inside a conditional branch or another component's children is written as before.
