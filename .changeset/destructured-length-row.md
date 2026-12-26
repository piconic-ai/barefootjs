---
"@barefootjs/jsx": patch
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

A `.map()` callback that destructures `length` off a string or array row (`words.map(({ length }) => <li key={length}>{length}</li>)`) now renders each row's own length on the server, as Hono and the client do: a string's UTF-16 code-unit count, an array's element count. Before, it rendered empty on Blade, ERB, Jinja, MiniJinja, Mojolicious, Twig and Xslate, and failed the render on Go. Renamed (`{ length: n }`) and nested (`{ name: { length } }`) bindings are covered, and an object row with a `length` field of its own still reads that field. Recompile the templates to get the new output.

Go, not covered:

- A component as the loop row itself (`words.map(({ length }) => <Count key={length} n={length} />)`, or with `n={w.length}`) still does not render: the generated constructor builds no rows for it, so the host has to supply them. When that component also has children, `key={length}` is refused with BF101. A component inside the row's element (`<li><Count n={length} /></li>`) renders.
- A destructure that reads the pair of an `Object.entries()` or `.entries()` row (`([k, { length }]) => …`) is now refused with BF104. It rendered wrong values or failed the render. `([k, v]) => …` is unchanged.

`Object.keys(o).map(({ length }) => …)` reads the key on Go; it failed the render there.

A template adapter maintained outside this repository that calls `spellDestructureLocals` has to add `length(parent)` to its `DestructureSpelling`: the spelling it already uses for a `.length` member read.
