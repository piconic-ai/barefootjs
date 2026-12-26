---
"@barefootjs/jsx": minor
"@barefootjs/go-template": minor
"@barefootjs/mojolicious": minor
---

The template adapters now render an array child as its items one after another, as Hono and the client do: `<p>{tags}</p>` with `tags: string[]` prints `ab`, not `a,b`.

Before, the server printed the array itself: `a,b` on Blade, ERB, Jinja, MiniJinja, Pebble and Twig, `[a b]` on Go, `ARRAY(0x…)` on Mojolicious and Xslate. Now each item prints as a child of its own: `null`, `undefined` and booleans print nothing, nested arrays flatten, strings are escaped. This covers props, members of an object prop, signals, memos, loop rows, component children, `??` / ternary operands and array method results.

It also covers a const holding an array literal (`const TAGS = ['a', 'b']` read as `{TAGS}`), which rendered empty, or failed the render on Go and Mojolicious.

The compiler has to know that the value is or may be an array, from its declared type or from the expression. A value typed `any` prints as before; declare its type, or write `{tags.join('')}`. To keep the commas, write `{tags.join(',')}`.

Templates compiled with this version call a new runtime helper (`child_text`, `bf_child_text` on Go), so update the runtime package together with the compiler.
