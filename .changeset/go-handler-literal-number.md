---
"@barefootjs/go-template": patch
---

A number or a boolean in the template literal of a string event handler is now written as a JavaScript number or boolean, as Hono writes it: `` onclick={`f(${n})`} `` calls `f` with `42`, not with the string `"42"`, so a strict comparison in `f` (`id === 42`) matches. The text of a value inside a string, a template literal or a regular expression of the handler is unchanged. A string value is still written as a quoted, escaped string, and a value joined to the text beside it (`` `select${n}()` ``) renders as before.
