---
"@barefootjs/go-template": patch
---

Print a literal `{` before an expression as written in a template-literal URL or `style` attribute: `` href={`/p{${id}}`} `` rendered `/p%7b…}`, and a `style` rendered `ZgotmplZ` in place of the brace.

The value after the brace is escaped as before. A brace that starts a URL, stands in an event handler, or belongs to a conditional or nested template literal still prints escaped, because html/template decides from it how to escape what follows.
