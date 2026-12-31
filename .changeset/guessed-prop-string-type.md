---
"@barefootjs/jsx": patch
---

Template adapters now render a boolean or number from an undeclared prop the way JavaScript does in `+` and template literals, instead of `True` / `1` or an ERB `TypeError`.

This affects components whose props have no usable type (`function C(props)`, `props: any`, a type imported from another file, or an inherited member).
