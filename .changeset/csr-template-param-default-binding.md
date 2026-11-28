---
"@barefootjs/jsx": patch
---

A parameter prop whose default is not a primitive literal (`{ b = ['y'] }`, `{ b = fallback }` naming a module const) now applies that default in the client `template:` wherever the template reads it: through a component-scope const (`const local = [b.length, 'z']`), directly in markup, or through a memo or signal seed. The template binds each such prop with its default once per evaluation, in its top scope, and every read uses that binding, so a client mount with the prop omitted renders what the server renders, and a const read and a direct read of the prop see the same value. The binding is planned from the whole component body, and its value is evaluated as a template expression: a module const the default names is inlined, and a default naming a binding only the init body declares reads the bare prop. A default naming a name the component body binds again keeps the bare read.
