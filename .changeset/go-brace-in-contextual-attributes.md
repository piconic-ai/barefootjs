---
"@barefootjs/go-template": patch
---

Print a literal `{` before an expression in a template-literal URL, `style` or event-handler attribute as written: `` href={`/p{${id}}`} `` rendered `/p%7b…}`, and a `style` rendered `ZgotmplZ` in place of the brace.

The expression after the brace keeps html/template's contextual escaping. A URL that starts with `{` now begins with that text for html/template too, so its scheme filter no longer replaces a value like `tel:1` after the brace: no scheme starts with `{`.
