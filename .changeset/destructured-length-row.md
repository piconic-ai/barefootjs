---
"@barefootjs/jsx": minor
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

A `.map()` callback that destructures `length` off a string or array row (`words.map(({ length }) => <li key={length}>{length}</li>)`) now renders each row's own length on the server, as Hono and the client do: a string's UTF-16 code-unit count, an array's element count.

Before, it rendered empty on Blade, ERB, Jinja, MiniJinja, Mojolicious, Twig and Xslate, and failed the render on Go. Renamed (`{ length: n }`) and nested (`{ name: { length } }`) bindings are covered, and an object row with a `length` field of its own still reads that field. Recompile the templates to get the new output.

The compiler has to know that the value is a string or an array, from its type. An `any` or nullable row, a character of a string (`([{ length }]) => …`), and an `Object.keys()`, `Object.entries()` or `.entries()` row print what they did before.

On every template adapter but Go, a callback that destructures the row of `Object.values()`, `Object.entries()` (other than `([k, v]) => …`) or `.keys()` is now refused with BF104. The template it generated did not parse, or printed the value itself on Mojolicious. Name the row instead: `Object.values(o).map(v => <li>{v.name}</li>)`.

Jinja: a destructured field named like a method of a Python dict (`({ items }) => …`) reads the field. It printed the method.

Go, not covered: a component as the loop row itself (`words.map(({ length }) => <Count key={length} n={length} />)`, or with `n={w.length}`) still does not render. The generated constructor builds no rows for it, so the host has to supply them. When that component also has children, `key={length}` is refused with BF101. A component inside the row's element (`<li><Count n={length} /></li>`) renders.

**Breaking.** `DestructureSpelling`, which a template adapter passes to `spellDestructureLocals`, has a new required member:

- Upgrade `@barefootjs/jsx` and the adapter packages together. An older adapter with this compiler throws `spelling.length is not a function` on a loop that destructures `length`.
- An adapter maintained outside this repository adds `length(parent)`: the spelling it already uses for a `.length` member read.
