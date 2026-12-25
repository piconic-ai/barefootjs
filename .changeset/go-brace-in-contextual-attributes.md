---
"@barefootjs/go-template": patch
---

Print a literal `{` before an expression as written in a template-literal URL attribute: `` href={`/p{${id}}`} `` rendered `/p%7b…}`.

The value after the brace is escaped as before. A brace with no literal text before it in the URL still prints escaped, and so does one that stands in a `style` or an event handler, or belongs to a conditional or nested template literal, because html/template decides from it how to escape what follows.
