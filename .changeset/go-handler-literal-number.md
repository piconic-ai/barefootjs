---
"@barefootjs/go-template": patch
---

A number or a boolean in the template literal of a string event handler is now written as a JavaScript number or boolean, as Hono writes it: `` onclick={`f(${n})`} `` calls `f` with `42`, not with the string `"42"`, so a strict comparison with a number in `f` (`id === 42`) matches, and one with a string no longer does. This applies when every value of the literal is known from its type to be a number or a boolean, and none is joined to a name or a number beside it or follows a `-`. Any other handler renders as before, with every value quoted: one that also holds a string (`` `f(${n}, ${name})` ``) or an optional value, one whose number turns out to be `NaN` or infinite, and `` `select${n}()` ``. A value inside a string or a template literal of the handler keeps its text.

Regenerated templates call a new runtime helper, `bf_handler_value`, so update the Go runtime module to the matching release together with them.
