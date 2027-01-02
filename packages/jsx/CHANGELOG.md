# @barefootjs/jsx

## 0.47.1

### Patch Changes

- 2d8a085: An untyped signal, memo or const that only starts with an array literal (`['sm', 'md'].includes(size()) ? 'a' : 'b'`, `['y', 'z'].length + 1`, `['a', 'b'].join('-') + '!'`) is typed by what it yields, not as an array. go-template rendered such a memo empty, and refused the signal form with BF101.
  
  For such a signal or memo the generated Go field changes from `[]interface{}` to `int`, `float64`, `string` or `bool`; update handwritten Go that sets or reads it.
- 81965c6: Start the rows of a `.map()` of components inside a condition (`{open() && items.map((i) => <Part key={i} />)}`). Their handlers and effects never ran, after hydration and after the branch was closed and opened again.
- 9a9d894: Update a text that calls a `function` declaration as one side of a condition (`{empty() ? 'none' : say()}`, `{show() && say()}`) when the signals or props the function reads change. It stayed at its first value.
- 0fad47f: Inline an early-return branch's local only where the code reads it. A function declared inside the branch no longer has the local substituted into strings, template text, comments, regexes, object keys or shadowing bindings, which produced wrong or unparseable client JS. A spread of the local (`[...size]`) is now inlined.
- 2d9c47b: Render a literal index inside a callback (`w[0]`, `pair[1]`) on the template adapters. The server render was empty, showed `NaN`, or failed.
- f6b1b9b: Keep `|| undefined` on a child component's prop. `<Input aria-invalid={err() || undefined} />` passed the child `false` (or `''` / `0`) instead of `undefined`, so a child that spreads its props rendered `aria-invalid="false"` on the server and the client. Intrinsic element attributes are unchanged. On Go, a prop that reads a loop row still reads the operand where the row constructor or a child's own default needs it. On Jinja, `children={x || undefined}` with a falsy `x` renders empty instead of raising `UndefinedError`.
- e8f91b4: A no-argument `.toSorted()` or `.sort()` on the result of another array method (`tags.slice().toSorted()`), a `?? []` fallback, or a signal read now renders on the template adapters, ordering by each element's string value as JavaScript does. These rendered an empty value or failed at render time. The call directly on a prop or other name (`props.tags.toSorted()`) is unchanged.
- aa9c5c5: A component ending in `if (a) { return <p/> } else { return <div/> }` now compiles like `if (a) { return <p/> } return <div/>` instead of producing no output and no error. Where the two forms would differ (for example a statement in the `else` block), it is now a `BF021` error.
- f1c2dea: A component-level `else if (…) return <…/>` branch was dropped by every adapter and the client template, so the final return rendered in its place. Fixed for chains whose conditions compare props with truthy literals and whose branches return plain elements; other chains compile as before.
- 9c98941: A text read of a component const holding a `find()`, `findLast()` or `filter()` result that prints a string or a number, such as `const found = props.items.find(s => s !== 'a')` read as `{found}`, is now refused with BF101 on every template adapter. Seven of them rendered it empty with no diagnostic. Write the expression in the JSX in place of the const, or defer the read with `/* @client */`. Only a read the component always prints is newly refused: one behind a condition, in a list row or among a component's children compiles as before.
- 5bba8e7: Template adapters now render a boolean or number from an undeclared prop the way JavaScript does in `+` and template literals, instead of `True` / `1` or an ERB `TypeError`.
  
  This affects components whose props have no usable type (`function C(props)`, `props: any`, a type imported from another file, or an inherited member).
- d341f04: Keep an intrinsic element in step with a spread signal or memo (`<iframe {...s()} />`): attributes are now updated, added and removed when it changes, instead of being rendered once. Other spread expressions, spreads inside loops or conditionals, and elements with two spreads are unchanged.
- 8103a24: A type assertion inside a record lookup in an attribute (`class={classes[props.variant as Variant]}`) no longer leaks TypeScript into the client JS, which made the bundle a syntax error; template adapters no longer refuse it either.
- 62295c4: Plain text passed as a component's children now updates in a list row added on the client, as it does in a server-rendered row. This applies when the children are only static text and reads declared as a non-nullish `string` or `number` (for example fields of `createSignal<Item[]>(…)` or of a typed prop). All other children are inserted as before.
- 9c72dd6: An attribute written without a value (`<div data-active>`, `<p draggable>`) now renders `="true"` on every template adapter and in client-side rendering, as the Hono reference does. Names in the reference's boolean attribute set (`disabled`, `hidden`, …) still render as the name alone.
  
  This changes browser behaviour to match the reference: a bare `popover` or `alt` now gets the value `"true"`. Write `popover="auto"` or `alt=""` to keep the previous behaviour. Go still renders a bare `<script type>` by name.
- a4ed61c: In client JS, `items.keys().map(k => <li key={k}>…</li>)` over element rows now
  binds `k` to the index instead of the element. This covers a `.map()` that is not
  inside another loop, over a source typed as an array, with an expression body
  keyed by `k`. Server templates are unchanged.
- 04bf8e4: A signal or memo whose value is a comparison, a `!` or a `Boolean()` ending in a `.length` or `.indexOf()` (`createMemo(() => !items().length)`) is typed a boolean, not a number. The template adapters rendered it as `0` / `false` text, or `"0"` through `String()`, where Hono renders nothing and `"false"`.
  
  go-template: the generated struct fields of such memos change from `float64` to `bool`.
- bfc5980: `items.entries().map(([, v], i) => …)`, with no `.filter()`, now binds `i`; it was dropped, so SSR and the client threw `ReferenceError`, Go failed at render and other template adapters rendered it empty.
- 5fb8567: `items.filter(p).entries().map(([k, v]) => …)` now renders `k` as the row's place among the kept elements on Go, Mojolicious and Xslate, not its index before filtering.
- e8985be: `items.filter(p).keys().map(k => …)` over element rows renders the positions in
  the filtered array: the predicate reads the element and `k` counts the kept
  rows. Template adapters listed every source row or the source positions, and the
  client runtime bound `k` to the element. On Go, `items.filter(p).map((x, i) => …)`
  over element rows also binds `i` to the position among the kept rows. Component
  rows, `.flatMap()` and a callback param named `_` are unchanged.
- 40ef5b7: Template adapters now report a compile error for a zero-argument `toLocaleString()` or other `toLocale*` call, instead of building a template that fails or renders nothing.
  
  This covers `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString`, `toLocaleLowerCase` and `toLocaleUpperCase` called with no arguments, unless a lowering plugin claims the call. Format the string in your backend and pass it in as a prop, or add `/* @client */`. The Hono adapter is unchanged, and `toLocaleDateString(locale, options)` on a `Date` prop compiles as before. A call inside a context provider getter (`value={{ f: () => … }}`) is also left as it was, because the server never calls it.
- 5603158: Fix a client-mounted list of multi-root rows (`items.map(x => <><li/><li/></>)`) keeping only as many elements as it has items. The client template now writes the per-item `<!--bf-loop-i-->` marker that SSR writes.
- 5203ff3: Update text in a later root of a multi-root list row (`items.map(x => <><dt key={x.id}>{x.name}</dt><dd>{x.value}</dd></>)`). Text, branches and inner lists inside the second and later elements kept the value they were rendered with. A static list of such rows wrote one row's values into another's elements, and initialized a child component in a later element with the wrong row's props.
  
  Only rows whose roots are all plain elements change; a row with a component, conditional, expression or loop as a root behaves as before. A child component inside one of those elements is unaffected.
- 40d9f1b: Fix events from a non-first root of a multi-root list row (`items.map(x => <><li key={x}/><li><button/></li></>)`). A button there did nothing, and in unkeyed and static lists a click could run another row's handler. A row added later that renders a single root now also keeps its own range.
  
  A static list with a click handler inside a nested list is not changed.
- 4bb2616: `Object.keys/values/entries(o).map((row, i) => …)` now keeps `i` as the row position, or refuses with BF101, in more shapes where it was silently lost: `o` written as `o ?? {}`, `o!`, `(o)` or `o()`, an optional record, and `i` tested to pick the row's element (`i === 0 ? … : …`, `i > 0 && …`, `if (i % 2)`). Before, Go bound `i` to the object key, and Hono threw `ReferenceError` or other template adapters rendered it empty or failed to render. These new cases apply only where every row is an element and evaluates the read, and, for `keys` / `values`, the type of `o` admits no array. Write `/* @client */` before the call to run it in the browser.
- d1267ed: A loop whose rows are multi-root fragments now writes the per-item `<!--bf-loop-i-->` marker in server output, as Hono and Go do. Without it, hydration took every element for a row of its own and dropped or misplaced rows.
- e01801d: An attribute written as a ternary that omits it is now omitted when the value it takes is itself `undefined` or `null` (`href={on ? url : undefined}` with `url` absent, or a nested ternary), where the template adapters rendered `href=""`. On the Go template adapter, a `null` first arm (`href={on ? null : url}`) omits the attribute too.
- 3efd2ab: A list over an optional chain such as `x?.items.map(...)` no longer renders the text `undefined` on the client while `x` is null or undefined; it renders an empty list, as server rendering does.
- 1747e7a: An optional chain on a destructured object prop (`room?.items.find(...)`) no longer throws in the browser when the prop is `null` or omitted.
  
  The client JS read the prop as `(_p.room ?? {})?.items`, and `{}` passed the `?.`. The read a `?.` tests now stays `_p.room`; other reads of the prop are unchanged.
- ec932e5: A list whose method is behind `?.`, such as `items?.map(...)` or `items?.filter(...).map(...)`, no longer throws while `items` is null or undefined: the client JS, and server rendering on JS-runtime adapters such as Hono, render an empty list.
- 36451a7: A bound `src`, `srcdoc` or `data` on an `<iframe>`, `<object>` or `<embed>` with no load or error handler, `ref` or spread is no longer assigned the value the element already holds, so hydration or inserting a conditional branch does not navigate it a second time. A spread bag on these elements is treated the same when it carries none of those. Other elements are written as before.
- 060e31b: In a `'use client'` component, a child expression that uses a JSX-returning `.map()` as a value (for example `{items?.map(x => <li/>) ?? <li>none</li>}` or `{items.map(x => <li/>).length}`) used to write raw JSX into the client JS. It now reports BF021. `{items.map(x => <li/>) ?? []}` (also `||`, `null`, `undefined`) compiles to the plain loop.
- 17eca1f: A client-only render keeps an attribute that reads a component const holding a `find` / `findLast` / `findIndex` / `findLastIndex` / `some` / `every` call on an array prop, matching the server render.
- 2b1f828: A `.map()` over a copying array method of an array const (`LIST.slice(0, 2)`, `LIST.toReversed()`, `LIST.slice().reverse()`, `LIST.concat(MORE)`, `LIST.flat()`) rendered no rows on the template adapters and failed to execute on Go. These now render the rows. A source that cannot be folded at compile time behaves as before. Go still does not handle these chains when the loop callback takes an index parameter or is combined with `.filter()`, and does not fill the rows of a loop whose body is a child component.
- df42de5: An exported `'use client'` component that returns JSX in a form that compiles to no template (for example a lone `if (a) return <p/>` or a `switch` returning JSX) is now reported as BF021 instead of producing no output without any diagnostic.
- 5f98af2: A component whose generated client JS is not plain JavaScript used to compile without a diagnostic. It now reports BF021, naming the component and the offending line:
  
  - a warning when the output keeps JSX (for example `Array.from(x, i => <li/>)`, a render-prop child, or `<li/> ?? x`). Only a JSX transform can compile it, and it may render wrongly;
  - an error when the output does not parse even as JSX.
- 15399b1: `if (c) return null` is now also honoured when the condition reads an object or array prop whose shape the component's file declares (optionally nullish): the element is hidden while the prop is `null` or omitted, and shown for any value, `{}` and `[]` included. It was silently ignored, so the server crashed or rendered the element anyway. The element may show the prop's primitive fields (`{user.name}`); the other restrictions on these guards are unchanged.
- 9562fde: `if (c) return null` is now also honoured when the condition reads `string` or `number` props or signals (optionally nullish), with JavaScript truthiness: `''`, `0`, `NaN` and a missing value hide the element, `"0"` and `" "` do not. It was silently ignored; the other restrictions on these guards are unchanged.
  
  Xslate: the string `"0"` written in a template (`label="0"`) was read as the number 0, so it tested false.
- 0d0cbc8: `if (c) return null` before a single returned element is now honoured, on the server and reactively on the client, where that cannot make working code throw; it was silently ignored. It applies when nothing but further guards stands before the return, there is no `createEffect`, `onMount` or `@client` code, the condition combines boolean props or signals with `!`, `&&` and `||`, every `{…}` child is typed as a string, number or boolean (optionally nullish), and the element has no child component, JSX spread or `children`. Such a component is scoped by a comment pair and its element carries `bf-c` instead of `bf-s`. Every other shape compiles as before.
  
  Also fixes, for fragment-root components: a binding on a conditional's element kept writing to the removed element after the branch came back. A `render()` whose `init` throws is no longer retried without props.
- 93a10ad: A signal or memo seeded from a string prop named `size` or `length` (`createSignal(props.size)`) is no longer typed a number, so the Go template output builds and renders the passed string.
- df598e4: Write `false` that arrives through a spread as `"false"` on `aria-*`, `data-*`, `spellcheck`, `draggable` and `contenteditable`. The browser removed it, so a spread `aria-expanded={false}` was gone after hydration and `spellcheck={false}` was checked again. Every other attribute is still removed for `false`.
  
  On a backend other than Hono whose server drops a spread boolean `false`, these attributes now appear as `"false"` at hydration.
  
  An element's own `x || undefined` attribute beside a spread is left off the client-built markup while `x` is falsy.
- b97df49: Fix component rows of a static loop nested in another static loop: the initialiser now walks the inner `.filter()` / `.toSorted()` chain the template rendered, gives each sibling inner loop only its own components (two loops over one array threw `ReferenceError`), and attaches handlers when the row component's element carries the same slot id as the loop's container.
- Updated dependencies [9c72dd6]
- Updated dependencies [e2d2dac]
  - @barefootjs/shared@0.47.1

## 0.47.0

### Minor Changes

- ae6a074: The template adapters now render an array child as its items one after another, as Hono and the client do: `<p>{tags}</p>` with `tags: string[]` prints `ab`, not `a,b`.
  
  Before, the server printed the array itself: `a,b` on Blade, ERB, Jinja, MiniJinja, Pebble and Twig, `[a b]` on Go, `ARRAY(0x…)` on Mojolicious and Xslate. Now each item prints as a child of its own: `null`, `undefined` and booleans print nothing, nested arrays flatten, strings are escaped. This covers props, members of an object prop, signals, memos, loop rows, component children, `??` / ternary operands and array method results.
  
  It also covers a const holding an array literal (`const TAGS = ['a', 'b']` read as `{TAGS}`), which rendered empty, or failed the render on Go and Mojolicious.
  
  The compiler has to know that the value is or may be an array, from its declared type or from the expression. A value typed `any` prints as before; declare its type, or write `{tags.join('')}`. To keep the commas, write `{tags.join(',')}`.
  
  Templates compiled with this version call a new runtime helper (`child_text`, `bf_child_text` on Go), so update the runtime package together with the compiler.
- f1d5e71: The client now renders a string passed as the `children` attribute as text, as Hono renders it.
  
  `<Box children={s} />` prints `s` as text when the component is created in the browser: on a client mount, in a branch that opens, in a new `.map()` row, through a wrapper that forwards its children, and when `Box` reads its children through a fallback or a renamed binding. An array prints its items one after another (`children={['a', 'b']}` is `ab`, not `a,b`), and a boolean or `null` among them prints nothing. Children written as JSX (`<Box><b>x</b></Box>`) render as markup, as before.
  
  This holds for text beside elements too: `<Box><i>a</i> {name}</Box>` in a row added in the browser prints `name` as text. A JSX-valued prop that mixes text and an element (`header={<>Hi <b>x</b></>}`) now renders its element as markup after hydration, where it printed the tags.
  
  **Breaking.**
  
  - **Recompile.** Compiled client JS says which children are markup, so update `@barefootjs/client` and `@barefootjs/jsx` together and rebuild. Client JS from an older compiler passes JSX children without the mark, and they would print with their tags spelled out.
  - **Code that calls the runtime by hand.** A string of HTML given as `children` to `createComponent`, `render` or `renderChild` prints as text. Pass a DOM node through a getter (`createComponent('Box', { get children() { return node } })`), or write the content as JSX. A component that must insert a string of HTML does so itself with `dangerouslySetInnerHTML`.
  - **Code that reads `props.children` in the browser.** JSX children that hold an element, a value the caller updates, or a `<` or `&` in their text are now an object where they were a string of HTML. `String(props.children)`, `props.children + '!'`, `??`, `||` and a truth test work as before; `typeof`, `===` against that HTML and string methods do not. Children that are only text (`<Box>Save</Box>`, `<Box>{LABEL}</Box>`) are still a string, and text written in the JSX no longer has HTML escapes in it.
  
  `@barefootjs/client/runtime` gains the export `bfChildren`, which only compiled code calls. A module-level function of your own with that name is refused with BF057, as for the other runtime helpers.
- fdf45f7: A `.map()` callback that destructures `length` off a string or array row (`words.map(({ length }) => <li key={length}>{length}</li>)`) now renders each row's own length on the server, as Hono and the client do: a string's UTF-16 code-unit count, an array's element count.
  
  Before, it rendered empty on Blade, ERB, Jinja, MiniJinja, Mojolicious, Twig and Xslate, and failed the render on Go. Renamed (`{ length: n }`) and nested (`{ name: { length } }`) bindings are covered, and an object row with a `length` field of its own still reads that field. Recompile the templates to get the new output.
  
  The compiler has to know that the value is a string or an array, from its type. An `any` or nullable row, a character of a string (`([{ length }]) => …`), and an `Object.keys()`, `Object.entries()` or `.entries()` row print what they did before.
  
  On every template adapter but Go, a callback that destructures the row of `Object.values()`, `Object.entries()` (other than `([k, v]) => …`) or `.keys()` is now refused with BF104. The template it generated did not parse, or printed the value itself on Mojolicious. Name the row instead: `Object.values(o).map(v => <li>{v.name}</li>)`.
  
  Jinja: a destructured field named like a method of a Python dict (`({ items }) => …`) reads the field. It printed the method.
  
  Go, not covered: a component as the loop row itself (`words.map(({ length }) => <Count key={length} n={length} />)`, or with `n={w.length}`) still does not render. The generated constructor builds no rows for it, so the host has to supply them. When that component also has children, `key={length}` is refused with BF101. A component inside the row's element (`<li><Count n={length} /></li>`) renders.
  
  **Breaking.** `DestructureSpelling`, which a template adapter passes to `spellDestructureLocals`, has a new required member:
  
  - Upgrade `@barefootjs/jsx` and the adapter packages together. An older adapter with this compiler throws `spelling.length is not a function` on a loop that destructures `length`.
  - An adapter maintained outside this repository adds `length(parent)`: the spelling it already uses for a `.length` member read.

### Patch Changes

- ac20b6c: A value in a template-literal attribute that also holds a ternary between string literals or a `Record` lookup now prints as it does in the same literal without it, and as Hono prints it. An absent optional value prints `undefined` instead of nothing (`/x/` is now `/x/undefined`). On Mojolicious and Xslate, a prop typed `boolean` prints `true` / `false` instead of `1` / `0`, and a required prop typed as an array of strings, numbers or booleans prints its items instead of a memory address; other arrays, untyped values, and props read through a props object not named `props` print there as before when present. Give the prop a default (`{ d = '' }`) to print nothing. Recompile the templates to get the new output.
- 393d774: Fix `([, value])` and `([key])` over `Object.entries()` / `.entries()` rendering the wrong slot, or nothing, on template adapters.
- 8aa8b86: An `entries()` row bound to one name (`pair => pair[0]`) now renders the `[key, value]` pair. Template adapters rendered only the value under that name, and `items.entries().map(pair => …)` dropped `.entries()` in the Hono and client output. In client rendering, such a row inside another loop or over a static array still binds the element, as before.
- decde5f: Fix delegated events on keyed loops when a user binding has the same name as a local of the generated row lookup (`key`, `li`, `target`, ...). Such a handler could fail to parse, throw, read the generated value instead of yours, or never find its row. A `key` that contains the loop parameter's name inside a string (`key={"v-" + v}`) now finds its row too.
- 2768f06: Fix delegated event handlers on loop rows whose `key` reads the loop index (`key={i}`): clicking the row no longer throws `ReferenceError`.
- 306366a: Bind the position param of `Object.entries(o).map(([k, v], i) => …)`, which was dropped on the server render and in the client JS (`ReferenceError`, or a read of a prop or outer variable of the same name). This covers a `.map()` directly over `Object.entries(x)`, `x` a name or property path. Template adapters now refuse a row of plain elements that reads the position with `BF101` (add `/* @client */`). A component row (`<Row n={i} />`) on the Go template adapter is not covered: its server render still lists no rows. `entries()`, `keys()` and chained sources are unchanged.
- ca9e596: Fix `Object.keys(o).map((k, i) => …)` rows rendering the value as `k` on Go, and leaving `k` unbound on Mojolicious. The first param is the key whatever params follow it. Mojolicious binds no position for the second one: a row whose template reads it keeps failing at render, as before.
  
  A position read through a row-body `const` (`const pos = i; return <li>{pos}</li>`) over a record's `Object.keys` / `Object.values` is now refused with `BF101` on template adapters instead of rendering the key, or nothing, as the position. Iterate without the position, or add `/* @client */`. Hono now renders it.
- 4a078b2: Bind the position param of `Object.keys(o).map((k, i) => …)` and `Object.values(o).map((v, i) => …)` when `o` is typed as a record and the row renders `i` directly in a child or attribute of plain elements. Template adapters refuse such a row with `BF101` (add `/* @client */`).
  
  Still unfixed, compiling as before: an `o` typed as optional, as a generic or with an unresolved type; component rows; a position read only by an event handler, a `ref`, a function, a row-body statement or a `/* @client */` expression.
- 10a4ba5: Client rendering now shows data strings as text in arrays that a `.map()` callback builds together with JSX, as server rendering does.
  
  Copies of such an array (`[...out, label]`, `out.concat(label)`) now render their JSX entries as elements, not as tag text. A string built from such JSX (`.join()`, or `+` in a `reduce`) renders as text, matching server rendering.
- 4e9db39: Client rendering now keeps JSX as elements, and data strings as text, when a `.map()` callback assigns the array after declaring it (`let out; out = [<b />, label]`), as server rendering does.
- fcf346b: Client rendering now keeps JSX as elements when a `.map()` callback assigns it with `??=`, `||=` or `&&=` (`let el; el ??= <b />`), as server rendering does.
- 042da7e: Fix client rendering of `Object.entries(o).map(([k, v]) => …)`: rows now read `k` and `v` from the `[key, value]` item instead of throwing `ReferenceError: k is not defined` or showing the index and the whole tuple. Loops over `Object.entries` / `keys` / `values` nested inside another loop now reconcile against that array, not the object itself.
- 176515a: Treat the key of `Object.entries()` / `Object.keys()` as a string. Comparisons such as `k === 'x'` no longer compile to a constant false, `k + 1` concatenates, the Go adapter binds an `Object.keys()` callback param to the map key instead of the value, and the ERB adapter converts Symbol hash keys to strings. Array `.entries()` / `.keys()` positions stay numbers.
- fc9318e: The template adapters now render nothing for a boolean member of an object-typed prop, as Hono and the client do: `<p>{props.cfg.on}</p>` printed `true` (`1` on Mojolicious and Xslate).
  
  This covers a member read directly, behind `??` or `||`, in a ternary, through a const, signal or memo, and off a loop row. Two reads still print the boolean: an alias of a signal or memo getter (`const read = shown`), and, on Go, a memo such as `createMemo(() => props.cfg.off ?? 'none')` read through a const (`const via = shown()`) or behind another `??`.
  
  On Mojolicious and Xslate, a number member holding an infinity now prints `Infinity` / `-Infinity`, not `Inf` / `-Inf`.
  
  The compiler has to resolve the member's type. A value of a `Record<string, boolean>` or of an `any` prints as before, and so does a member of a utility type (`Readonly<Cfg>`, `Pick<Cfg, 'on'>`), an indexed access type (`Root['cfg']`) or a generic type (`Box<boolean>`).
- abfc1be: A variable named `markupOrEmpty` no longer makes the compiled client JS throw at runtime.
- @barefootjs/shared@0.47.0

## 0.46.0

### Minor Changes

- 96c0262: Template adapters other than go-template now report BF101 when the server render reads a member of a signal or memo that holds the whole props object, such as `createMemo(() => ({ ...props }))` read as `m().title`.
  
  Their templates have no variable for `props` itself, so such a read rendered empty or failed at render time. A signal or memo that is just the props object (`props`, `({ ...props })`), or is computed from one that is, is also no longer written into these templates when the server never reads it, which fixes a render failure on ERB and Mojolicious.
  
  **Breaking.** A component that built and rendered correctly can be refused now, where the read did not show in the server output: the prop was not passed, or the read sat in a condition that was false on the server or in a `.map` over an empty list. Read the prop from `props` where it is used, or defer the read with `/* @client */`. For a read in a `.map` preamble local, put the marker on the whole `.map`.
- e03d3d1: Template adapters no longer render a memo or signal such as `'n=' + tags().length` or `rows().filter(r => tags().includes(r)).join('|')` as empty or `NaN`.
  
  Their type was guessed from an operand inside them. A memo or signal guessed `number` is now typed a string when its expression proves it is one, and one guessed `boolean` when it is a `.filter(…).join(…)` call. Local constants are unchanged.
  
  On Mojolicious and Xslate, booleans filtered and joined into such a string are now spelled `1`, not `true`, wherever the string is concatenated, interpolated or passed to `String()`.
  
  **Breaking.** On go-template the field of such a value on the generated `Props` struct (not `Input`) becomes `string`. Hand-written code assigning a number or bool to it stops compiling; assign a string instead.
- 74a7380: The template adapters now report BF101 when a `"use client"` component's own markup reads a const that no template can compute: one built by an array method with a callback, or a method or getter of an object literal.
  
  For example, `const joined = props.items.map(s => s.toUpperCase()).join(', ')` read as `{joined}`, or `{api.count()}` with `const api = { count() { return props.items.length } }`. Before, such a read rendered empty, took the wrong branch, or failed the server render.
  
  **Breaking.** A component that compiled before can now fail to compile. To keep it, compute the value in your backend and pass it as a prop, or defer the read to the client with `/* @client */` at the start of the enclosing `{…}`. One exception: for a condition or ternary inside a loop row that is a component, where the array is a module, local or inline array, or a prop reached through `!`, `??` or `as`, the marker compiles but can render nothing (it does when the loop is not itself under a condition or inside another row). Pass the value as a prop there.
  
  This includes reads that used to render correctly: one behind a condition that is false on the server (such as `{open() && <b>{joined}</b>}` in a closed menu or dialog), one in a loop over an empty list, one inside a child's children that the child does not render, and one whose server value happened to match the empty result (a false condition or boolean attribute, the `.length` of an empty list).
  
  Reads in places where `/* @client */` was seen not to work are not refused. These include an attribute on an element under a condition (`{open && <p title={joined}>t</p>}`) or in a nested loop, and text under a component inside a loop row, where the client does not declare the const; anything under a component returned from an `if` branch (the final return after a guard included); text in a root fragment or its elements; and returned conditions or the condition at a loop row's root. Also not refused: values passed to a child component or a context provider, element spreads, early `return` conditions, `key`, the content of `<textarea>`, HTML `<title>` and `<style>`, server components (no `"use client"`), and reads through a second const (`const b = joined + '!'`). Text whose kind the syntax does not show is not refused either: a `find()` result read as `{found}`, or a method that returns a prop, still renders empty without a diagnostic on Blade, ERB, Jinja, MiniJinja, Pebble, Twig and Xslate.

### Patch Changes

- 48c54fc: Apply default callback parameters when statically evaluating array transformations for server rendering.
- f4a7e72: Report BF101 when a computed child attribute reads a value changed by a component-body statement, even if a later static spread overwrites the attribute.
- f2bd523: Report BF101 when a child can read a prop whose value depends on a component-body statement that does not run during server rendering. Continue to accept child props known to be read only on the client.
- 2e13291: Allow client-only mounts to pass values written during component initialization to children. For server templates, check the winning child input after static spreads and follow direct same-file forwarding to the component that reads it.
- a081a8c: Keep component render literals from replacing references that can be mutated or compared by identity. Preserve undefined in generated client literals and allow static mapped arrays to join with a local constant separator.
- 5fdc8f1: Report BF101 when render templates cannot preserve the identity of a statically evaluated component constant, including client registrations emitted for Hono. Keep scalar reads such as array length available when the reference comparison occurs only in an event handler or effect.
- 043d04c: Allow client-only reads of destructured bindings when client initialization preserves writes made by defaults. Continue to refuse server reads and out-of-order client reads that would lose the write, including writes reached through a directly called local helper.
- 4ec4f84: Report BF101 when a writing destructuring default would call a component helper before its declaration in client initialization.
- 9be551c: Report BF101 when rendering would lose an assignment that a destructured prop default makes to an earlier binding.
- 6983a44: Render child props from component-local object and array literals that read signals or memos, including nested const references and object spreads. Report BF101 when the template cannot access a binding required to build the value. Allow Go type generation to consume serialized IR for client-only memos that read these literals.
- b7c4fdc: Resolve bare local functions consistently in JSX text, branch tests, scalar and JSX fallbacks, and template-literal interpolations. A function renders as an empty child, remains truthy and non-nullish for branch selection, and contributes its source when interpolated into a string.
- 90d0635: Keep named callbacks and other opaque function reads available to the existing adapter lowering paths. Report BF101 for explicit function string coercion or a call that a JSX fallback would evaluate twice. Fold short-circuited function reads before checking for reachable calls.
- 98b1146: Resolve local function members before template prop lookup, and report BF101 for unsupported local function coercions or a JSX fallback that would call a callback-taking helper twice.
- 2947b66: Preserve short-circuit evaluation when a markup expression reads a local function. Function reads used as JSX children or tests keep their JavaScript behavior, and observable function values whose runtime source cannot be established report BF101.
- cff4467: Template adapters now render a call of a function that returns a markup-looking string, such as `'<s>missing</s>'`, instead of leaving it empty.
  
  The function was mistaken for a JSX helper because its body contained `</` or `/>` inside a string, comment or regular expression.
- 1a1c6d5: Resolve module array constants used as template method receivers so these calls use the declared array during server rendering.
- 475f84f: Fix module-level `var` declarations in a loop header producing a Hono module that fails to parse, or one that runs the header initializer a second time.
  
  A destructured `for-of` / `for-in` header (`for (var [a] of list)`) that has to be kept for server rendering is now kept as the whole loop instead of a bare `var [a]`. A `catch` binding pattern with a writing default is kept the same way. When the loop is already kept, its header declaration is no longer repeated after it.
- 2726da8: Match JavaScript when rendering module array membership with nested booleans or named constant needles, and when joining a sliced or flattened module array.
- 15234b8: Skip evaluating non-literal local consts passed to same-file child props that template rendering never reads, while preserving inputs needed for independent hydration. The separately imported child case remains tracked in the conformance registry.
- 905f2aa: Render a bare local function as empty JSX text even when a prop shares its name. Resolve the read where it appears so a branch-local function leaves an outer value visible outside its block.
- 31f9d46: Preserve outer props captured by filter predicates in client templates and during hydration, allow repeatable calls to the shared evaluator's global built-ins, and report BF101 when a server template cannot evaluate a non-synchronous array callback.
- 4067216: Preserve outer destructured prop reads in client templates and hydration when an authored callback parameter shadows the compiler's props parameter.
- 648324b: Report BF101 for server-template reads of component constants whose initializers contain an unavailable imported helper call. CSR continues evaluating those initializers and dynamic date fields in JavaScript.
- 490a6dd: Settle constant date fields and record reductions during compilation. Report BF101 when a render reads an imported initializer whose value cannot be proved.
- 555cece: Render proven component constants consistently across server templates and client mounts, including `void` fallbacks and callback transforms over static arrays. Report BF101 when the template reads an initializer in these shapes whose value cannot be proven.
- 1b422dd: Preserve JavaScript values for straight-line compound assignments and writes to uninitialized locals, including prop values captured by event handlers before a later call or mutation. Allow independent local and prop-backed folds in the same component and reads of signal getters and memo accessors in later seeds. Report BF101 when reassignment timing cannot be represented.
- f1c462d: Report BF101 when a template reads a component constant that depends on an unavailable import, including imports whose local name shadows a JavaScript builtin.
- 346027f: Render prop-derived component constants such as `Math.max`, string uppercase conversions, and filtered array counts in client templates. Template adapters now lower filtered array counts through their existing predicate support and retain BF101 for unsupported predicates.
- @barefootjs/shared@0.46.0

## 0.45.0

### Minor Changes

- 3ae4190: The SSR seed plan now carries the refusal text and remedy of the legacy server-value passes, so one reporter decides and emits every plan-covered server-value refusal (BF101) with the same message, location and count as before. `refuseUninlinableSeedCalls` is gone; the other five passes keep only the checks no plan step can express (a declaration without a step, a template position), each with a header comment that says why. `@barefootjs/jsx` no longer exports the individual `refuse*` passes or `refusalOwner`; adapters call `refuseSettledSeeds` with a settlement recorder. No diagnostic changes.
  
  The serialized plan's `reason` values are unchanged.
- f3d4daf: The Go adapter now settles every server-read signal, memo and child-prop seed: it either emits a constructor value that computes it or records BF101 at the declaration, instead of leaving a zero value the template then renders.
  
  Shapes the Go evaluator did not compute before (array filters and slices, `split`, `at`, nullish and conditional fallbacks over module values) are now computed at construction. Two shapes still have no Go form and are refused with a remedy: a `split` result read from a signal or memo (`go-constructor-nested-method`) and the same shape passed to a child prop (`go-constructor-child-prop`); mark the declaration `/* @client */` to render it after hydration. `@barefootjs/jsx` exports `walkServerReads` and lets an adapter tell the expression serializer which methods its evaluator supports.
  
  A child component's server-read inputs are now found however it reads them (destructured name, `props.x`, bracket, rest, default, pass-through), and a provider or default context value under a key such as `onDuty` is kept unless the member is a callback.
- 6a903d8: Template adapter code that previously compiled with a silent fallback seed now fails with BF101 at the declaration when the server reads a value the seed plan cannot compute. Compute the value in the backend and pass it as a prop, or defer the reads with `/* @client */` when no child prop reads the value.
- f84fd6e: A markup read through a module `let` that the file writes, or a module object it mutates at top level, is no longer folded into a stale literal. For `let n = 1; n = 2; const B = n`, `{B}` rendered `1` on the template adapters and in the Hono output while JS renders `2`; the template adapters now refuse the read with BF101 (compute the value in one `const` initializer instead; `/* @client */` is not offered because the client output drops the module write), and the Hono output keeps module-level write statements in source order so it renders `2`. The write analysis also sees `delete`, writes through an alias, `Object.assign` and array mutators, and an object or array literal passed to an unknown function; child inputs the server reads are covered. A module `let` that nothing writes still folds (a static loop over an unwritten array `let` keeps rendering), and a module `const` is unchanged. The decision lives in one function (`hasStableRenderValue`) that every literal-const resolver calls.
- 7f0e60a: The SSR seed plan no longer has an `opaque` step kind: every step is `env-reader`, `derived`, `static`, `unread` or `refuse` (with a reason), the plan is JSON-serializable (an `env-reader` step's `reader.methods` is now an array), and `IRMetadata.serverValueShadow` is gone. Adapter output and compile diagnostics are unchanged; custom adapters that switch over `SsrSeedStep` must handle the new kinds.

### Patch Changes

- a718382: Compute server-rendered signals and memos from visible module literal data and source-earlier memo dependencies.
- 29024a2: Preserve declaration-time reads across supported straight-line component reassignments. Constants, signal seeds and memos see the value at their declarations, and statically resolved calls through immutable closure aliases see the value at each call. Writes with unproven callback timing and mutations outside the supported assignment forms still report BF101.
- e6ddab5: Report BF101 when a template adapter cannot lower a server-read derived seed, including seeds read in provider values. Preserve successful seed assignments for client-only reads. Evaluate callback methods on proven empty arrays without running their callbacks.
- e0b4358: A destructured callback parameter read inside a nested arrow (`({ id }) => ({ read: () => id })`, `({ id }) => () => id`) is now rewritten to the synthetic parameter like every other read, minus the names the nested arrow's own parameters shadow. The name used to stay as written, so `freeIdentifiers` reported a dependency that does not exist and a prop or const named `id` in scope could be captured. The destructure rewrite, the rest-usage check and the binding inliner now share one shadow-aware walk instead of three copies.
- bc920b5: A nested object pattern over props (`function N({ o: { x = 1 } = {} })`, `const { o: { c } } = props`) is now refused with BF101 on every adapter.
  
  Before, the leaf name (`x`, `c`) was bound in no output: Hono read it unbound (a 500 at render), CSR threw a `ReferenceError` on mount, and the template adapters emitted a read of a name nothing declared, with no diagnostic. Read the outer prop and its fields explicitly (`props.o?.c`) until the nested form is supported.
- 46ecd85: A destructured props binding that the render body reassigns in a straight line (`let { b = 'x' } = props; b = b + '!'`, also as a destructured parameter) now renders its reassigned value on the server, in the client and in CSR. Before, Hono dropped the write and rendered the declared value (`x` where the source gives `x!`), and every template adapter refused with BF101. The analyzer now turns each such write into a versioned `const` at the write's position (`b_1`), keeps the original destructure and its defaults, and resolves every later read to the version in effect there. Branch, loop and callback writes, `x++`, property and method writes, and array-pattern targets stay refused as before.
- bf33c11: Seed server-rendered signals and memos from proven static values, including comparisons, numeric Math calls and constant array mappings.
- e94954d: Record how each adapter settles the server-read plan steps; no output change.
- c5312d1: A component's IR metadata gains an observational `serverValueShadow` list, and each `opaque` step of the SSR seed plan records why the plan left it opaque (`cause`).
  
  The shadow says what each opaque step would become under the planned strict design (`unread`, `static` or `refuse`) and is computed on the live IR. No adapter reads either field and compiled templates and client JS are unchanged.
- d6f1b36: A template adapter no longer seeds a stale fallback for a signal or memo whose `||` / `??` left operand the compiler cannot evaluate.
  
  The SSR seed plan decided a derived step had a static value with an evaluator that treated an unresolved left operand as `undefined`, so `createSignal(S.at(1) || 'none')` over `const S = 'abc'` seeded `"none"` where JavaScript yields `'b'`. The plan now uses a strict evaluation (the JS value, or no value), so the template computes the step; an adapter that cannot lower the operand renders it empty and is pinned under the registry entry `static-seed-fallback-over-unresolved` until it is lowered or refused. Stash defaults for props are unchanged.
- @barefootjs/shared@0.45.0

## 0.44.0

### Minor Changes

- 376856a: Remove the `raw` field from the exported `ParsedExpr` object-literal variant, and change `ParsedExprEmitter.objectLiteral(properties, raw, emit)` to `objectLiteral(object, emit)`. The `raw` copy of the source was never updated when a rewrite changed the literal's properties, so what it printed could differ from the tree. Print the current properties with `stringifyParsedExpr(object)` instead.
  
  **Breaking.** An adapter or emitter of your own that implements `objectLiteral`, or reads `raw` from an object-literal node, must take the node and read `object.properties`. The nine bundled template adapters changed with it, so their published manifests now require `@barefootjs/jsx` of the same release or later (`>=` their own version, written when the package is packed): upgrade `@barefootjs/jsx` and the adapter together, and a package manager reports an adapter installed next to an older compiler, which would call its emitter with the old arguments.

### Patch Changes

- 7c0935a: Resolve destructured callback parameters in object property values and spread sources.
- 36038bd: Preserve async and generator functions, default parameters, and rest parameters when printing parsed expressions. Report named functions that reference their own binding as unsupported.
- 3a478af: Parsed expressions preserve binary and prefix operator tokens. Printed JavaScript keeps their spelling and grouping, and diagnostics name the operator when no template can lower it.
- d2f2d42: Preserve optional member access, indexed access and calls when printing parsed expressions. Report parenthesized chain breaks that the expression tree cannot represent.
- eaaa2b7: Template literal text containing a backtick, a backslash, or `${` now prints as JavaScript that re-parses to the same text.
- 67e7216: `exprToString` now prints the same text as `stringifyParsedExpr`, including escaped string literals and raw source for nodes the parser leaves unsupported.
- ac833f1: Print object literals from their current properties so renamed and inlined values appear in generated JavaScript.
- @barefootjs/shared@0.44.0

## 0.43.0

### Minor Changes

- 2d61f81: The compiler now records the scope units of a component (`<Region>`, `data-bf-permanent`) on the IR, for the scope-id work (`spec/scope-ids.md`, `spec/compiler.md` "Scope units"): each component call carries the unit it is written in or opens (`inUnit`, `opens`), the loops around it (`rowPath`), the calls it is an argument of (`passedVia`) and the props that cannot cross a unit (`unsendableProps`); each component carries the unit its root opens and where it renders what it receives (`metadata.scopeUnits`). `resolveCallUnit` and `crossesUnit` combine them. No emitted output changes. Three new build errors: `BF120` (two `data-bf-permanent` nodes with the same literal key in one file), `BF121` (a function, signal or memo prop given to a child that renders in another unit and initializes on its own) and `BF122` (a loop rebinds a name a dynamic permanent key reads).
- d4355e1: `<Region>` takes two props. An explicit `id="…"` (a string literal) is used as the region id; before, it was dropped silently and replaced with the derived one. `asChild` puts the `bf-region` marker on the single HTML element child instead of a wrapper `<div>`, so a layout keeps its own element; like the wrapper, that element persists across a navigation and only its children are swapped. Any other prop, a non-literal `id` or `asChild`, an id with characters other than letters, digits, `_ . : -`, two regions with one id in a file (across all its components), or `asChild` without exactly one HTML element child now fails the build with `BF028`. Derived region ids are now numbered per file rather than per component, so two components in one file no longer both emit `<file scope>:0`.
- e8bd573: Hono: a component without `"use client"` no longer sends its props to the browser. The only data in the page is the value of each prop passed to a `"use client"` component.
  
  Before, a server component that rendered a client component became a hydration root: all of its props were serialized into `bf-p` and its client JS was shipped, so a `token` or a whole `user` object passed to it ended up in the HTML. Now a server component emits no `bf-p`, no `bf-r` and no client JS. Each `"use client"` component it renders is its own root with its own props, so `<Avatar name={user.name} />` sends `{"name":"…"}` and nothing else of `user`. A JSX value among a root's props is rendered on the server and left out of `bf-p`.
  
  **Breaking, Hono only.** A server component can no longer contain the following. Each is a build error whose message names the fix:
  
  - `BF004`: a function passed to a `"use client"` component. Pass the values and define the function in the client component, or wrap it in a `"use client"` component.
  - `BF005`: an event handler or `ref` on an element. Move the element into a `"use client"` component.
  - `BF006`: a `/* @client */` expression. Move it into a `"use client"` component.
  - `BF007`: a `Context.Provider`. Use a `"use client"` component that takes the value as a prop and renders its `children`.
  
  Adding `"use client"` to the file fixes all four; its props then go to the browser. A `"use client"` parent with `"use client"` children, and the CSR adapter, behave as before.
  
  Every template adapter in this repository behaves this way (each has its own entry). `TemplateAdapter.serverComponentsStayOnServer` is how an adapter declares it, and an adapter that does not set it keeps the old behavior; `@barefootjs/jsx` exports `isServerOnlyComponent`, and `discoverComponents` in `@barefootjs/vite` takes it into account when deciding which files need a client entry.
- a993335: The compiler's file scope, and so a `<Region>`'s `bf-region` id, a private component's client registry key and every server scope id that names a region, is now a hash of the source path relative to the project root, no longer of the absolute path of the checkout that built it. `compileJSX` takes a new `projectRoot` option and `computeFileScope(path, projectRoot?)` a second argument; `@barefootjs/vite` passes Vite's resolved `config.root`. One source tree now builds to the same bytes at any checkout path, so a committed generated file that embeds a region id (the Go integrations' `components.go`) stops changing with where it was built.
  
  Breaking, once: region ids and private-component registry keys change for every project built through `@barefootjs/vite`, because their input changes from an absolute to a relative path. Ids written by an earlier build do not match a new build's (a page cached across the upgrade swaps its regions once). A file outside the root hashes its `..` path from the root; a compile with no `projectRoot` hashes the path as given, as before.

### Patch Changes

- 8438ca4: `findScope` no longer takes a root component's scope element for the scope of a different component when the root's id suffix happens to begin with `s` and a digit (e.g. `Counter_s1x9ab`). A slot-derived scope id must now end in one or more `_s<N>` segments after a `Name_<suffix>` base (`TodoApp_xyz123_s5`, `TodoApp_xyz123_s5_s2`) instead of containing `_s<digit>` anywhere. The rule is `isSlotDerivedScopeId` in `@barefootjs/shared`, used by the client runtime and by the code the compiler's test adapter generates. It scans the id once from the end, in time linear in its length.
- e8e8060: BF003 now covers aliased imports. A `"use client"` file that imports a component from a file without the directive through an alias (`import { Card } from '@/components/card'`) used to build without an error, and the imported component never hydrated. The `@barefootjs/vite` build now reports BF003 for it. It asks Vite where the specifier lands, and falls back to the project `tsconfig.json`'s `paths` when Vite has no answer. It reports only when that lands on a discovered component file; an alias neither defines is not checked. Fix it the same way as a relative import: add `"use client"` to the imported file.
  
  Vite discovery now classifies a file as a client component by the compiler's rule (a top-level `'use client'` statement), so a file whose `'use client'` follows another directive such as `'use strict'` gets its client bundle.
  
  `scanComponentFile` returns the new `componentImports`, `isClient` and `hasDefaultExport` fields, and `@barefootjs/jsx` exports `findAliasedClientImportsOfServerComponents`, `CorpusImportResolver` and `isServerComponent`.
- 07f6ae9: An interactive component that Hono renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node, or placed there by a layout) is now an independent root (spec/scope-ids.md "Ownership across units"): no `bf-h` / `bf-m`, a root marker and a `bf-p` of its own, so the router can replace the region or keep the node without asking a host that is gone or already initialized. An instance in the same unit as its host keeps its host link as before. A function, a signal or a memo given to an independent root now throws at render (`TypeError`, naming the component, the prop and the unit, with the ways out) where the compiler marked the call or the callee received a function; BF121 still reports it at build time where the compiler can prove it. `bfScope` takes the host link and the call's unsendable props, and `__bfUnsendable` joins the hydration props a compiled component accepts. Output changes for a child across a unit boundary: it no longer carries `bf-h` / `bf-m`. `@barefootjs/shared` exports `describeScopeUnit`, `ownershipWaysOut` and `unsendableCrossingMessage`, the words both errors use. The callee checks the props the caller passed, before defaults: a handler marked by name that holds `undefined` crosses nothing, and a function that arrives through a spread is refused. An independent root carries `bf-call`, the id its host would have given the call (`<host scope id>_<slot>`); `@barefootjs/shared` exports `BF_CALL`. `@barefootjs/client` keeps a server-rendered independent root when the first hydration rebuilds the conditional that holds it, fragment or element (the node is moved, not rebuilt as a hosted child), matching it to its call by `bf-call` and never by component name or order, and drops the host-link fallback of `$c` / `findCommentChildScope`: a child in another unit carries no host link, so nothing looks it up through one.
- 48e38bc: Hono renders no longer put a random suffix in a component's `bf-s`. A compiled component names itself with the new `bfScope` (`@barefootjs/hono/scope-ids`), which mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md): the same page renders to the same ids on every request, whichever async boundary settles first. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element, and an `:n` tag when it renders inside an async component or `BfAsync`. An id a host passes in (`__instanceId`) is used only when it belongs to the instance's own unit. Ids are random only for a compiled component stringified outside every render entry (`renderToHtml`, `renderToStream`, a `jsxRenderer` request). `@barefootjs/shared` exports `BF_PERMANENT` and `permanentKeyOf` (the router and the Hono runtime read a permanent node's key the same way), and `@barefootjs/jsx` exports `containsComponentCall`.
- Updated dependencies [8438ca4]
- Updated dependencies [07f6ae9]
- Updated dependencies [48e38bc]
- Updated dependencies [c01c807]
- Updated dependencies [1123ef1]
- Updated dependencies [a993335]
  - @barefootjs/shared@0.43.0

## 0.42.0

### Patch Changes

- 4375e9e: A component that reads its `children` through a body const holding a fallback (`const label = props.children ?? 'missing'`, `|| 'missing'`, `?? ''`, `?? false`, `?? 0`, over a destructured `children` too, and through a further `const d = label`) and renders it as text (`{label}`) now prints the children as markup on ERB and in the client template, as Hono does, where both printed the markup as escaped text (or, on ERB with a boolean fallback, nothing) before. The fallback is still escaped text. Phase 1 sets `IRExpression.childrenRead` on such a read. On ERB a `children ?? false` / `children || false` read, direct or through a const, now renders nothing for absent children instead of `false`.
- c97e919: On the template adapters, a closed rest key read inside a larger attribute value is now omitted when the caller omits the key, as Hono omits it. A closed rest spread repeated with no open spread between (`<p {...rest} {...rest}>`) reads `rest.id ?? (rest.id)` on its second expansion, which rendered `id=""` for an omitted `id`; an earlier attribute that becomes the rest's fallback (`<p title={rest.id} {...rest}>`) and a ternary branch (`title={on ? rest.id : 'x'}`) did the same. A present value, `''` and `0` included, renders as before. A caller that passes the key of a repeated rest still renders it once per expansion (limitation `closed-rest-repeated`).
- c3c9592: Every JS string literal the compiler writes into the client JS, and into the Hono adapter's marked template, is now spelled by one helper, `codeSafeStringLiteral`. It writes `<`, U+2028 and U+2029 as `\uXXXX` escapes, so a literal prop value, a quoted prop name, an attribute or key literal, a lookup table entry, a ternary branch, a controlled `<select>`'s option comparison, a loop row's quoted destructure key, a literal loop `key` or a closed rest key's literal fallback that holds `</script>` or a line separator no longer carries it raw into the emitted code. The literal still evaluates to the same string, and a literal without those characters prints exactly as before. `>` and `/` are not escaped: with `<` escaped no end tag or comment can begin, and paths, URLs and utility classes such as `[&>*]:w-full` keep their spelling (UnoCSS reads class names from the compiled output). `codeSafeStringLiteral` no longer escapes `>` or `/` itself, and `codeSafeStringArray` is exported beside it.
- 8fc0ee0: A const initialized by an immediately invoked zero-param arrow whose expression body gives the same value each time, writes nothing, holds no function and reads no binding it resolves to that is a `let` or `var`, and no name whose spelling the file writes anywhere, a prop included (writes are matched by spelling on purpose, a sound over-approximation: a write to another binding of the name, in a `switch` case or a computed key for one, also keeps the call and is refused rather than misattributed; a const or an unwritten prop named like an unrelated `let` is fine; a key or member name `arguments` reads nothing) (`const B = (() => ({ k: V }))()`, also nested, or under parentheses, `as`, `satisfies`, `!` or `<T>` at the callee or the result, module or component scope) now holds that body for every consumer, as `const B = { k: V }` does. Its reads render on the template adapters as they do on Hono, and on a client mount, where a template adapter rendered them empty before (also when the arrow read no other module const) and a client mount rendered a component const of that shape empty. A const whose initializer calls a function literal in place in any other form, at any depth (a block body, an argument, a body that constructs, samples or writes, a body returning a function, a call under an operator, in a conditional, a template literal, an array or object literal, an array iteration callback or the default of its parameter, or any such call in a `let`), is now refused with BF101 on the template adapters when the server render reads it, where its reads rendered empty or failed the render; `/* @client */` defers a markup read. `ConstantInfo.callsFunctionLiteral` marks such a const. The applied-arrow decision the client template uses moved to `applied-arrow.ts`; it no longer accepts a body that builds JSX, writes, or reads `this`, `arguments`, `super` or `new.target`, nor an optional call.
- 56f8e5f: The client-side render of a keyed `.map()` row puts the row's `data-key` where the server render does. When the row's component renders its first element from somewhere else (it returns another component, `return <Kid />`; a fragment or a branch starts with one; or it renders only the caller's children, `<>{props.children}</>`), `renderChild` used to add `data-key` to that element, which the server render leaves unkeyed, and a fragment that starts with a component and then renders an element of its own got the key on the wrong element. Such a component's template now takes the key and renders it on its own keyed elements (`keyRelay: true` on its `hydrate()` def). A mounted row still carries its key on its first element, where `mapArray` reads it.
- 225c4c7: The client-side template now evaluates a const whose initializer can give a different value each time it runs (it builds an object or array, constructs, calls, or creates a function anywhere: `{ k: 'v' }`, `mk()`, `new Date(0)`, `'x' + Math.random()`, also when it reads a prop or a signal) once per template evaluation, and every read in that evaluation sees the one value, as the server render does. The template wraps its body in `((__bf_const_B) => \`…\`)(<value>)`, where the value is what a read at the top of the template inlined before. Two reads of an object const are now the same object on a client mount (`B === B` rendered `false`), and two reads of a sampling const now see one sample. A const whose initializer only reads names and combines them with operators is still inlined at each read, byte-identical. The parameter name avoids every `__bf_`-prefixed spelling of the source file (`IRMetadata.generatedNameSpellings`), so a source callback parameter spelled like it is never captured. A const aliasing such a const (`const C = B`), or one whose initializer reads another fresh const (`const B = { a: A }`, also through an alias, a helper or a chain), is still inlined with the value it resolves to, so `C === B` and `B.a === A` remain `false` on a client mount (`module-const-alias-identity`, `module-const-member-alias-identity`). `ConstantInfo.freshPerEvaluation` marks a const whose initializer can give a different value each time.
- b94d989: A parameter prop whose default is not a primitive literal (`{ b = ['y'] }`, `{ b = fallback }` naming a module const) now applies that default in the client `template:` wherever the template reads it: through a component-scope const (`const local = [b.length, 'z']`), directly in markup, or through a memo or signal seed. The template binds each such prop with its default once per evaluation, in its top scope, and every read uses that binding, so a client mount with the prop omitted renders what the server renders, and a const read and a direct read of the prop see the same value. The binding is planned from the whole component body, and its value is evaluated as a template expression: a module const the default names is read as any template read of it is (one the template binds once is bound outside the props, so two defaults and a markup read of `const shared = ['x']` see one array), and a default naming a binding only the init body declares reads the bare prop. A default naming a name the component body binds again keeps the bare read.
- e81bfa1: A catalogued `Date` call on a `.map()` row (`rows.map(r => r.at.getUTCFullYear())`) is still refused with BF021. The message now says that the receiver is read through the loop row binding and that the Date lowering only resolves receivers read through props. Before, it claimed the method has no catalogued lowering. The loop-row message is used only when the same call would lower on a `Date` prop: a `toLocaleDateString` without an explicit literal `timeZone` keeps the uncatalogued message. For any call read through a loop row, the suggestion offers only the escapes that work on a row: a pre-computed per-row field, or a `/* @client */` revival of the row field for `Date` and `URL`. It no longer suggests adding a literal `timeZone` or passing the value as a prop, which only compile a prop's call. When the row field's type is unknown (it may come from a base type that is not declared in the file), only the per-row field is suggested, because a `new Date(...)` revival is wrong if the field is not a `Date`. For a receiver read through `?.`, the suggestion asks you to keep the null guard instead of offering an unguarded `new Date(...)` rewrite. A destructured row (`rows.map(({ at }) => at.getUTCFullYear())`) is refused the same way; before, it reached the template adapters as a plain method call on the row field.
- b778fe0: On go-template, a component called without children now reads `props.children` as `undefined`, as Hono does: `props.children === undefined` and a signal seeded from it take the fallback branch, directly, through a destructured `children` binding and when a parent forwards `children={props.children}` from a call without children. The generated constructor reads an `interface{}` Children Input field through the new runtime helper `bf.ChildrenIn`, which reads a field the Input leaves out as `bf.Undefined`; a parent writes an explicit children value through the new `bf.PassChildren`, so `children={null}` still reads as `null`. A Go host that builds a component's Input without `Children` therefore passes no children, where it passed `null` before. A concrete Children field (a required `children: string`) is unchanged.
  
  A signal seeded `<prop> ?? <fallback>` over a prop declared `unknown` or `any` (`createSignal(props.children ?? 'missing')`, or the same seed over a destructured binding of the prop, in the parameter or in a body destructure of the props object such as `const { children } = props`) is now typed `unknown` by Phase 1 instead of the fallback's type, so go-template holds whatever the caller passes, markup children or a number, instead of panicking at render with `interface conversion: interface {} is template.HTML, not string` (or `bf.OptOf: a int cannot be a string`). A prop with a concrete type and an explicit type argument keep the type they had.
- 1f9eb61: On go-template, a props member whose type is an inline intersection (`props: { data: A & B }`) now gets a generated struct with the merged members of every constituent, so its member reads (`props.data.label`, `props.data.at.getUTCFullYear()`) render the values instead of an empty string. Before, the member was an `interface{}` field holding the source-keyed map, which a capitalised member read could not find. The member may sit on an inline props type, a props interface, a destructured parameter, a named object type or an array element, and may be optional. An intersection whose properties are not its whole key set (a constituent with an index signature or a method, a mapped type, a generic, a `Record`, `any`, a constituent declared elsewhere) or whose members cannot be reconciled keeps the `interface{}` field as before; on a `props` object its member reads now go through `bf_get`, so both a declared key and a key no property declares (`props.data['extra']`) read. A whole value passed into a child's generated struct field (`<Show data={props.data} />`) is converted with `bf.Coerce`, so a prop typed by an inline object type or intersection can be forwarded to a child that declares its own. Phase 1 records `openMembers` on an object type literal and a type definition that declares a non-property member or type parameters. A destructured member typed as an intersection of same-file object types now carries that intersection as its `ParamInfo.type`, as the `props`-object form does. The new `inlineIntersectionMembers` export returns the merged members.
- 7931e8f: A module-scope array const built with a spread of a literal array const (`const BASE = ['y']; const ALL = [...BASE, 'z']`), or of an inline array literal, now renders on the template adapters as it does on Hono: a memo or signal seed reading it (on Go, a signal seeded with a member of a module array const, spread or not, still bakes `0`), an in-place read (`{ALL.length}`, `{ALL[1]}`), a loop over it and a child prop computed from it see the expanded elements, where they rendered empty (or `0` on Go) before. A spread of anything else (a call, a `Set`, an import), or one that would take an array past 1024 elements or a module past a bound on the nodes its expansions copy, is left as before.
- f7e23e4: A signal or memo that shares its name with a prop and transforms that prop (`createSignal(String(props.seed ?? 'none') + '!')`, a template literal, a ternary, arithmetic, a method call, `(props.x || 'a') + 'b'`) now keeps the transformation on go-template, which rendered the raw prop (`a` for `a!`, and nothing when the prop was absent). Phase 1 now keeps a same-named binding on the prop's template variable only when its seed passes the prop through, as `SignalInfo.propSeed` reads it: the bare read (`props.seed`) or its `??` fallback to literal data (`props.seed ?? 'x'`, `props.rows ?? []`). A `||` fallback (`props.count || 7`, which also replaces a supplied `0`) and a `??` fallback that reads another value (`props.label ?? props.other`) are separated too, since the prop's raw value cannot hold their result. Every other self-derived binding is renamed (`bfSignal_seed`, `bfMemo_seed`) before IR is built, the way a binding beside a raw read of the prop already was, so each backend seeds it from its own initializer. A block-bodied memo (`createMemo(() => { return props.x ?? 'k' })`) is renamed too.
- 0ec7c84: A signal seed, memo body or component const the server render reads, and a child prop value, that applies an operator no template lowers (`typeof x`, `a ** b`, `~a`, a bitwise or shift operator, `in`, `instanceof`) is now refused with BF101 on every template adapter. Before, it rendered empty (`null`, `undefined` or `0` on some adapters) where Hono renders the computed value, with no diagnostic; a child prop passed such an operator in place was already refused everywhere except Go. The operator may sit directly in the declaration, in a callback it runs (`items.filter(t => typeof t === 'string')`), in a memo another read reaches, in a block-bodied memo whose single statement returns it (`() => { return typeof props.x }`), or in a member of an object literal a memo returns (`() => ({ kind: typeof props.x })`). A component const object literal is refused only when a read reaches the member that applies the operator: `{o.n}` beside `kind: typeof props.x` still renders as before. A block-bodied memo with more statements is not refused yet. `/* @client */` on the read defers it to the client, except for a value a child prop reads, which renders on the server whatever directive the prop carries. An operator in a function that is stored and never called is not refused.
- 0263c60: An attribute written after an open spread now overrides the spread's value for that attribute when the bag holds it under a React-style key: `<label {...rest} htmlFor="y">` with `rest.htmlFor` set renders one `for="y"` on Hono, where it rendered `for="f" for="y"` before. This also applies to the other keys Hono renames in a spread (`httpEquiv`, `crossOrigin`, `itemProp`, `fetchPriority`, `noModule`, `formAction`) to a key that spells the attribute in another letter case (`tabIndex` beside a later `tabIndex={3}`, `viewbox` beside a later SVG `viewBox`), and to a spread of a props object whose type admits undeclared keys (`props: Record<string, unknown>`). A spread written after the attribute still wins over it, on the server, at hydration and after a prop update. Hydration no longer re-applies the bag's value over the later attribute, and the client template renders the attribute once. A later expression that evaluates to `undefined` now removes the bag's value, as JSX does. The template adapters still render both values for an open bag; that case is tracked in the known-limitation registry.
- Updated dependencies [0263c60]
  - @barefootjs/shared@0.42.0

## 0.41.4

### Patch Changes

- 3876b51: A memo or signal over a component-scope array const (`const local = ['y', 'z']; createMemo(() => local.length)`) now renders the value JS computes on every template adapter, instead of an empty value or `0`. A derived seed whose value the static evaluator cannot resolve is no longer treated as constant, so the template computes it; the evaluator reads `.length` of a resolved array or string; and a component-scope array const that holds a prop-derived element (`[items.length, tag]`) is inlined where a template reads it. A read of an array const that spreads an element (`[...b, 'z']`) is refused with BF101 instead of reading an unbound name.
- 2b1fe89: A binding that a top-level statement in the component body writes after its declaration (`local.push('z')`, a reassignment in a loop, a property write, a write in a callback the statement runs in place such as `xs.forEach(x => out.push(x))`) is now refused with BF101 where the compiled output read it as it was declared while JS reads the written value. Before, the server render showed the value from before the statement (`{local.length}` rendered `1` where JS renders `2`), and a memo, signal seed or constant declared after the statement was computed too early on the client as well. Two reads are refused: a read by the component's own markup (directly, through a function it calls, or through a memo, signal seed or constant declared after the statement), which `/* @client */` defers to the client, and, in a `'use client'` component, a memo, signal seed or constant declared after the statement. Give the binding its final value where it is declared instead. A memo, signal seed or constant declared before the statement (a primitive or a shallow copy taken from the binding), a constant declared after it that only captures the binding in functions it creates or stores, a read of another `props` member than the one written, a value handed to a child component as a prop, a read in an event handler or effect, and a write inside a callback that runs later compile as before. Such an in-place callback write now also keeps the written constant from being inlined by its declared value in client JS.
- 4c49aa8: A child component the client mounts in place of a placeholder (a child deferred to init because a prop reads an init-only value, or a child inside a client-built loop row) now mounts inside its parent when that parent is a `<p>` (also through a `<span>` in it), a `<tbody>`, a `<tr>` or an `<svg>`. The client template's placeholder was a `<div>`, which the HTML parser moves out of those parents (it closes the paragraph, is placed before the table, or ends the SVG), so the child landed outside its parent. The placeholder is now a `<template data-bf-ph="…">` element, which parses in place in every such parent. The runtime locates placeholders by their attribute as before, so output compiled earlier keeps working.
- e9e0525: Derive the client-JS reference graph's edges for IR expression text (templates, handlers, effects) and module function bodies from facts the analyzer records in Phase 1 (`IRMetadata.sourceFacts`: free identifiers and `object.member` reads of the AST each text is printed from), instead of a token scan. A member name, an object key or a callback parameter no longer keeps a same-named module declaration alive in `initX` (a server-only `const label = process.env.X` threw a `ReferenceError` at hydrate when a handler read `D.label`). A member read through the props object, the rest bag or a component constant that aliases one (`const p = props; p.n`) still counts as a use of that prop. A text Phase 2 builds itself has no recorded facts and keeps the token-scan fallback.
- 4b7f698: A component const computed by a catalogued method on a literal (`['doc', 'api'].includes(props.kind) ? 'known' : 'other'`) or read from an env signal (`createSearchParams()`'s `sp().get('sort') ?? 'none'`) now has a CSR-template form, so a client-side mount renders its value in the first template pass instead of `undefined` (an empty attribute and empty text until `init` ran). The template check took a call with a prop argument for a helper that must not run at template scope; a method of `ARRAY_METHOD_NAMES` on an array or string literal (or on the result of another such method), and a call of an env signal's getter (which the template lambda declares itself) with the read-only `get` / `getAll` / `has` / `toString` methods on its result, are pure by construction and are accepted whatever the adapter allows. A const read through such a const, or through a local const holding the literal, resolves too. A call with a helper argument (`includes(bump(props.kind))`) and a method that is not catalogued still stay out of the template.
- b37dab4: A component-scope const that reads a parameter-destructured prop whose default is a primitive literal (`function Label({ s = 'd' }) { const local = [s, 'z'] }`, or a default reading such an earlier binding, `{ a = 'A', c = a }`) now applies that default when the client template inlines it, in markup, a memo, a signal seed and a child prop, instead of reading `_p.s` bare. A default that allocates or names a binding (`{ b = ['y'] }`, `{ b = fallback }`) is still read as `_p.b` there: copying its text into each read would evaluate it once per read and resolve it against the template's scope. The template's relocation of a const also splices each rewrite once, so a default's own text (a string that spells another prop's name) is kept as written.
- 727948f: A const initialized by a call of a zero-param helper (`const B = mk()`) now renders on a client mount when the helper is not declared at module level, for example because it reads another module const (`const V = 'v'; const mk = () => ({ k: V })`). The client template splices the helper into the const as `(() => ({ k: ('v') }))()`, and the template-safety check refused that call, so `{B.k}` rendered empty, an attribute was dropped and a condition took the false branch. An applied zero-param, synchronous, expression-bodied arrow is now accepted exactly when its body is, provided the body evaluates the same each time: the template splices it at every read of the const, so a helper that calls anything (`Math.random()`, `Date.now()`, a method) or constructs a value is still left to init. A helper with parameters, a `function` declaration or an immediately invoked arrow that reads a module const still renders empty client-side (the immediately invoked arrow is registered as `module-const-iife-reads-module-const`).
- d7788ff: A stateless client component whose template reads a module const initialized by a module helper call (`const mk = () => ({ k: 'v' }); const B = mk()`, or `{ ...mk('v') }`, read as `{B.k}`) now declares that helper in its client module. The client template inlines the initializer, so it used to call an undeclared `mk` and a client mount threw a `ReferenceError`. The module also keeps the imports that helper reads, including a runtime export imported under an alias (`import { untrack as read } from '@barefootjs/client'`): a stateless component's client module now resolves its imports as a stateful one's does. Such a helper named like a runtime helper the client JS calls (`escapeText`) is refused with BF057, as it already was in a stateful component.
- 51eeefa: A `Date` prop declared on a base interface (`interface Props extends Base`) or an intersection constituent (`type Props = Base & { ... }`) is now seen by the date lowering. Before, `props.at.getUTCFullYear()` rendered an empty string without any diagnostic on the mojolicious, xslate, jinja, erb, pebble and rust adapters, and failed at render time on go-template. When the props type inherits from a base that is not declared in the file, a catalogued `Date` method called on a prop the file cannot see is refused with BF021 instead of rendering empty. Intersection members are combined per member, independent of arm order (`Base & { at: Date }` with `Base.at: unknown` works in either order), parenthesized and nested intersection arms count, and irreconcilable declarations of a Date-method receiver are refused. A lowering plugin that claims the call is honoured before the refusal. The same checks apply at every depth of the receiver chain (`props.data.at`), and `Date` intersected with `Date | null` narrows to `Date`.
- 59f681d: A `Date` prop declared on a constituent of an inline intersection props type (`props: Base & { label: string }`) is now seen by the date lowering, the same way the alias form (`type Props = Base & { ... }`) already is. Before, the inline form lowered to `unknown`, so `props.at.getUTCFullYear()` rendered an empty string without any diagnostic on the mojolicious, xslate, jinja, erb, pebble and rust adapters, and failed at render time on go-template. Parenthesized and nested constituents, object literal constituents, constituents that extend a base interface and destructured parameters all resolve; a constituent declared outside the file, or irreconcilable declarations of the receiver prop, are refused with BF021 as for the alias form. `TypeInfo` gains optional `inherits` / `inheritance` fields, set only on the props type of such a component.
- 1e620ea: A `Date` reached through a props member whose type is an inline intersection (`props: { data: A & B }`, `props.data.at.getUTCFullYear()`) is now seen by the date lowering, the same way the alias form (`type Data = A & B`) already is. Before, the member lowered to `unknown`, so the read rendered an empty string without any diagnostic on the blade, erb, jinja, mojolicious, pebble, rust, twig and xslate adapters. The member may sit on an inline props type, a props interface or alias, a destructured parameter, a nullable union arm or a deeper member; a constituent declared outside the file (or that is not a reference or object literal), and irreconcilable declarations of the member, are refused with BF021 as for the alias form. Every intersection `TypeInfo` from source now carries its constituents in `inherits` / `inheritance`; its `kind` stays `unknown` (the props parameter's own intersection stays `object`), so type synthesis in the adapters is unchanged. On go-template the member is still generated as an `interface{}` field, so its member reads render empty (tracked as `go-inline-intersection-member`).
- 4a48381: The client template of a loop row now keeps a `{...props}` or `{...rest}` spread on the row's element. The component's init applied the caller's props only to elements outside rows, so a row built on the client (a client-only mount, or a row added after hydration) lacked the keys the server render has. `spreadAttrs` now attribute-escapes each value it writes and drops a key that is not one plain attribute name, so a caller's value cannot close the attribute or add an element to the template.
- 162ecc3: go-template now refuses, with BF101, a reactive expression (or an element, conditional, loop or component) as the child of a `<title>` / `<textarea>` in SVG or MathML content (`<svg><title>{props.tip}</title></svg>`). Before, it compiled without a diagnostic and rendered the `<!--bf:sN-->` slot markers as HTML-escaped visible text, because Go `html/template` reads `title` / `textarea` as RCDATA whatever the namespace and escapes every `<` there, so hydration could not find the slot. Literal text, a constant expression, and a `<title>` that is an HTML-namespace host (under `<foreignObject>`, `<desc>`, or an `<annotation-xml encoding="text/html">`) still render. The IR marks such foreign-content elements with `foreignRawTextTag`, decided once in `raw-text-host.ts`; the other adapters, which keep the comment-node markers, are unchanged.
- 21e3115: Client JS: a child component inside an inner `.map()` of the forwarded children of a signal-array row whose root is a component (`rows().map((o) => <Chip>{o.tags.map((t) => <li><Btn onPick={...} /></li>)}</Chip>)`) is now initialised, once per inner row, in both hydrated and client-built rows. Its handler prop was never attached, so clicking it did nothing.
  
  Inner-loop child components now resolve their props and children against every enclosing loop row, not only the immediate parent, so a handler two inner loops deep that reads the outermost row's item no longer sees `undefined`.
- 607273f: A keyed `.map()` row whose callback-preamble local feeds a conditional branch now shows the local's current value when the row is reused and the branch swaps. The branch's `template()` closure read the value from the row's first render, so a same-key row that got new data (the item, the index, or an outer signal) and flipped its condition in the same update showed the old value in the new branch. The compiler now re-runs the row preamble inside the branch template when the branch reads one of its locals.
- 3a730a8: A literal or bare boolean attribute followed by an open spread of the same key (`<p title="a" {...rest}>`, `<annotation-xml encoding="application/x-tex" {...rest}>`) now renders the key once on the template adapters, with the spread's value, as Hono and JS do. Phase 1 sets `IRAttribute.spreadOverridable` on the attribute: its own value when every later spread (a rest, the props object, a signal or memo getter, a loop row) lacks the key, and no attribute otherwise. `renderElementAttributes` renders that form for every template adapter, so the key no longer appears twice (a browser keeps the first). A key the rest destructure took, a spread that is a local `const` or a conditional object, and attributes with an expression value are unchanged; the remaining overlapping-key shapes are registered as the `attr-spread-key-overlap` limitation.
- 4dafc99: A memo that reads a plain key of an object const (`createMemo(() => H.safe)` with `const H = { safe: 'ok', get: () => … }`) now renders that key on the template adapters. An arrow-valued member no longer makes the whole const opaque to the SSR seed, so the memo rendered empty on Mojolicious, Xslate, Jinja, ERB, Pebble, Rust, Blade and Twig for a component-local const. The seed never evaluates the member's body: a read or call of the function member itself, or the object read whole, still has no static value. An object holding a function member, or naming `toString` / `valueOf` itself, is never coerced to a primitive (`${H}`, `H + ''`, `H == 1`, `join`): that read has no static value either, instead of crashing the compile. Go template did not resolve a memo over a module-level object const at all (`M: nil`, an empty render), arrow member or not; it now projects the key like it does for a component-level one.
- fe0e18e: Client JS: a module const's dependencies now come from the free identifiers of its initializer's AST instead of a token scan of its value text. An object key, a member name or a callback parameter inside a module const no longer keeps an unrelated declaration of the same name in the client module (for example a server-only `const label = process.env.X` that threw `ReferenceError` at hydrate). `extractFreeIdentifiersFromNode` also treats `function` expression, method and accessor parameters as bound, and no longer reports a method name or a destructuring key as a read (#3801).
- 2181ee2: Module consts keep module scope, and a component binding of the same name hides one inside the component only.
  
  - A component const named like a module const (`const x = 'module'` beside a component `const x = 'local'`) no longer makes the client script fail to load with `"x" has already been declared`. A read in the component is the component const on the server render and on the client.
  - A module const whose initializer reads a name the component also binds (a prop, a const, a signal, a memo) keeps the module value. On the Hono render it was moved into the component and read the component's binding; in the client script it was copied into the init body with the same result. The client script now evaluates such consts once in a module-scope replica (`__bf_module_<Component>`) and reads its members; a file where no name is shared is emitted as before.
  - A module function that reads a module const the component hides returns the module value on the client, and a component function named like a module function hides it there.
  - A module const declared after the component that reads it is declared in the Hono template and the client script (it was `late is not defined`).
  - A bare read of a name resolves to the component's declaration on every template adapter: `{z}` beside a module `const z = 'mz'` and a component `const z = 'lz'` (or a prop `z`) rendered the module literal.
  - A module function that reads a module object the component mutates (`box.n = 2`) shares that object with the replica: the replica declares it and the component reads the same object, so the handler sees the write even when another module helper reads a hidden name.
- 09fb4e5: A read of a key of an object const built with a spread of another literal const (`const B = { ...R, extra: 1 }` read as `B.k` and `B.extra`) now renders the value on every template adapter. The spread is expanded in the shared literal-const member lookup, in source order, so a later entry still overrides an earlier one and spreads chain. Before, the read was an unbound template variable: Mojolicious and Go template failed to render, and Xslate, Jinja, ERB, Pebble and Rust rendered it empty. A spread of anything that is not a plain literal const object (a call, a member, a `let`, an array) is still not expanded. Go template's own module-const key lookup also skipped spreads and returned the first entry of a repeated key; it now uses the shared lookup.
- bffeb33: A read of a key of an object const built with a spread the compiler cannot expand (`const B = { ...mk() }`, `{ ...R.sub }` over a non-literal member, a spread of a `let` or of an array, in module or component scope) now fails with BF101, escapable with `/* @client */`, on every template adapter. A read with a key only known at run time (`B[props.key]`, `B?.[k]`, `B[i]`, `B[sig()]`) is refused the same way. Before, the read was an unbound template variable with no diagnostic: it rendered empty or failed the render. A key listed after the last such spread (`{ ...mk(), k: 'v' }` read as `B.k`) still renders that entry, since the last entry of a key wins in JS, and a spread of a literal object member of a literal const (`{ ...R.sub }`, `{ ...R['sub'] }`) now expands like a spread of the const itself.
- da8841f: A module function that reads a module `let` the component (or a module function) reassigns and a module name the component hides now reads the module's own binding on the client.
  
  The function was kept in the component scope because the module-scope replica could not declare a reassigned binding, so its read of the hidden name resolved to the component's prop, const, signal or memo with no diagnostic (`g()` logged `prop2` where Hono renders `m2`). The client script now declares the `let` once at module level (`var counter`) and the replica assigns it at its source-order position (`counter = counter ?? <initializer>`), so the function, the component and any module function read and write one binding. A shared `let` initialized from another shared `let`, and a module const that copies a shared `let`, run in module order. This covers a `let` written in the render body, only in an event handler or only by a module function, a `let` without an initializer, an initializer that reads the hidden name, and a component binding that hides the `let` itself.
  
  A module `let` or `const` whose initializer is a logical, conditional, arrow or assignment expression (`let counter = base || 'x'`) is parenthesised as the operand of `??` in the client script. It was a SyntaxError that stopped the whole module from loading.
- 23adad4: A module `let` a top-level statement of the component reassigns whose initializer reads another module const or function (`const seed = ''; let counter = seed || 'x'`) now loads on the client and starts from the module value.
  
  The client script declared the `let` at module level (`var counter = counter ?? (seed || 'x')`) but copied `seed` into the init body, so loading the module threw a `ReferenceError` (or a `TypeError` for a module function the initializer calls) with no diagnostic. The initializer is now evaluated in the module-scope replica, after the module consts and functions it reads, directly or through a chain, and the replica assigns the module-level variable.
  
  A module const initialized from such a `let` that also calls a module function (`const initial = count + offset()`) now has the function declared beside it in the replica; it threw `ReferenceError: offset is not defined` on load.
  
  The wider replica is taken all or nothing: only when the replica can host everything it would evaluate (no `createContext`, `new WeakMap()`, bare `let` nobody writes or JSX const among it) and the file declares nothing the client script may evaluate at module level ahead of the replica besides plain values (no `/* @client */` module signal, memo or factory signal, no system construct, no other reassigned module `let` or arrow-bearing module const). Otherwise the client script is unchanged from before, so such a file keeps the load failure.
- d0c739e: A parenthesized type (`(T)`) now lowers exactly like `T`. Before, a props member typed `data: (AB)` (also `((AB))`, `(AB) | null`, `(AB)[]`, `Array<(AB)>`) lowered to `unknown`, and a props annotation or alias body written in parentheses (`props: ({ data: AB })`, `type Props = ({ data: AB })`, `type AB = ({ at: Date })`) recorded no members, so a `Date` read through it (`props.data.at.getUTCFullYear()`) rendered empty without any diagnostic on every template adapter and threw in client rendering. Those reads now render through the date helper, and a `Date` read on a loop row typed `(AB)[]` is refused with BF021 exactly as for `AB[]`. A grouped union (`locale: ('en-US' | 'ja-JP') | 'en-GB'`) now lowers exactly like the flat `'en-US' | 'ja-JP' | 'en-GB'`, so a union-typed `toLocaleDateString` locale written that way compiles instead of being refused with BF021.
- 335ac66: `exprToString` and `stringifyParsedExpr` now parenthesize an operand that binds looser than its position, so a printed expression keeps its tree: `(size ? A : B).xmlns` no longer prints as `size ? A : B.xmlns`, nor `(a + b) * c` as `a + b * c`. A server-render seed computed from a local helper whose body reads a member on a conditional, logical or binary operand (`() => (on ? 'abc' : 'de').length`) now renders the value JS computes on every template adapter instead of the last arm's read.
  
  A computed member read prints with its brackets (`(flag ? a : b)[0]`, `x["a-b"]`), and a nested object literal or unsupported sub-expression keeps its own source text, so `x => ({ a: x })` and `(await a).k` print back as written instead of repeating the whole expression.
- 0f0bb02: A dynamic child of `<style>`, `<script>`, `<textarea>` or `<title>` now renders its bare value, with no `<!--bf:sN-->…<!--/-->` slot markers. Raw text and RCDATA read no comment, so the markers used to become literal text (a style rule dropped, a script statement commented out, a textarea showing the markers) and the client's comment-based update found nothing to update. The element's own content is rewritten on a signal change instead. Only HTML-namespace hosts are affected: inside `<svg>` / `<math>` (and under a MathML `annotation-xml` without an HTML `encoding`) the markers stay. A textarea's leading line feed is stripped the way the HTML parser does, so hydration keeps the server-rendered value. Shapes the update cannot express (a conditional or element child, a `/* @client */` expression, reactive text inside a conditional branch, a component's children, or any row-fed text in a loop row) are refused with BF021. go-template still refuses dynamic text in `<style>` / `<script>` (BF101).
- f057fd4: The text of an HTML `<style>` or `<script>` element is no longer HTML-escaped. The HTML parser decodes no character reference in these elements, so `<style>{'a[href="x"] > b { color: red }'}</style>` used to reach the CSS parser as `a[href=&quot;x&quot;] &gt; b`, on the server render, in the client template and after a reactive update alike. A static or dynamic child now prints as written on every adapter. Each `<` that could begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each `&` that could begin a character reference (one followed by an ASCII letter or `#`) is rewritten to an escape CSS and JavaScript / JSON read back as the same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a `<script>`. The rewrite is applied to the element's whole text in one call, after its text and expression children are joined, so a value cannot close the element or open a tag after it, whether the sequence sits in one child, is spelled across children (`<style>{'<'}{value}</style>`), or the element ends up in SVG / MathML content, where its text is parsed as markup and character references are decoded. `<textarea>` and `<title>` decode references and keep the HTML escape. A backslash already in front of such a character is honoured: `"\<b"` stays the string `<b` (the escape replaces the backslash and the character together; after an even run of backslashes it is inserted).
  
  A `<` or `&` used as an operator directly before a letter outside a string (`i<n`, `a&&b`) is rewritten too; write it with a space (`i < n`, `a && b`). Code that must be emitted byte for byte goes through `dangerouslySetInnerHTML`. A data block that holds markup (`<script type="text/template">`) cannot be written through a child; use `dangerouslySetInnerHTML`.
  
  The IR lists that text as `IRElement.rawTextContent` (decided once in `raw-text-host.ts`), `@barefootjs/shared` exports the encoder as `escapeRawText`, and each backend runtime gains the matching `raw_text(tag, parts)` helper, so a compiled template needs the runtime released with it. go-template prints literal text this way and still refuses a dynamic child of these elements (BF101).
  
  Reading the component's `children` in a `<style>` / `<script>` (`<style>{children}</style>`) is now refused with BF101: the children arrive as rendered, HTML-escaped markup, which cannot be turned back into the text they were written as. Pass the text as a prop instead.
- 5fe4637: A memo, a signal seed, a child prop or a markup call that reads a component-scope array literal with a spread element (`const local = [...b, 'z']; createMemo(() => local.length)`, `createSignal([...b].length)`, `<Kid n={local.length} />` on Go, `{api.add()}` for `const api = { add: () => [...b, 'z'].length }`) is now refused with BF101 on every template adapter, instead of rendering empty (or `0` on Go) where JS renders the computed array. `/* @client */` on the read defers it to the browser. A const that only an uncalled stored function captures (`const api = { label: 'ok', add: () => local.length }`, read as `api.label`) is no longer treated as read on the server.
- 16c1114: A spread bag key now renders with the attribute name the Hono reference gives it. Pebble's `spread_attrs` renamed no key, so an open rest bag's `className` rendered as `className="..."`; it now renames the same eight React-style keys Hono does (`className` → `class`, `htmlFor` → `for`, `crossOrigin`, `httpEquiv`, `itemProp`, `fetchPriority`, `noModule`, `formAction`) and writes every other key as it is. On every template adapter, a closed rest spread (`{...rest}` whose keys come from the props type) or a local object const spread rendered `htmlFor` (and the other six names) as written, renaming only `className`; the expanded keys now go through the same shared table (`SPREAD_KEY_ATTR_NAMES` in `@barefootjs/shared`).
  
  The last write of a renamed key now wins exactly once in the shapes below. A literal written before an open spread (`<label htmlFor="x" {...rest}>`) is dropped when the bag carries `htmlFor` (also `className`, `httpEquiv`, and on Pebble, whose spread helper renames all eight, `crossOrigin` and the rest; adapters declare this as `TemplateAdapter.spreadKeyRenames`), instead of rendering two `for` attributes of which a browser keeps the literal; the same guard applies to a literal folded into a closed rest spread's key before an open spread, and reads a bag that may be omitted nullish-safely (`bag?.title`). A literal written after a closed rest spread (`<label {...rest} htmlFor="x">`, also `className`) drops that key from the spread's expansion, so the element renders `for="x"` once; a client-only (`/* @client */`) attribute after the spread leaves the rest's value in place.
- c9bc3a6: A literal attribute before a spread whose bag carries the same attribute under another JSX key now renders once, with the spread's value, as JS spread order requires. On Hono and Pebble this covers a key that spells the attribute in another letter case (`<p tabIndex="1" {...rest}>` with `rest.tabIndex`), which a browser takes for the same attribute; on Hono it also covers a key the spread renames (`htmlFor` beside `for`, `crossOrigin` beside `crossorigin`), which rendered twice before. A literal that spells a closed rest's key in another letter case (`tabindex="1"` beside a rest declaring `tabIndex`) is now merged with it on every adapter, before or after the spread. Names are compared as the HTML tokenizer compares them, folding only the ASCII letters, and only where the attribute a key renders as is certain: a boolean attribute (`hidden`, `readonly`) and an SVG key the reference kebab-cases (`strokeWidth`) keep matching by their exact name, and two keys of one closed rest that differ only in case stay separate writes. A later open bag that writes the attribute now replaces a closed rest's key whether the caller passed it or the literal fallback applies.
- 38f223f: A child component imported from another file and rendered inside a static array row (`rows.map(r => <li><Badge n={n()} /></li>)`) is now named by an `@bf-child` import marker, so the bundler includes the child's client JS and the child follows a signal passed as a prop. The marker was only emitted for loops reconciled as composite elements.
  
  The arms of a `/* @client */` conditional are now emitted inside the `<!--bf-cond-start-->` / `<!--bf-cond-end-->` marker pair the server renders for it, instead of as `bf-c` elements that the server never emitted. Before, a `/* @client */` conditional with single-element arms mounted nothing after hydration, outside a loop as well as inside a static array row. A conditional that is not `/* @client */` is unchanged.
- a12903c: A conditional in a `.map()` row over a static (non-signal) array now stays live when its condition is fixed for the row but the row still needs wiring. Two cases were baked once and never updated:
  
  - A branch that reads a signal, memo or prop, or holds an event handler or `ref`, while the condition reads only the row: `ROWS.map(r => <li>{r.on ? <b>{count()}</b> : <i>off</i>}</li>)` kept the first value of `count()`, and a handler inside the branch was never attached (#3911).
  - A condition that reaches a signal only through a component-scope helper written as a `function` declaration: `function isSel(id) { return sel() === id }` with `ITEMS.map(it => <li>{isSel(it.id) ? <b>on</b> : <i>off</i>}</li>)` never switched branches, while the same helper written as an arrow did. A helper call that takes no row argument (`isOn() ? … : …`) never switched for either spelling (#3912).
  
  Such a loop is now reconciled like a signal-backed one. A row whose condition and branches read only the row, a literal, or a local helper that reads no component state keeps the static path and its client output. A call to an imported helper is not followed and is treated as before.
- a853e96: Template adapters: a boolean that reaches an output through a memo, a signal seed or a local constant now renders as the same boolean read directly does: nothing as a text child, `true` / `false` in an attribute. The operand typing read such a value's type off the last operand of its initializer (`createMemo(() => props.no ?? 'x')` was a `string`), so every template adapter printed `false`, and Mojolicious and Xslate `0`. It now reads what the initializer proves from its operands (`??`, `&&`, `||`, a ternary, a comparison, a getter read), in declaration order, so a memo over a memo or a local constant is typed too. A signal or memo without a declared type is typed the same way, so an operator over one whose initializer is a proven number or string (`createSignal(initial)` with `initial = 0`) is spelled natively instead of through the runtime helper.
  
  Go template: a signal or memo field takes that type instead of the last operand's, and a `props.x ?? fallback` seed over an `interface{}` prop field applies the fallback when the prop is nullish instead of comparing it with the fallback type's zero value, including a fallback that is itself a zero value (`props.x ?? false`, `?? ''`, `?? 0` over a `string | boolean | number` prop). Mojolicious and Xslate: a loop row's union-typed member (`data-v={r.v}` with `v?: string | number | boolean | null`), a boolean row member and a boolean memo in an attribute print `true` / `false` instead of `1` / `0`, and `String(v())` of a signal seeded with `props.x ?? false` prints a number it holds as that number (#3789).
- Updated dependencies [f057fd4]
- Updated dependencies [16c1114]
- Updated dependencies [c9bc3a6]
  - @barefootjs/shared@0.41.4

## 0.41.3

### Patch Changes

- 8f89504: go-template now renders a `.map()` over a module- or function-scope array of literals when the row body mixes the row with the component's own scope. `QS.map(q => <li data-on={q === 'x' ? '1' : '0'} data-label={props.label}>{q}</li>)` was refused with BF101 ("computed value") as soon as the row held a ternary, a `` `${q}-${props.label}` `` attribute, a conditional on the row or a prop read; only a row of plain `{q}` unrolled. The unrolled row now folds the row's values into each expression (`q` becomes `'x'`, `item.on` its value) and lowers what is left through the ordinary path, so props are read as outside a loop. The same fold lets a nested static loop read a signal in its row, so the `signal-read-in-nested-static-loop` and `conditional-nested-const-loop-source` limitations are fixed. A `Record` lookup keyed by the row inside a template attribute is still refused. `@barefootjs/jsx` adds `foldStaticBindings` and a `parsedCondition` on a template attribute's ternary part (#3798).
- e900b5c: A conditional branch of a `.map()` row that calls a function now updates when the row is reused with a new item under the same key. In `{rows().map(row => <li key={row.id}>{row.wait === 0 ? '0s' : fmt(row.wait)}</li>)}` the branch `fmt(row.wait)` kept the value the row was first rendered with, while the same call directly in the row (`<li>{fmt(row.wait)}</li>`) updated. It affected any call in a branch that is a bare expression: a module, imported or component function, a method (`row.label.toUpperCase()`), a global (`String(row.n)`), a call inside a template literal, the right side of `&&`, and a signal read through a call (`fmt(scale())`) (#3894).
  
  One kind of branch is still not re-run, as before: one that can reach a value the component's caller supplied that may be, or may build, an element (`props.renderNode ? props.renderNode(node) : <Default />`). Such an element has its own state, so the row keeps the one it got when the branch was mounted. This holds however the value is reached: a bracket access (`props['renderNode'](node)`), a deeper member, the prop passed as an argument, or a component function or const that reads it (`const draw = n => props.renderNode(n)`). A prop whose declared type holds data only (a string, number or boolean, an array or object of those, or a function returning one, such as `format: (n: number) => string`; an object type with a method, index signature, call signature, `extends` clause or type parameters is not proved data-only) does not count, so a branch calling or reading it is re-run like any other.
- @barefootjs/shared@0.41.3

## 0.41.2

### Patch Changes

- de232f5: A component-local or module-scope const whose initializer allocates (an object or array literal, `new X()`, a call, a function expression) and reads no signal, memo, prop or reactive brand now reaches a child component prop as that one value (#3868). The client prop getter used to return the initializer itself (`get token() { return { n: 1 } }`), so each read of the prop built a new object and `props.token === props.token` was false after hydration or a client mount, while SSR passed one object. The getter now returns the binding the declaration created. A primitive const and a const that reads reactive state still expand as before.
- 15ec3ba: A destructure default that reads a const is applied on SSR by every template adapter (#3725, #3791). Before, `const DEF = 'z'` with `const { b = DEF.toUpperCase() } = props` rendered `b` empty when the prop was omitted, where Hono renders `Z`; a parameter default reading a module number const (`{ start = START }`) left a signal seeded from it empty, and the Go template adapter did not apply a module-const default at all. The default is now resolved once, lexically, into the expression it stands for: a body destructure reads the component's consts (which hide a module const of the same name), a parameter default reads the module's, and a zero-argument call of a function returning one expression reads that expression. The SSR seed plan's prop steps and Go's props constructor both apply the resolved expression, after every prop it reads. A default that reads a signal, a memo, a `let`, a reassigned const or a function a template cannot inline is refused with BF101 where the server render reads the prop (a read deferred with `/* @client */` is not refused), instead of rendering the prop empty. The Go template adapter also refuses a default reading a const that its props constructor cannot build, as it already did for one reading an earlier prop.
- 642221b: A parent's Go output no longer depends on which file of a build compiles first (#3753). `@barefootjs/vite` compiles every component onto one adapter in file-name order, and the adapter knew a child from another file only when that child's file had already compiled and declared more than one component. So `<CheckIcon data-slot="indicator" />` dropped its `data-slot` whenever the child collected it in a rest bag from a file that sorted after its parent, or that declared only that one component, and a parent wrote a child's Input field through `bf.Coerce` or not depending on the order. The adapter now reads each relatively imported child file from disk and registers its components' shapes before the parent generates (again when the file changes), so the parent builds the same constructor in any order. Aliased imports (`@/components/...`) are not resolved this way yet.
  
  A compile started from inside another compile now restores the outer compile's component scope when it finishes instead of clearing it, so a file-private component keeps its file-scoped client registry key (`Helper__<hash>`) whether or not the child's shape was already cached.
- 7ee3403: A local function, const or module binding that shares its name with a typed prop of a `(props)`-arg component keeps its lexical meaning on SSR (#3721). Before, every template adapter read `value()` (with `function value() { return 1 }` and `props: { value?: number }`) as the prop, so a supplied `{ value: 9 }` rendered `9` where Hono renders `1`. The SSR seed plan and the static SSR defaults now treat a prop as a bare name only where the component binds it (`templatePropReadParams`, the decision the client template already used). A zero-argument call of a function that takes no parameters and returns one expression (a `function` declaration or an arrow `const`, component or module scope) now renders as that expression in markup, memo bodies and signal seeds. A zero-argument call of any other local function is refused with BF101 instead of rendering an unbound name or the prop, in markup and wherever the server render reads it through a memo body or a signal seed (a read deferred with `/* @client */` is not refused). Each such call is resolved lexically: a component declaration of a name hides the module one whether or not a template can inline it, a module function's body reads the module's bindings beside a component binding of the same name, and the BF101 refusal follows what a server-rendered position reads through const initializers and inlined functions, with loop rows and callback params shadowing as in JS.
- e7c3786: An attribute bound to a loop row's optional member (`rows.map((r) => <li data-tone={r.tone} />)` where `tone?: string`) is omitted on a row that lacks the member or holds `null`, as Hono omits it, instead of rendering `data-tone=""` (#3728). The template adapters now read the nullish decision from the row's declared element type, through the same `BindingScope` row typing the other row reads use: a member read (`r.tone`, `r.meta.tone`), a destructured row param (`({ tone }) =>`) and a nested loop's rows are all covered, whether the loop ranges over a prop, a signal or a typed module const. An untyped module-const array of object literals is typed by the row shape the literal spells, a key some row omits being optional. A present value, `''` and `0` included, still renders.
- d03b301: A module or component-local literal const read with a key it does not have renders `undefined`, as Hono does, on every template adapter (#3813). `const QS = ['a', 'b']; const REC = { k: 'v' }` read as `QS[9]`, `QS['01']`, `QS[-1]`, `REC['nope']` or a nested `NEST.a.c` omits the attribute, renders nothing in text, takes the right side of `??` and the falsy branch of a ternary. Mojolicious used to fail the render (`Global symbol "$QS" requires explicit package name`) and Go `html/template` with `can't evaluate field QS`; the other adapters read an unbound template variable, which renders empty by accident (and `QS[-0]` rendered empty instead of `QS[0]`).
  
  The decision is one shared helper, `lookupStaticConstMember` (`@barefootjs/jsx`), that reads the const's parsed literal: an element or listed key gives its value, and a key the literal provably lacks gives `undefined`, which each adapter spells. The literal-index form (`QS[-1]`) and nested reads go through it too. `lookupStaticArrayElement` is replaced by it. The computed-const object projection uses the same decision.
  
  A key the literal lacks but its prototype has (`REC['toString']`, `REC.constructor`, `QS['map']`) reads an inherited function in JS. Every template adapter now refuses it with BF101 instead of rendering it as missing; `/* @client */` defers the read to the browser. The refusal is one decision (`spellStaticConstMember`), taken where an adapter spells the read and, by one shared pass (`refuseInheritedConstServerReads`), in every value the server render computes: a server-rendered position, and each signal seed, memo body, const initializer and called function it reads (`walkServerReads`). Names resolve lexically and a function is entered only where it is called, so a loop row named like a client-only helper, or a listed key read beside a client-only method (`{H.safe}|{/* @client */ H.get()}`), is not refused.
  
  Go also spells a written `undefined` in a condition as `bf.Undefined` (it read a `.Undefined` field and failed the render), and omits an attribute whose value is `undefined` or `null` (it rendered `attr=""`).
- b22cfb7: An open-type `{...rest}` bag spread onto a child component now reaches the child on the client as JS builds it (#3714): the caller's props without the keys the component destructured, merged with the call's explicit props in source order. `initChild` used to forward the caller's whole props object, so a destructured key (`title` in `function Card({ title, ...rest })`) reached `<Tag {...rest} />` as well, an explicit prop written before the spread (`<Tag tone="first" {...rest} />`) always won over the caller's value, and the registration template left the spread out, so a client mount rendered the child without any of the bag's keys. The same now holds in a conditional branch and in loop rows, which used to drop the bag. A rest bound in the component body (`const { title, ...rest } = props`) leaves out only the keys that destructure takes; spread onto an element, it used to leave out every key the props type declares. A call that spreads the rest bag or the props object and has JSX children (`<Child {...rest}>{children ?? 'fallback'}</Child>`) now hands the child's client init those children, written last as JSX does; it used to hand over the caller's own `children` instead.
- 75a105a: `{...props}` inside a loop row, callback parameter, destructured field or local named like the component's props object now spreads that binding on the DSL template adapters (Blade, ERB, Jinja, Rust, Mojolicious, Pebble, Twig, Xslate) and in the Go template adapter's child-call planning (#3727). `rows.map((props) => <span {...props} />)` spread the component's own props on every row, where Hono spreads the row. The compiler now marks such a spread (`SpreadAttr.shadowsPropsObject`) and every adapter asks one shared `spreadsPropsObject` helper, instead of each comparing the spread's text with the props object's name. Go still refuses a spread of a row onto a child component with BF101.
- @barefootjs/shared@0.41.2

## 0.41.1

### Patch Changes

- 22ed84f: A module or component-local const holding a static array or object literal, passed whole as a child component prop (`<Kid xs={QS} />` beside `const QS = ['a', 'b']`), now reaches the child on every template adapter. Each one passes the literal as if the source had written it in place, where it used to hand the child an empty value. Hono and the client JS still pass the const itself, so the child keeps the const's identity. The IR records the literal on the prop (`ExpressionAttr.staticConstLiteral`), and `templatePropValue` is the one place that substitutes it.
  
  An array of object literals passed as a child prop is refused with BF101 on every template adapter, also when a const holds it (that used to render the child empty). Go used to drop such a prop silently, even when written in place. The gap is registered as `object-array-literal-child-prop`.
- 77f1dca: The Mojolicious and Xslate adapters print the result of a number-returning builtin (`Number(x)`, `Math.abs` / `min` / `max` / `floor` / `ceil` / `round`) as JS does, in text, attributes, memos and loop rows (#3872). `isNumberValuedExpr` now counts these calls as number-valued, so their output goes through the runtime's `Number::toString` helper (`bf->string`) rather than Perl's own stringification. Before this change, Perl's `%.15g` dropped digits (`Math.max(0.1 + 0.2, 0)` rendered `0.3`, JS `0.30000000000000004`), and a perl built with `-Duselongdouble` added them (`Math.abs(-7.6)` rendered `7.59999999999999964`). `t/template_primitives.t` in the `BarefootJS` CPAN dist now compares the `abs` results as doubles, so it passes on a `-Duselongdouble` perl.
- @barefootjs/shared@0.41.1

## 0.41.0

### Minor Changes

- 3746839: Completes the JS `undefined` rollout (spec/js-undefined-value.md, step U9). Every template runtime carries `undefined` apart from `null`, so the `carriesUndefined` flag is removed from `NativeSafeTable`, which is now the native-operator claims alone (a claim over the `unproven` proof is excluded by the type), together with `collapsesNil` and the collapsed branches of the plan. The numeric / scalar `either` BF101 (#3700) is gone with it: `arithmeticCoercionOrRefuse`, `targetArithmeticCoercion`, `refuseAmbiguousNilArithmetic`, `refuseAmbiguousNilMemoArithmetic`, `AmbiguousNilArithmeticSink`, `arithmeticOperandNilIsAmbiguous` and `ambiguousNilArithmeticOperands` are no longer exported, and `arithmeticOperandCoercion` returns `null` for an operand whose nil may be either, which the runtime's helper reads exactly. `rewriteNilReadings` / `rewriteNilReadingsDeep` no longer take a target, `NilReadingSite` no longer has `target`, and `collectNullableOptionalProps` no longer takes one. Compiled output of these is unchanged.
  
  Three fixes ride along. An attribute bound to a signal seeded from an object prop's optional or nullable field (`createSignal(initial.label)`) is omitted when the field is `undefined` or `null`, instead of rendering `title=""`, on every DSL adapter. A static seed carries JS `undefined` through the SSR manifest: `extractSsrDefaults` writes an `undefined` array element or object member as the vector sentinel `{"$undef": true}` instead of `null` (and gives each of the seed's own `$`-prefixed object keys one more `$`, so data shaped like the sentinel, such as `{ payload: { $undef: true } }`, stays data), and every runtime's seed (`_derive_stash_from_defaults` and its ports; the new `decode_undefined` / `BarefootJS.decode_undefined` / `BarefootJS::Undefined::decode_undefined` / `Undefined::decode` / `manifest::decode_undefined` helpers, Java's existing `JsonDecode.materialize`) decodes it to the runtime's undefined value, so `createSignal([undefined, 'x'])` reads `undefined` at index 0 and `createSignal({ b: undefined })` keeps `b` as a present key holding `undefined`. Go bakes such an element or map member as `bf.Undefined`. `@barefootjs/jsx` exports `encodeUndefinedMembers`, `decodeUndefinedMembers` and `UNDEFINED_SENTINEL`, and `deriveStashFromDefaults` decodes the sentinel. A destructured object prop whose type has a `T | null` / `T | undefined` field (`{ initial }: { initial: { label?: string | null } }`) is typed like its `props`-object form instead of `unknown`, so Go no longer refuses a signal seeded from that field.

### Patch Changes

- 1293af9: Client JS now applies a prop's destructure default (`{ label = 'D' }`, and a body destructure of the props object) only when the prop is absent or `undefined`, as JS does: every live read, the CSR template, signal seeds and a written prop's local read `_p.label === undefined ? 'D' : _p.label` instead of `_p.label ?? 'D'`, so a `null` prop keeps `null` after hydration (empty text, no attribute) where it used to switch to the default. An author's own `props.x ?? d` keeps its `??`.
- 143fab3: The Jinja adapter and its Python runtime now carry JS `undefined` apart from `null` (`spec/js-undefined-value.md`, rollout step U2). Host `None` is JS `null`; JS `undefined` is the runtime's `UNDEF`, a `JsUndefined` (a `ChainableUndefined` subclass) that the `JinjaBackend` Environment uses as its `undefined`, so a never-set template variable is `undefined` too. A missing field, an out-of-range index, `.at()` / `.find()` with no result, the `undefined` identifier, `?.` over a nullish receiver and an omitted declared prop read as `UNDEF`. `String()` / template literals / `+` print it as `"undefined"` (`null` as `"null"`), `Number()` and arithmetic read it as `NaN` (`null` as `0`), `x === null` / `x === undefined` are strict tests (`bf.is_null` / `bf.is_undefined`; `x == null` is `bf.is_nullish`), `JSON.stringify` and the `bf-p` payload drop an `undefined` member and write an `undefined` element as `null`, `includes` / `indexOf` tell the two apart, a sort puts `undefined` last, and an optional method argument (`slice` end, `join` / `split` separator, `padStart` pad, …) takes its default only when it is omitted or `undefined`. A destructure default now applies only to an absent or `undefined` prop: an explicit `null` keeps `null`. The package exports `UNDEF`, `JsUndefined`, `is_undefined`, `is_null` and `is_nullish`.
  
  Migration: a host that passed `None` to mean "unset" now gets JS `null` semantics (`'btn ' + c` renders `btn null`, and a destructure default no longer applies). To leave a prop unset, omit its key; to pass a prop that is present and `undefined`, pass `barefootjs.UNDEF`. A host that builds its own Jinja `Environment` should pass `undefined=JsUndefined`.
  
  `@barefootjs/jsx`: `ParsedExprEmitter` gains an optional `nilTest` method, which the dispatcher calls for a nil-test plan (`nilTestOperand` names its operand), and `collectNullableOptionalProps` takes the target's `NativeSafeTable`: on a target that carries `undefined`, a defaulted prop whose type admits `null` is presence-uncertain too. Targets that do not carry `undefined` compile as before.
- 48c39e2: A spread of an object other than the component's own props onto a child component (`<Chip {...row} />`, a loop row's `{...r}`) no longer drops its keys:
  
  - Client JS: the spread merges with the call's explicit props in source order, in the CSR template (`renderChild`) and in the child's init. Init merges through the new runtime helper `spreadChildProps`, which resolves every read against the parts that have the key now, from the last part to the first, so a later value of the object reaches the child: a key it gains overrides an earlier explicit prop, and a key it drops brings that prop back. Nothing is evaluated until a read, so a spread in a branch the component did not take (the UI `Slot`'s `{...children.props}` with no `children` at hydration) is never evaluated. A child whose spread reads a value only init can see is rendered by init, as an explicit prop is.
  - A `{...props}` or `{...rest}` spread on the same call merges in source order with it: `<Tag {...childProps} {...props} />` lets the caller's keys win over the object's.
  - A `const` alias of a closed-type rest (`const a = rest`, through any number of hops) is the rest itself: its spread unrolls per key like `{...rest}`, so the keys the component destructured are not forwarded.
  - Go: the child's input is built one field per key at compile time, so an object spread onto a child component is refused with BF101 instead of rendering the child empty.
- a5f74ef: The primitive plan now reads each target's `carriesUndefined` flag (`collapsesNil`). On a target that carries JS `undefined` apart from `null`, an operand Phase 1 does not prove takes the runtime helper (no native claim over an `unproven` operand), a numeric `n?: number | null` operand is no longer refused with BF101, a string `c?: string | null` operand is left to `to_string` / `plus`, and `x === null` / `x === undefined` / `x == null` plan as the new `is_null` / `is_undefined` / `is_nullish` tests, which every emitter refuses loudly until its runtime gains them. Every target still declares `false`, so compiled output is unchanged. The `ssrDefaults` manifest entry of a prop without a default no longer carries `"value": null`; every runtime's seed reads the missing `value` as its nil, so rendered output is unchanged.
- 5128394: Adds the `carriesUndefined` declaration to `NativeSafeTable`: every template adapter now declares whether its runtime carries JS `undefined` apart from `null` (all `false` for now; nothing reads it yet, so compiled output is unchanged). The conformance vectors gain the `{"$undef": true}` encoding for JS `undefined` in arguments, expectations and evaluator environments, with new `undefined` cases and optional-argument twins; each runtime's harness decodes it, and the cases a runtime does not pass yet are listed in the expected-failure ledgers (including the new `eval-expected-failures.json`) or pinned as helper divergences, naming the rollout step that fixes them (spec/js-undefined-value.md).
- @barefootjs/shared@0.41.0

## 0.40.2

### Patch Changes

- 99f0140: A component-body object destructure that reads the props object through a `const` alias (`const p = props; const { value, label = 'none' } = p`, also through a chain of `const` aliases) now compiles like `const { value, label = 'none' } = props`. The compiler dropped the destructure with no diagnostic, so every read of a destructured name was unbound: Hono SSR threw a `ReferenceError` and the client JS read undefined names.
- 7853654: Template adapters: a callback body the runtime evaluator runs (`.filter`, `.some`, `.find`, `.reduce`, `.map`, `.toSorted`, ...) that reads `props.X` through the props object now sees the prop's value. The evaluator env bound `props` itself, which no template defines, so a predicate like `props.items.filter((i) => i > props.n)` kept every row on Blade, Jinja, MiniJinja, Twig and Xslate and failed to render on ERB, Mojolicious, Pebble and go-template. go-template also seeds a `.filter()` memo whose receiver is a destructured prop (`items.filter(...)`), which rendered empty.
- 75a4a50: A component-local or module object const, and a body destructure of one, now render what JavaScript reads on every adapter. Before, the compiler gave no diagnostic, and each of these shapes rendered empty, took the wrong branch, or failed at render time:
  
  - A component-body destructure of a const object or of the rest props (`const { tone, size } = conf`, `const { tone } = rest`) binds each name. Before, the destructure was dropped, and Hono SSR threw `ReferenceError: tone is not defined`.
  - A member read of an object const (`flags.label`, `flags.a ? 'big' : 'small'`) reads the value the literal gives that key, in text, conditions and attributes.
  - A record const indexed by a prop whose type is a union of string literals (`kind: 'ok' | 'err'`, also through a same-file alias or an intersection props type) reads the value of that key in a text child or a condition, and `undefined` for a key the record does not list. An index whose keys are not known at compile time (`kind: string`) could read a key inherited from `Object.prototype`, so the template adapters now refuse it with BF101 (BF102 on Go in a condition) instead of rendering empty.
  - A spread of a const holding a static object literal (`<Chip {...base} />`, `<div {...attrs}>`) passes the object's keys. Keys resolve last-write-wins against the element's other attributes and spreads, and against a key repeated in the literal.
  - In a `function C(props)` component, `const { label, ...rest } = props` binds `rest` to the remaining props, so `{...rest}` works. Before, Hono SSR threw `ReferenceError: rest is not defined`.
- 7b7f84b: A falsy value that `&&`, `||` or `??` returns now reaches an output as JS renders it.
  
  - An attribute bound to `&&` or a ternary branch whose value is an absent optional prop (`data-x={props.on && 'y'}`) is omitted, as Hono omits an `undefined` attribute, on every template adapter. It rendered `data-x=""` (Go: `data-x="false"` / `"0"`).
  - Mojolicious and Xslate print a comparison that `&&` / `||` / `??` returns as `true` / `false` in an attribute, a template literal and string concatenation (`data-x={items.length > 0 && 'y'}` rendered `data-x=""`, a template literal `0`), and write a boolean inside the array `JSON.stringify` writes as a JSON boolean (`[1,true,false]`, not `[1,1,0]`). The Perl runtime gains `boolean`, which returns a JSON boolean.
  - Go templates keep the left operand of `??` when it can never be nullish: a required `boolean` / `string` / `number` prop holding `false` / `''` / `0`, or a comparison. They took the fallback.
  - Jinja tests the left operand of `??` as a whole when it is a comparison or arithmetic (`(n > 1) ?? 'y'` tested `1` and took the fallback).
- 4968596: Go templates render the props a caller passes but a child does not declare when the child reads its whole props object (`<b {...props}>`), as JS does. They were dropped.
  
  - The analyzer records `IRMetadata.propsObjectObservedWhole`: whether a props-object component reads its props as a whole rather than through known keys.
  - Such a child gets the same open-ended bag a rest destructure gets, named after its props object (`Props map[string]any` on its Input and Props structs). A caller routes its undeclared props there at a plain, conditional, loop-row or static-loop call site, and the child's `{...props}` spread merges the bag with its declared props.
  - A static child loop now also routes a rest-bag prop into the bag instead of emitting a field the child's Input does not have.
- 692a53b: The hydration payload (`bf-p`) now carries every prop the client JS reads. Before, it missed keys the component reached only through a spread: a closed-type `{...rest}` spread onto an element or a child (Hono and Go template), and a whole `{...props}` or open `{...rest}` spread (Hono emitted no `bf-p` at all for a component that only forwards its props). Hydration then read those keys as undefined and removed the server-rendered attributes. Hono also left out a data prop whose name starts with `on` (`one`, `only`, `once`); only `on` followed by an uppercase letter is an event handler.
  
  The client template now reads a destructured prop used only inside a loop's `.filter()` predicate as `_p.<key>`. It emitted the bare local name, so a client-side mount threw a `ReferenceError`.
- c4a28d5: A JS boolean now renders as it does in JSX on every template adapter and in the client runtime (#3824 step 5).
  
  - A text child whose value is a boolean renders nothing, as JSX renders no `true` / `false` child (#3789). The shared plan decides it from the types: a child proven a boolean (or nil) renders only its markers, and a child that may be a boolean among other types goes through the new runtime helper `display` (`bf_display` in Go), which blanks a boolean. The client runtime's text writes (`escapeText`, `textOrNode`, the 'text' slot writer and `__bfText`) render a boolean as no text too, and a loop row's text slot is written through `textOrNode` instead of `String`.
  - Mojolicious and Xslate pass a boolean that leaves the expression as a JSON boolean (`boolean`), so it prints `true` / `false`, not Perl's `1` / `''` / `0`: a child prop (#3808), a signal seed, memo or loop-row local, a `JSON.stringify` element, a displayed text child, an inlined boolean `const`, a `createContext` default and a bare `<Child flag />`. A comparison concatenated to a string (`'c=' + (n > 1)`) prints `true` / `false` too. A test (`if`, `?:`, `!`) keeps Perl's own truthiness.
  - A signal or local constant initialized with a comparison or `!` is typed `boolean`, so its tests are native where the target's table allows it.
- 8a160ed: An index read (`a[k]`, `obj['a.b']`, `rows[1.1]`) now gives the JS answer on every template adapter and in every runtime's callback evaluator, decided once by the shared primitive plan (#3824 step 2).
  
  - An array, and a string, are read only through a canonical array index: `1`, `'1'` and `-0` read an element; `'01'`, `'1e0'`, `'-0'`, `1.1` and `-1` read nothing. A string reads one UTF-16 code unit (`'a😀b'[3]` is `'b'`). An object reads its own key by the key's string (`o[1]` reads `o['1']`, `o[null]` reads `o['null']`).
  - The template helper `get` (PHP's `index`) and the callback evaluator's index read are one implementation on every runtime. The evaluators of Ruby, Perl, Java and Go no longer convert a list key with ToNumber, so `rows.map(r => r[k])` reads nothing for `k = '01'` (#3802).
  - Jinja and MiniJinja spell their native `[]` only for a loop index on a proven array, and `bf.get` otherwise, so the string key `'1'` reads element 1 (#3802).
  - Go reads a literal key through `bf_get` instead of a field derived from the key, so `obj['a.b']`, `obj['*']` and `rows[1.1]` render (#3795). Go filter predicates accept an index read.
  - Blade reads a literal identifier key (`obj['id']`) through `$bf->index` like every other literal key.
- 92238dd: Number literals and unary `-` now compute and print as in JS on every template adapter (#3824 step 6).
  
  - A number literal is spelled from the shared primitive plan. A safe integer stays a host literal. Any other literal (`1e21`, `1e-7`, `1e20`, `0.1`, `9007199254740993`) is the runtime's `number` over its JS spelling, so Go no longer panics with `integer overflow`, Pebble and Xslate parse exponent literals, and Perl prints `1e-7`, not `1e-07` (#3814). A `-0` literal is `neg(0)`, so `1 / -0` is `-Infinity` (#3819). This also covers module and local scalar consts (`const NZ = -0`, `const BIG = 1e21`) and the Go constructor's literal child props and seeds.
  - A unary minus over a non-zero literal folds into the literal. Over any other operand it calls the runtime's `neg`, which is JS `-ToNumber(x)` and keeps the sign of zero. `neg` now coerces a numeric string on Go and Java, and returns `-0` for a zero operand on Go, Perl, Ruby and Java.
- 4a3b84c: Binary `+`, template literals and the nil reading of an omitted prop now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 4a).
  
  - A `+` is the host's `+` only over two proven numbers, the host's concatenation only when one operand is a proven string (the other through the runtime's JS ToString, `to_string`), and the runtime's JS `+` (`plus`) otherwise. A `+` over operands Phase 1 cannot type no longer adds a string as `0` (Go, Perl) or raises (Python, Ruby, PHP).
  - A template-literal part prints through `to_string` unless it is a proven string: `null` prints `null`, a number with `Number::toString`, an array joined with `,`.
  - An omitted optional prop (`s?: string`, `n?: number`) is read as `undefined` wherever its coercion is static, in every position: `props.s + '!'` is `undefined!`, `props.n + 1` and `props.n * 2` are `NaN`, `` `${props.n}` `` is `undefined`, and `props.n < 1` is false. This now also holds in `.filter()` predicates, body destructures, memos the Go adapter evaluates, Go child props, and Go attribute ternaries (#3740, #3750). An optional string row field under `+ number` concatenates when present and is `NaN` when omitted.
  - Every runtime's JS ToString joins an array with `,` and spells an object `[object Object]`, and `+` over an array concatenates. Ruby's `plus` rounds a sum past 2^53 as a double; the native `+` over two proven numbers keeps the host's exact integer sum there on PHP (an accepted gap, `plus-beyond-safe-integer`).
  - Go: an optional prop (a primitive or a literal union, `size?: '' | 'large'`) that a `+`, a template literal or a numeric operator reads by its nil, directly, behind a local constant, in a memo or in an attribute ternary, now has a nillable `interface{}` field in its component's `Input` and `Props` structs instead of a concrete `string` / `float64` / `bool`, so a supplied `''` / `0` / `false` is told from an omitted prop. Host code that sets such a field keeps compiling when it assigns a value; code that reads the field as a concrete type must type-assert. For example the integrations' `PostArticle` `PrevSlug` / `NextSlug` (read in a template literal) are now `interface{}`. An optional row field read the same way is refused with BF101 on Go: the row struct holds it as a concrete value.
  - Unchanged until the runtimes carry `undefined` (#3848): a string prop typed `?: string | null`, a `+` whose other operand is untyped, and an untyped nil in a template literal (pinned by `awaits-undefined-plus-shapes`); arithmetic over `?: number | null` stays a BF101 refusal.
- 280a54e: The relational operators `<` `<=` `>` `>=` and unary `+` now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 3).
  
  - A comparison is native only when Phase 1 proves both operands are numbers (a declared `number` prop counts; the host must pass JSON-typed values). Any other comparison calls the runtime's `lt` / `le` / `gt` / `ge`, JS Abstract Relational Comparison: two strings compare by UTF-16 code unit (`'10' < '9'` is true), anything else through ToNumber (`'10' < 9` is false, `' 3 ' < 4` is true, `null < 1` is true), and `NaN` makes every comparison false. ERB, Jinja and Pebble no longer raise on a string compared with a number, and MiniJinja no longer compares it as strings (#3805). An omitted optional number prop reads as `undefined` there, so it compares false.
  - MiniJinja always calls the helper: its own comparison orders `NaN` above every number.
  - A unary `+` over anything but a proven number calls the runtime's `to_number` (JS ToNumber) instead of being dropped or spelled natively.
  - The helpers and each runtime's callback evaluator share one relational implementation. The evaluators of Python, Ruby, Perl, PHP, Go and Rust compare strings by UTF-16 code unit instead of code point (`'😀' < '｡'` is true), and Java holds `-0` and `0` equal.
  - Each runtime's JS ToNumber (`to_number`, and the evaluator's) reads `0x10`, `0o17` and `0b11` as their values and the lower-case `infinity` as `NaN`; Perl reads `'-0'` as `-0`. The display helper `number` keeps its documented divergences.
- 9ceb061: `===` and `!==` now give the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 8, #3769).
  
  - A comparison is native only when Phase 1 proves both operands are non-nil and of the same primitive type, and the adapter's own operator is pinned for that type: Ruby, Python and MiniJinja `==`, Perl `==` for numbers and booleans and `eq` for strings, Kolon `==` for strings only. Go, Twig, Blade and Pebble keep calling `eq` / `bf_eq`. Native-safe rests on the declared types: the host must pass JSON-typed values (a `number` prop receives a number, not `'1'`).
  - Operands proven of different types fold to a constant: a `digits: string` prop compared with the literal `1` is `false`.
  - Any other comparison calls the runtime's `strict_eq`: Mojolicious no longer compares an untyped operand with numeric `==` (`'abc' === 0` was true), and ERB, Jinja, MiniJinja and Xslate no longer compare a nil or mixed-type pair with the host's `==` (`True == 1` in Python).
  - **Breaking for templates that compared objects or arrays:** `===` / `!==` with an operand that may be an object or array (an object, array or interface-typed value, an object or array literal, or an element of an array seeded with objects) is refused with BF101 on every template adapter (#3774). JS compares objects by reference, which no template runtime can tell from equal contents. Compare a primitive field (`a.id === b.id`) or defer the comparison with `/* @client */`. `x === null` and `x === undefined` are unaffected.
  - Go: an optional prop compared with `===` gets a nillable `interface{}` field in its component's `Input` and `Props` structs, so an omitted prop is not equal to `0` / `''` / `false`. Host code that reads such a field as a concrete type must type-assert.
  - ERB: the `strict_eq` helper compares an object or array that still reaches it by reference instead of raising.
- 6e34a7d: Every position that tests a value (`if`, `?:`, `!`, `&&`, `||`, a `.filter()` / `.every()` / `.some()` / `.find()` predicate) now gives the JS answer on every template adapter, decided once by the shared primitive plan (#3824 step 1).
  
  - Mojolicious and Xslate test through the runtime's JS `Boolean()` (`truthy`) unless the operand is a proven boolean: the string `"0"` is truthy and `NaN` falsy, as in JS (#3823). `a && b` and `a || b` still yield an operand, not a boolean.
  - Go templates no longer test with Go's own truthiness, which read an empty slice or map as false and `NaN` as true: `{{if}}` conditions, filter predicates and `&&` / `||` go through `bf_truthy` unless the operand is a proven boolean, and keep their short circuit.
  - Jinja, MiniJinja, Twig, Blade and Pebble test a required `boolean` prop or a `boolean`-typed signal or memo natively instead of through `truthy`; the answer is unchanged.
- e2ad390: Template adapters resolve a component-local array or record literal const read with a literal key (`QS[0]`, `QS.length`, `REC.k`, `REC['k']`) the same way as a module const, instead of rendering it empty. Which declaration a name reaches is now one shared decision (`resolveStaticConstBinding`): a component-local `const` hides the module const of the same name, and a const the component changes during render is not resolved.
- 52e3606: A component-scope const read inside a loop row now reads the const in the client JS when the row binds a name its initializer reads (`const b = a` read as `{b}` in `rows.map(a => …)`). The client row code spliced the initializer (`a`) into the row, where it read the row value, so a hydrated, client-built or updated row showed the row value instead of the const.
- e29679f: A module array const element read with a literal index (`QS[0]`) is now resolved to the element's typed expression (`lookupStaticArrayElement`). The template spells it exactly as if the source had written the element in place, instead of using a display string made before the expression's context was known. A `-0` element is now `-0` in arithmetic, as a written `-0` is, and no longer becomes `0`.
- 26e5e56: A module array const read with a literal index (`QS[0]`, `QS['1']`) or its `.length` now renders the element on every template adapter, in an attribute, text, a condition, a loop row and a child prop. Before, the template read `QS` as a variable it never receives, so the value was empty or the render failed. A module const that a prop or a component-scope binding of the same name shadows is no longer resolved to the module value. On Go Template, a module record read with a literal key (`REC.lf`) in a condition or passed as a child prop also resolves now.
- 411325d: Client JS now declares a module-scope declaration that only a props destructure default reads (`const DEFAULT = 'm'` with `{ m = DEFAULT }`, a member read `{ m = D.label }`, a helper call `{ m = fmt('x') }`, through a default chain `{ a = DEFAULT, b = a }`, or a signal seeded from such a prop). The client reads the prop as `_p.m ?? DEFAULT`, but the declaration was dropped as unused, so mounting the component without that prop threw `ReferenceError: DEFAULT is not defined`. A name that a component-body binding of the same name shadows is left as it was.
- f1b8f69: `ParsedExprEmitter` implementations now supply `primitives` (the operand typing at the emission site and a `NativeSafeTable`). `emitParsedExpr` passes each primitive operation's `PrimitivePlan` (from the new `planPrimitive`) as the last argument of `literal`, `member`, `indexAccess`, `binary`, `unary`, `logical` and `conditional`. The template adapters accept the plan and do not use it yet, so their output is unchanged.
- 32a43dd: A component that takes its props as one object under a name other than `props` (`function C(p: { label: string })`, also `scopeID` or `bfParent`) now reads `p.label` as its prop on the template adapters. Blade, Jinja, MiniJinja, Pebble, Twig and Xslate rendered the read empty, ERB raised `undefined method '[]' for nil` and Mojolicious failed with `Global symbol "$p"`. A `.some(r => r.id === p.skip)` / `.filter` / `.sort` / `.reduce` / `.map` callback the runtime evaluator runs now binds `p.skip` instead of an undefined `p`, on these adapters and on go-template.
  
  `BindingScope.forComponent(propsObjectName)` makes the component's props parameter name the props object identifier (`BindingScope.propsObject`); `isRootPropsObject`, `evalBody`, `lowerCallbackMethod`, `lowerSortComparator` and `sortEvalPlan` take that identifier. `propsObjectIdentifier` and `PROPS_OBJECT_IDENTIFIER` are exported.
- a76e035: A `{...props}` spread onto a child component inside a `.map()` row (a component row, an element row, a conditional in a row, a static-array row, a nested loop's row) now reaches the row's child in the client JS, merged with the call's explicit props in source order as on a non-loop call. Each row builder spelled the spread as a getter named `...`, so on mount, row updates and hydration the child received none of the caller's keys. A loop row named `props` is no longer taken for the props object. On go-template, an explicit prop reading the row written after the spread (`<Tag {...props} label={it} />`) no longer builds a constructor literal with the field twice.
- 8d0d457: Rest-binding and body-destructure shapes that compiled without a diagnostic and rendered wrong now render as JS does or are refused:
  
  - An attribute written before a closed-type `{...rest}` spread (`<Chip tone="x" {...rest} />`) keeps its value when the caller omits that key, on elements and child components, and hydration binds the same fallback (`_p.key ?? (earlier)`). A value that may have an effect, or a JSX element value, is refused with BF021.
  - A loop row or callback parameter named like the component's rest binding shadows it: `{...rest}` inside `rows.map(rest => …)` spreads the row.
  - A member read of a props-object body rest (`const { label, ...rest } = props`, `rest.id`) reads the prop on every adapter. A read of a key the destructure takes (`rest.label`), and a read or spread of the rest inside a binding that shadows the props name (`rows.map(props => …)`), are refused with BF101.
  - A component-body object destructure the compiler cannot collect (a rest element from a source other than the props object, a non-literal default, a source that is not a plain name, a `let` destructure) is refused with BF101 instead of being dropped.
  - Go: a child prop that reads the component's rest props through an expression (`tone={rest.tone ?? 'x'}`) is evaluated instead of omitted.
- 4cf4474: Client JS: rows of a static (module-const) array whose row component has a fragment root are now initialised after hydration and after a CSR mount, so their handlers attach. The row init looked rows up with an element attribute selector, which cannot match the `<!--bf-scope:-->` comment that scopes a fragment-rooted row. It now finds rows by slot through the new runtime helpers `childScopesBySlot` / `childScopeBySlot`, which match both forms. The same applies to a fragment-rooted component nested in a static array's element row or inner loop.
- 54fc487: Template adapters: a `+` whose string operand is typed only by its binding is now string concatenation, as in JS. A loop row field declared `string` (`rows.map((r, i) => r.id + i)`, a nested field, a destructured `({ id }) => id + n`, an element of a nested `string[]` loop) is typed from the row's declared element type, so `r.id + r.n` renders `a1` instead of `1`, `0`, or a render-time type error. A string prop keeps its typing when a loop param or `.filter()` predicate param elsewhere in the component reuses its name: `props.label + 1` renders `L1`, while the numeric param inside the loop still adds. String typing is decided at the read through the shared `BindingScope` on every adapter. An optional field (`id?: string`) is not treated as definitely a string, and `rows.concat(other)` keeps the row type only when `other` has the same element type.
- 5bb72fa: Static content that spells a template engine's own tag syntax now renders as written. JSX text such as `&#123;&#123; 1 &#125;&#125;` decodes to `{{ 1 }}`, which Hono prints but the engines compiled as a tag: Blade printed `1`, and Twig, Jinja, MiniJinja, Pebble and Go `html/template` failed to render. Each `{` in static text or a literal attribute value that would open a tag on the engine (`{{`, `{%`, `{#`, Blade's `{!!`, or a `{` right before a dynamic expression) is now printed through an output tag for the brace itself. On Go, a literal attribute value holding such a brace is emitted whole through `bf_attr`, so html/template does not escape it by the attribute's context; a brace in a template-literal URL, handler or style attribute, or in `<style>` text, is still escaped by context (registered as the `brace-delimiter-in-contextual-escape` limitation). On Blade, a string literal is also spelled so that `{{`, `{!!`, `}}`, `!!}` or a directive-shaped `@` inside it is not compiled (`{a + '{{ 1 }}'}` printed `<?php echo e(1); ?>`). On Mojolicious and Xslate, a literal attribute value that spans lines no longer puts a line-statement sigil (`%`, `:`) at the start of a template line. `escapeBraceDelimiters` is exported from `@barefootjs/jsx` for adapters.
- @barefootjs/shared@0.40.2

## 0.40.1

### Patch Changes

- 3657277: Arithmetic over a number prop declared both optional and nullable (`n?: number | null`, `n: number | null | undefined`) is now refused with BF101 on the template adapters. JS reads an omitted prop as `undefined` (`NaN` in arithmetic) and a `null` one as `0`, but a template engine holds both as the same nil, so the server render used to show `0` where Hono shows `NaN`. Declare the prop as only optional (`n?: number`) or only nullable (`n: number | null`), or give it a default. The refusal covers attributes, text, conditions, child props, loop bodies, `.filter()` predicates and memo bodies.
  
  A destructured prop typed as a nullable number union (`{ n }: { n: number | null }`, `{ n }: { n?: number | undefined }`) now gets the same arithmetic coercion as the `props.n` form: a `null` one reads as `0` and an omitted one as `NaN`. Before, Jinja, MiniJinja, ERB and Pebble failed the render on the nil operand, and the other adapters read an omitted one as `0`.
- 95e0d91: Test harness speedup: Programs built by `createAnchoredProgram` (used by the conformance and docs-example harnesses) now share parsed SourceFiles through an internal cache, so a Program per harness compile no longer re-parses `lib.*.d.ts` and `@barefootjs/client`'s declarations (#3666). Each distinct file text is parsed once, so a changed file is parsed again and never served stale, and every compile still gets its own Program and checker. The public `createProgramForFile` signature is unchanged. `bf build`, `@barefootjs/vite` and `compileJSX`'s own per-file Program are unchanged, and compiled output is byte-identical for every fixture.
- cb129fe: A props destructure default that is computed but reads no earlier prop (`{ b = ['y', ''].filter((x) => x !== '') }`, `{ n = 'abc'.length }`, `{ s = 'x'.toUpperCase() }`, `{ m = Math.max(1, 2) }`, `` { t = `a-${1 + 1}` } ``, `{ m = DEFAULT }` with a module string const) is now applied when the prop is omitted. Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate used to render such a prop without its default (an empty value) whenever the compile-time SSR seed could not evaluate it; their templates now apply the default themselves (`b ?? <default>`), the way they already did for a default that reads an earlier prop. The seed plan decides this once for every backend (`hasComputedDefault`); literal data defaults (`'x'`, `-1`, `['a']`, `{ a: 1 }`) keep their static seed.
  
  Go applies such a default in `NewXxxProps` when the runtime evaluator can compute it (`'abc'.length`, `'x'.toUpperCase()`, `join`, `Math.max`, a template literal); an optional scalar prop with such a default now has `interface{}` `Input` / `Props` fields, as for a non-zero literal default, so an explicit `0` / `''` stays the caller's value. A default the evaluator can't compute (a callback such as `.filter((x) => …)`, a module const read) is still not applied on Go.
  
  Twig: a template literal used as an operand (`` t ?? `a-${x}` ``) is now parenthesised, so `??` no longer splits the concatenation (it rendered `a-22` for `` t ?? `a-${1 + 1}` ``).
- 5efe249: A `{...props}` spread onto a child component now merges with the call's explicit props in source order in the client JS, as it does in JS and on the server (#3688). The registration template used to drop the spread from the child's `renderChild(...)` props, so a client-side mount lost every spread key, and `initChild` let every explicit prop win, so `<Tag tone="first" {...props} />` overwrote the caller's `tone` once the child's effects ran. The template now keeps the spread at its source position, and an explicit prop written before the spread reads the caller's value first. Phase 1 marks such a spread (`SpreadAttr.propsObject`, the component's own props object through any alias hop); a `{...rest}` bag is not marked and is unchanged.
- 85a9fcb: The client template no longer drops a child component prop written as the literal `undefined`. `<Tag {...props} label={undefined} />` and `<Mid label={undefined} />` (where `Mid` spreads its props over an earlier `label`) now pass `label: undefined` to `renderChild(...)`, so the later `undefined` overrides the spread value and the child takes its own fallback, as in the server render. Before, the key was left out and the client render showed the spread's value.
- eebbf45: A string-literal ternary branch with an escape sequence in an attribute (`data-a={on ? 'a\nb' : 'c'}`, `` class={`k ${on ? "it's" : 'x'}`} ``) is now re-emitted as a valid string literal. The compiler printed the branch's decoded value between bare single quotes, so a `\n` became a raw newline (an unterminated string in the Hono TSX and the client JS) and a `'` or `\\` broke or changed the literal. Mojolicious and Xslate had the same unescaped spelling, and Go Template wrote the branch into the attribute without HTML escaping, so a `"` ended the attribute. Branches without such characters print as before.
- 770d535: A named JSX prop read inside a loop row (`{props.footer}`, a destructured or renamed `{footer}`, or a const alias of either) no longer renders `[object Object]` in the client. On hydration the row kept the server-rendered element and wrote `[object Object]` in front of it; a client-rendered row showed only `[object Object]`. Phase 1 now marks a row's read of the component's own prop (`IRExpression.loopRowPropRead`), and the client claims that row slot as markup, writes it through `escapeTextOrNode` and splices it in the template with `escapeTextOrMarkup`, as it already does for the same read outside a loop. Other row text, including the row item and a row param that shadows a prop name, stays escaped text (#3746).
- 68efc3a: A server-rendered loop row whose binding is named `props` now reads its own members. In `rows.map((props) => <li>{props.label}</li>)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate templates read `props.label` as the component's prop `label`, which is empty when the component has no such prop. The same happened for a destructured `({ props }) => …` field and a row-local `const props`, and, on erb, Mojolicious and Xslate, for a `.filter((props) => …)` predicate. On a component that takes its props as one object named `props`, the Go template did the same. On every one of these adapters, a row's optional member read as an attribute (`data-tone={props.tone}`) on such a component was also dropped whenever the component's own prop of that name was absent. A `props.<name>` read under such a binding also no longer takes the string typing of the component prop of that name, so `props.n + 1` adds a row's number where it used to concatenate it as a string (Go and the template adapters above). A `props` that no binding shadows still reads the component's props. Every fixture whose source has no such binding renders as before.
- 6362c2b: Wire an event handler inside an inner loop of a loop-row child component's forwarded `children` (`rows().map(o => <Chip key={o.id}><ul>{o.tags.map(tag => <li key={tag}><button onClick={() => pick(o.id, tag)} /></li>)}</ul></Chip>)`). The handler was dropped, so the click did nothing. Each hydrated and client-built row of a signal-array loop, and each hydrated row of a static-array loop, now runs the same inner-loop setup as an element row, which claims the rendered inner rows and attaches the handler, including one inside a conditional of the inner row. That shared inner-loop setup also now reads the outermost row's item in a handler two loops down (it read the item accessor itself, so `o.id` was `undefined`), and keeps an inner `.filter()` / `.toSorted()` chain (it reconciled the unfiltered array and re-added the filtered-out rows after hydration). Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the updated fixture.
- 8fe8cde: Wire an event handler on an element forwarded through a child component nested below a `.map()` row element (#3695), such as `<Chip key={o.id}><Chip><button onClick={…}/></Chip></Chip>` or `<div key={o.id}><Chip><button onClick={…}/></Chip></div>`. The row's listener lookup used to stop at the nested component's scope, so the click did nothing. The row's listener now names the nested receivers and the component that authored them, and `qsa` accepts an optional host scope id so it checks those receivers against that component rather than against the row root. A component created inside a forwarded `children` getter on the client (`createComponent` in a client-built row) now gets the same slot identity (`bf-h` / `bf-m` and the derived `bf-s`) that SSR gives it, so a client-built row resolves the handler the same way a hydrated row does.
- 4395cf4: A component-scope const read inside a loop row or callback that binds a name the const resolves through now renders the value it holds on the server. In `const a = children; const b = a` read as `{b}` in `rows.map(a => …)`, or `const c = label` read in `rows.map(label => …)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig, Xslate and Go templates rendered nothing (or failed to render on Go), because they read the const as a template variable that is never set. The const's initializer now resolves in the component scope: an intermediate const is replaced by its own initializer, and a destructured prop the row shadows is read through the component's props, with its destructure default. A const that reads a signal getter the row shadows (`const b = count()` read in `rows.map(count => …)`) still renders nothing and stays a tracked limitation.
- 20011d2: A `(props)`-arg component's body destructure binding whose default passes a callback (`const { b: local = ['y', ''].filter((x) => x !== '') } = props`), read through a memo or a signal seed, now takes its default when the prop is omitted (#3690). The client `template:` reads the memo body and signal seed with the same live prop read markup uses (`_p.b ?? (<default>)`), where it used to render empty. go-template applies the default to a memo it computes with the runtime evaluator (`createMemo(() => local.length)`), where it used to compute over the omitted prop.
- 3faa7f0: A boolean that reaches an output through `??`, `||`, `&&`, a ternary branch or a `boolean | string` prop now prints `true` / `false` as JS does. Mojolicious and Xslate printed a `false` prop or signal as `0` and `true` as `1` (`data-v={value ?? 'none'}` rendered `data-v="0"`); the fix covers attributes, text, string concatenation, loop rows and a child that prints the forwarded value. Go templates printed the fallback for `flag() ?? 'none'` when a `boolean | undefined` signal held `false`; it now tests the signal for nil only, as it already did for an optional prop.
- dd8c783: Mojolicious and Xslate now print a number-valued memo, signal or prop the way JS stringifies it. A memo dividing by zero rendered Perl's `Inf` / `-Inf` instead of `Infinity` / `-Infinity`, and a fraction past 15 significant digits (`2 / 3`) rendered Perl's `0.666666666666667` instead of `0.6666666666666666`. The fix covers attributes, text, ternary branches, `&&`, template literals, string concatenation, loop rows, and a `number` prop that a child prints.
- 837fd72: A `{...props}` spread onto a child component now carries a key its caller passed as `null` or `undefined` on the template adapters, as it does in JS (#3701). `<Tag label="first" {...props} />` called with `{ label: null }` used to keep `"first"` on every template adapter except Hono, because a template reads an omitted prop and a `null` one as the same nil. Each runtime now records the keys the caller passed (`render_child` for a child, `_props` for the root) and answers `bf.passed(name, fallback)` from them; the spread carries a param only when it was passed, so an omitted one still keeps the earlier prop, and a spread that forwards the props object to a child no longer hands it keys the caller left out. With no record (a root rendered without `_props`), the old "not nil" test decides. Templates compiled by this version call `bf.passed`, so they need the runtime of the same version. The Go template adapter still keeps the earlier prop (its Input struct has no record of the passed keys).
- 4b89e52: A no-substitution template-literal key on the props object (``props[`title`]``) now reads the prop on every template adapter, the same as `props['title']`. It previously rendered empty on Blade, ERB, Jinja, MiniJinja, Pebble, Twig and Xslate, and failed to render on Mojolicious and Go `html/template`.
- fd3a215: A raw `props.label` read beside a signal or memo derived from that same prop (`const [label] = createSignal(props.label ?? 'D')`) now renders the caller's value on the template adapters, empty when the caller omits it. They used to render the signal's value there (`D`). When the component reads the raw prop anywhere outside the binding's own initializer, including through a component-scope const or a literal element access (`props['label']`, `props?.['label']`; a computed key such as `props[k]` counts as reading every prop), the compiler now separates the binding from the prop before building IR, as it already did for a binding seeded from another prop. An untyped `props` parameter takes the same rule, with its `props.<name>` reads naming its props. A self-derived binding whose prop is read nowhere else keeps its name.
  
  Go: a number signal seeded through a component-scope const of an optional prop (`const mid = props.b; createSignal((mid ?? 1) * 2)`) now takes the `??` fallback when the caller omits the prop, instead of reading it as `0`.
- 933e436: The template adapters now leave out an attribute whose value is a method call that returns `undefined`, as Hono does (#3707). These calls are `.at(i)` with `i` out of range (`data-last={word.at(-1)}` with `word: ''`) and `.find()` / `.findLast()` with no match. They used to render `data-last=""`. `attrValueMayBeNullish` now counts these calls, so each adapter's existing nil guard covers them. A present value still renders, including `0` and `''`. On go-template, a memo over `.at(i)` (`createMemo(() => w().at(-1))`) was seeded `nil`, so an attribute bound to it was left out even when the value was present. The seed now calls the runtime's `bf.At`. The `undefined-method-result-attr` limitation and its `dataPointDivergences` pins are removed.
- @barefootjs/shared@0.40.1

## 0.40.0

### Minor Changes

- 03c85ea: Use the existing parsed-expression support gate for DSL attribute and spread refusals, removing the redundant regex precheck and its unsupportedAttrExpression / unsupportedAttrExpressionError adapter-helper exports.
- dc65a91: Keep literal template text separate from interpolation expressions in compiler IR, preserving escaped delimiters and lowering expressions without reparsing string placeholders.
  
  IR consumers must handle the new `expression` template-part variant (`expr`, optional `templateExpr`, and `parsed`). The `string` variant now contains only literal text and no longer has `templateValue`.

### Patch Changes

- 3e220cf: Preserve backticks, backslashes and interpolation openers in static client-template text and attributes, including component prop getters and loop templates.
- bcc56e2: Preserve literal component keys inside JSX-valued props when emitting initialization code, using the same key conversion as CSR templates.
- 446b1ba: Scan generated conditional-branch HTML without backtracking when deciding between a root attribute and fragment markers.
- 69187e9: Avoid quadratic backtracking when trimming line-ending spaces in JSX text while preserving authored interior whitespace.
- 9cb7c89: Record a loop plan's refusals in one place across the eight DSL adapters (#3473). `DslTemplateAdapter.recordLoopPlanRefusals` reports BF104 for a destructure pattern no template binds and BF101 for a loop source that names an unresolvable computed const. Each adapter now supplies only the wording, as a `LoopRefusalSpelling`. ERB, Xslate and Mojolicious also move their loop headers into small private methods, which brings every DSL adapter's `renderLoop` to cognitive complexity 25 or below. The generated templates and diagnostics do not change.
- 5567172: The row bindings that Pebble, Twig and Blade save before a loop and restore after it are now chosen in one place. These backends' `set` is not loop-scoped (#3386, #3391). The new `savedLoopBindings` in `loop-plan.ts` picks each name the row binds that an enclosing row or a template-level name already uses, in the order the template binds them. It also names the temporary that holds the outer value. Each adapter passes only the names it restores itself: the for-header targets from the new `loopHeaderTargets` for Twig and Pebble, and the aliased root props for Blade. It still spells the save and restore lines. Templates and diagnostics are unchanged for every fixture and component source.
- 807cd26: Share a loop row's window across the eight DSL adapters (#3473). `DslTemplateAdapter.renderLoopRow` now enters the row's scope around the preamble locals, the children and the whole-item-conditional key anchor, sets and restores `inLoop` around the children, and computes the row's root-prop aliases. `DslTemplateAdapter.loopPlanFor` calls `planLoop` against the current scope. Each adapter's `renderLoop` passes only its spelling. The generated templates do not change.
- 38e7bc7: Parse function parameters structurally so nested types, default expressions, and binding patterns are not split as plain text.
- @barefootjs/shared@0.40.0

## 0.39.9

### Patch Changes

- de32a2d: `/` renders JS's division on every DSL template adapter. `arithmeticHelper` in `@barefootjs/jsx` now routes `/` to the runtime's `div` helper, next to `%` and `mod`, and each adapter only spells the call (`bf.div`, `$bf->div`, and `divide` on the Perl runtime). Before, ERB, Go, Mojolicious and Xslate each routed `/` to their runtime on their own, and Blade, Twig and Jinja used the engine's `/`, which raises on a zero divisor in PHP and Python. Now `1 / 0` is `Infinity`, `-1 / 0` is `-Infinity` and `0 / 0` is `NaN` there too. The PHP runtime gains `div`, which reads a nil operand as `0` like PHP's `/` and keeps PHP's own quotient for two int operands and a non-zero divisor. The PHP runtime's `mod` now reads a nil operand as `0` too, so `null % 2` renders `0` on Blade and Twig instead of `NaN`. The Python runtime gains `div`, and the MiniJinja runtime `div` (`num::js_div`). ERB, Go, Mojolicious and Xslate emit the same templates as before.
- 9d81367: On Go templates, a TS `number` is now a `float64` everywhere: props, signals, memos, context values, and the fields of named and synthesized structs (loop rows included). It used to be an `int` unless a fractional literal, `.toFixed()` or a fractional caller said otherwise, so an integer literal decided the type: `createSignal(props.b ?? 2)` with `b: 1.5` rendered `1` and a memo `v() * 3` rendered `3` instead of `1.5` and `4.5`; a `{ n = 2 }` default or a prop used only under `%` could not take `7.5` at all (the Go caller did not compile). A `number` read in text or an attribute now prints through `bf_string`, so an integral value prints as JS does (`3`, `1500000`, `1700000000000`), not as `3.0` or `1.5e+06`. A memo whose body is an integer whatever its inputs (`items().length`, `xs()?.length ?? 0`) keeps its `int` field. The runtime helpers that take a JS integer argument (`Slice`, `At`, `Repeat`, `PadStart`, `PadEnd`, `ToFixed`, `Split`'s limit, `StartsWith` / `EndsWith`'s position) now take `any` and read it as `ToIntegerOrInfinity`, so a `float64` field passes through a template call. Go code that builds an `…Input` from an `int` variable needs a `float64(…)` conversion; integer constants assign as before. In `@barefootjs/jsx`, a `BindingScope` row binding now carries its row's type and accessor path (`ScopeBinding.row`), which a backend can give a richer type through `LoopBindingSource.rowType`.
- 5116086: `planLoop` in `@barefootjs/jsx` now plans a `.filter().map()` loop's filter. It renames the predicate's shadowed captures to their aliases, and its param to the loop param. It refuses a filter whose predicate never reached the IR. The new `spellFilteredRow` puts a loop row inside the filter's guard. The eight DSL template adapters now render the filter through these two functions instead of each keeping its own copy. They emit the same templates and diagnostics as before.
- f3042a5: The DSL adapters take a loop row's item variable, index local and destructure locals from the shared loop plan (`planLoop`'s `itemVar`, `indexLocal` and `destructureLocals`, spelled with `spellDestructureLocals`). The compiled templates are unchanged.
- 72195eb: The loop source's sort is now planned and spelled in one place. `planLoop` lowers a `.map()` loop's comparator with the new `lowerSortComparator`, which also handles `.sort(cmp)` at an expression position. It types the result as `SortPlan`: the evaluator call, the structured `{keys: …}` descriptor, or BF101. The new `spellSortedSource` dispatches over that plan. Each DSL adapter's `renderLoop` now only passes its spelling: the env emit, the evaluator call, the `bf.sort` call and the BF101 record. ERB and Mojolicious spell their hoisted sort in the outer scope through `renderInScope`. Templates and diagnostics are unchanged.
- 3bdc578: Wire an event handler on an element forwarded as a loop-row child component's own `children` (`rows().map(o => <Chip key={o.id}><button onClick={() => pick(o.id)} /></Chip>)`). The handler was collected but never emitted, so the click was dropped. Each hydrated and client-built row of a signal-array loop now attaches it, reading the row item and index through their accessors, and each hydrated row of a static-array loop attaches it with the plain item and index. Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the new fixture.
- afccfff: Run a `ref` callback on an element forwarded as a loop-row child component's own `children` (`rows().map(o => <Chip key={o.id}><input ref={el => register(o.id, el)} /></Chip>)`). The callback was resolved into the loop plan but never emitted, so it never ran. Each hydrated and client-built row of a signal-array loop now invokes it against its own element, reading the row item and index through their accessors. A static-array loop already invoked it. Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the new fixture.
- 82aefb3: Leave a name an inner binding rebinds alone when the client JS rewrites a loop row's item, index or destructured bindings as accessors. An inner `.map((tag, i) => …)` inside a loop-row child component's forwarded children no longer turns into `(tag, i()) =>` (a SyntaxError), and reads of `i` inside it refer to the inner index. The same holds for a nested `const`, function declaration or class expression of the same name.
- a4f474c: A callback parameter or local named like the component's props object (`props`) now keeps its own binding in the client JS. The client JS reads the component's props through `_p`, and the rename of `props` to `_p` used to also rename every inner binding spelled `props`. That covered a `.map((props) => …)` row, a handler's `(props) => …` arrow, a `.filter((props) => …)` callback, and a nested `function f(props)`. The renamed parameter then captured the outer prop reads inside it. In a component with destructured props, a row created on the client rendered `undefined` for an outer prop (`{suffix}`), and a child prop forwarded from the row lost its value. A handler such as `(props) => setN(n() + props.by * step)` produced `NaN`. Only references that resolve to the component's props are renamed now. A `var` declared in a nested block or a `for (var …)` head binds in its whole function, as in JS: a read after the block is that local, both for a `var props` and for a `var` named like a destructured prop, which the client JS used to rewrite to the prop (`if (c) { var step = 5 } setN(step)` read `_p.step`). One gap remains and is recorded as a limitation: on the template adapters other than Hono and Go (Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate), a server-rendered row whose parameter is named `props` renders `props.label` as the component prop `label` (`loop-param-named-props-member`).
- dc96e3d: A renamed body destructure binding whose default passes a callback to a call (`const { b: local = ['y', ''].filter((x) => x !== '') } = props`) now renders its value in the client template. The template reads it as the prop with its default (`_p.b ?? (…)`), the same read the parameter form `function C({ b: local = … })` gets, in text, attributes, conditions, loop sources and child props. Before, a pure client-side mount rendered an empty value, a missing attribute, the wrong branch or no loop rows. A child component whose prop is such a read (renamed or not) now renders in the client template instead of being deferred to init. A body destructure binding that is reassigned or mutated after its declaration (`let { b: local = null } = props; local = ['changed']`), renamed or not, is no longer read as the prop: the client template leaves its read empty and defers a child that receives it to init, instead of rendering the child with the prop's value. Two gaps remain and are recorded as limitations: a read only through a memo (`destructure-default-callback-memo-read`), and, on every template adapter but the Hono reference (Blade, erb, Go, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate), a callback default that reads no earlier prop, which they render without its default (`destructure-default-callback-unseeded`).
- bcc6454: Lower a zero-arg `x.toString()` call in a template expression the same as `String(x)` on every template adapter. Before, the call fell to the getter fallback and rendered as a read of an `x.toString` property, so a loop row keyed by `x.toString()` rendered an empty `data-key` on element rows and none on component rows (Hono renders the stringified value). The same call in any other template expression went through the same property read. `n.toString(16)` and `x?.toString()` are unchanged.
- 8aee755: The client JS no longer substitutes a value into a position that writes a binding. A destructured prop the component writes (`function C({ start = 0 }) { const add = () => setItems([...items(), ++start]) }`, or `start += 1`, `start = clamp(start)`, `[a, b] = [b, a]`, `for (k in o)`) used to have every reference rewritten into the live prop read, so the write became `++(_p.start ?? 0)`, a SyntaxError that broke the whole client module; a prop without a default wrote into the props object instead (`++_p.start`). Such a prop is now a local, as in JS: the init body declares it once (`let start = _p.start ?? 0`) and reads and writes that local, like the body form `let { start = 0 } = props`. A `'use client'` component whose markup writes a component binding while it renders (`{++nextId}`, a counter a `.map()` row increments, a callback a call there may run in place such as `Array.from(xs, () => ++nextId)`) is now refused with BF065, where it used to inline the declared value into the client template (`++(0)`): no client path can keep the written value. A write in a function the markup hands on — an attribute's or child prop's value (an event handler, `get={() => ++nextId}`, a context value's setter) or a callback of a wrapped event handler (`onClick={wrap(() => nextId++)}`) — or in a statement before the `return` is unaffected; a child whose prop writes a binding renders in init instead of the client template. A memo body, or a const whose initializer writes a binding (`const label = ++start`), is no longer inlined into the client template either; init runs it once and fills the slot. A `let` written only by event handlers still renders its declared value in the client template. A `for (let i …)` head inside a handler now shadows a prop of the same name, where its `i++` used to become `(_p.i ?? 5)++`.
- @barefootjs/shared@0.39.9

## 0.39.8

### Patch Changes

- 8dfb24d: Only a read of the component's own `children` prop is spliced as raw markup. A local `const children`, a loop row named `children`, or another object's `.children` is now escaped text in the client template and in ERB, where it used to be inserted as HTML. A `children ?? '<fallback>'` read escapes the fallback. On Twig, a chained `??` (`(a ?? b) ?? c`) now renders instead of failing template compilation: Twig's native `??` only accepts a variable on its left, so a nested logical is tested with `is null`.
- 096715d: A read of the component's own `children` prop through another binding is now treated as the children prop, the same as `{children}`. This covers a binding renamed in the parameter destructure (`function Box({ children: kids })`), a const alias of it (`const c = children`, `const d = c`), and a `.children` read through a const alias of the props object (`const p = props; p.children`). In the client template these reads used to escape present children into visible `&lt;span&gt;` text, either through a reactive text slot (the renamed binding and the props-object alias) or through the escaped-text path (the const alias of the children prop); they are now spliced as markup, and only a `??` / `||` fallback is escaped. A fragment root that only passes such a read through (`<>{kids}</>`) is transparent like `<>{children}</>`. On Go templates, the renamed binding reads the `Children` field that the parent's children fill, where it used to read a separate `Kids` field that was never set, so present children were dropped. The SSR output of a renamed children read no longer carries text-slot markers. A local named `children` that binds another prop (`{ label: children }`) is now read as that prop. An alias resolves where it was declared, so a loop row that shadows a name its initializer reads (`rows.map(props => …{c}…)` for `const { children: c } = props`) no longer turns the children into escaped text. On Go templates, a local named `children` that binds another prop is held in that prop's own field (`Label` for `{ label: children }`), so it no longer shares the `Children` field with the children prop; a `props.<key>` read takes the field of the prop with that key, not of a body local named like the key; and a `key` (or other attribute) that reads a loop row named like a nillable prop no longer tests the prop's field inside the row. An optional attribute's omission guard now tests the same field the attribute's value reads, so `title={children}` for `{ label: children }` is gated on `Label`, not on the children payload.
- d7307ef: A read of the component's own `children` prop with a text fallback keeps present children as markup. In the client template, `{children ?? 'fallback'}` and `{(children ?? '<b>x</b>') ?? ''}` used to escape the whole read, so passed children rendered as visible `&lt;span&gt;` text; now the children are spliced as markup and only the fallback is escaped. `{children || 'fallback'}` gets the same treatment in the client template and in ERB, which escaped present children the same way. On Go templates, a fixture for a children prop renamed in the parameter destructure (`{ children: kids }`) is pinned as a known divergence: present children are dropped there.
- 9307206: A `{...props}` spread onto a child component now merges like a JS object spread on every template adapter. A param the caller omits no longer erases an earlier explicit prop of the same key (`<Tag size="s" {...props} />` keeps `size="s"`), and the Go template adapter passes the spread to the child instead of dropping it, including a closed `{...rest}` spread. The shared plan (`planComponentProps`) decides which keys the spread carries (`propsSpreadParam`). A key the child neither declares nor collects in a rest bag is left off the Go child's Input. A backend reads an explicit `undefined`/`null` prop the same as an omitted one, so that prop keeps the earlier value; this is tracked as the `props-spread-explicit-null-override` limitation. When the Go constructor can't merge a call soundly, for example because the call also spreads an object whose keys are only known at render time, the build fails with BF101.
- 2c5cd15: The client template inlines a component constant on the expression tree. A constant's name in a template literal's static text (`` `btn size-${size}` ``), a member name, or a string is no longer replaced, and an object-literal shorthand (`{ size }`) expands to `size: (value)` instead of producing invalid JavaScript.
- 7d6b164: A props destructure default that reads an earlier binding of the same pattern (`{ off = false, on = off }`, `{ a = 'x', b = a, c = b }`, `{ off = false, on = !off }`, or the body form `const { off = false, on = off } = props`) now gives an omitted prop the value it has in JS. The client JS reads the earlier prop live (`_p.on ?? (_p.off ?? false)`) instead of naming an undeclared `off`, the template adapters re-bind the prop in-template from the earlier prop's variable through a new `origin: 'prop'` step of the SSR seed plan, and Go applies such a default to the props constructor's input before anything reads it (a renamed body binding that shares its prop with a raw `props.b` read computes it on its own instead, leaving the raw read and hydration with the caller's value) (a scalar prop's field becomes nillable for it, a slice already is), so a signal seed, a memo, a child prop or the props field reads the resolved value, a scalar one converted to its destination's type, and a passed value, an array included, is kept as passed; a default Go can't apply there is refused with BF101. The in-template re-binds follow the defaults' reads, not the props type's member order. The client-JS `template:` lambda now applies a destructure default where a signal seed or memo body reads the prop (`createSignal(tag)` with `{ tag = 'z' }` reads `_p.tag ?? 'z'`), as every other live read already did. Before, the server rendered the omitted prop empty (or its zero value) and the client JS threw a `ReferenceError` when it read the omitted prop.
- 38a3e83: The `generate()` the eight DSL template adapters copied, and the per-compile state it sets up, live once in `@barefootjs/jsx` as `DslTemplateAdapter`. Each adapter supplies only its diagnostic name, its reserved-name spelling, its own extra state, its script registrations and its two seeds. The compiled templates are unchanged.
- 6c350c9: The IR's JS source-text fields (`IRExpression.expr`, `MemoInfo.computation`, `SignalInfo.initialValue`, `IREvent.handler`, a loop's `array` and `key`, …) are typed `JsSourceText`, a flavor of `string` exported from `@barefootjs/jsx`. A plain string is still assignable, so no caller changes. Types only; no output changes.
- d3db34c: A `.filter(pred).map(…)` loop whose predicate has no template form (a conditional, a template literal, an object literal, a standalone arrow or regex) now fails with BF101 on every template adapter. Before, the loop filter stood a truthy constant in for the predicate and rendered every row. Add `/* @client */` to evaluate such a filter in the browser.
- c86bfca: Arithmetic over an omitted optional number prop (`props.n * 2`, `n + 1`, `-n` with `n?: number`) now renders `NaN` on the template adapters, as Hono does, instead of reading the omitted prop as `0`. The shared arithmetic lowering reads the prop's nil from its declared type: a prop that can only be absent reads it as `undefined` (`NaN`), a `number | null` prop keeps reading it as `null` (`0`), and a present value, `0` included, is unchanged. Unary minus now goes through the same coercion as binary `-`, so `-n` gives `NaN` for an omitted prop and `0` for a `null` one. On Go such a prop takes a nillable `interface{}` field so the absence reaches the template.
- 94739cb: The client JS keeps a `$`-named local (`step$`, `$`) that a handler reaches only through a helper. The reference graph found identifiers with a regex that ignored `$`, so the local was dropped and the handler threw `ReferenceError`.
- 173a327: `%` renders JS's remainder on every template adapter. The result takes the sign of the dividend (`-7 % 2` is `-1`, `7 % -2` is `1`), keeps a fraction (`7.5 % 2` is `1.5`), and is `NaN` for a zero divisor or a `NaN` dividend. Before, ERB, Jinja, Mojolicious, Xslate and MiniJinja took the divisor's sign, Blade, Twig, Xslate and Go truncated the operands to integers, and an integer zero divisor raised on Pebble and MiniJinja and gave `0` on Go. `@barefootjs/jsx` exports `arithmeticHelper`, which routes `%` to the runtime's `mod` helper; each adapter only spells the call. The Ruby runtime gains `bf.mod` and the Perl runtime `mod`, both shared with their evaluator's `%`. Go's `bf_mod` computes the JS remainder and keeps an `int` result for two `int` operands, and the Python runtime's `mod` keeps an `int` result for two `int` operands. A zero remainder of a negative dividend is JS's `-0`, so `1 / (-4 % 2)` is `-Infinity`: Ruby and Go give the float `-0.0` there, which still indexes a list as `0` and prints `0`, and the Python runtime an `int` `0` that converts to `-0.0`. The PHP runtime's `mod` gives the `int` `0` for a zero remainder of two `int` operands, since Blade's `data_get` reads the float `-0.0` as the key `"-0"`; that keeps the index and drops the sign. The Python and PHP evaluators sign an infinity by a negative-zero divisor (`1 / -0` is `-Infinity`).
- 566272e: The client JS imports a runtime helper only when the emitted code references it unbound. A string, a property name, or a local of the same name no longer pulls in an import, and a component that declares and calls a function named like a runtime helper (`formatDate`, say) now gets error BF057 instead of a duplicate-declaration SyntaxError.
- fdff76e: A `derived` SSR seed-plan step now carries `constant` (it reads only inlined module consts, or nothing), and the template adapters read it to keep the static ssr-defaults seed for a constant signal or memo instead of scanning the rendered template text for a variable. On Xslate a constant seed lowered through a `$bf.` helper (`[{ a: 'p' }].map(t => t.a).join(',')`) is no longer recomputed in-template; the rendered value is unchanged.
- 064daff: A signal or memo named like another prop of a bare-props component (`const [label] = createSignal(props.b ?? 'y')` beside `props.label`) no longer shares the prop's template variable on the template adapters. The compiler renames such a binding before building IR, as it already did for a signal seeded from a literal, so the template renders the signal where it reads `label()` and the caller's prop where it reads `props.label`. This also covers names that differ only by case (`Label` and `label`), which Go maps to the same struct field. A signal or memo derived from its own same-named prop keeps its name.
- 76ece88: An attribute bound to a signal seeded from an absent optional prop (`createSignal(props.label)`, `createSignal(wide ? props.label : 'narrow')`) is now omitted on the template adapters, as Hono omits it, instead of rendering `name=""`. On Go the prop the seed reads takes a nillable `interface{}` field, so the absence reaches the signal; an explicit `''` still renders `name=""`.
- 701978e: `TypeDefinition.stringLiteralUnion` records the members of a string-literal union alias. The Go adapter reads it instead of matching the definition text, so an exported alias, a multi-line union with a leading `|`, and a double-quoted union now become a Go `string` alias instead of `interface{}`, and a union mixing in a non-string member (`'auto' | number`) is no longer typed `string`.
- 411d137: A `style={{ … }}` object is lowered once from the IR's parsed object literal (`planStyleObject` in `@barefootjs/jsx/adapters`) instead of each template adapter re-parsing the attribute text. A shorthand property (`style={{ color, padding }}`) now renders as a CSS string on every adapter instead of failing with BF101. `parseStyleObjectEntries` is removed from `@barefootjs/jsx`.
- a376a2e: A type assertion in a JSX attribute value now reaches the Hono template. This covers a `<Ctx.Provider value={store as never}>`, a component prop `text={raw as string}`, an element attribute, and a `|| undefined` presence attribute. Before, the attribute text was type-stripped for the client JS, and the same text went into the `.tsx` template, so a template whose source needed the cast failed to type-check. The IR's `ExpressionAttr` carries the author's text as `typed`, and adapters with `preserveTypes` emit it while `expr` is unchanged. The client JS and the other adapters' output do not change.
- a5c518b: Unary minus over a compound operand keeps its grouping on every template adapter. `-(n + 1)` rendered `-n + 1` on Blade, Twig, Jinja, MiniJinja and Pebble, and Go emitted `bf_neg bf_add .N 1`, which fails to parse; a negated negation `-(-n)` became `--n`, a decrement in PHP and Perl. `@barefootjs/jsx` exports `groupUnaryOperand`, which every adapter now applies to the operand of unary minus.
- e2b7128: The client JS passes an event handler to `addEventListener` as written. It used to rewrite an arrow handler into block form by splitting its text at the first `=>`, which broke a handler whose first `=>` is not the outer arrow's: a conditional choosing between arrows, or a default parameter holding an arrow.
- c1e6c55: A signal seeded through a zero-param local helper call (`const isWide = () => props.mode === 'wide'; createSignal(isWide() ? props.label : 'narrow')`) now starts at its value on every adapter and in the CSR template. Before, the template adapters and CSR rendered it empty. Only a synchronous helper whose body is a pure value expression is read through; an async or generator helper, or one whose body mutates state, keeps its call.
- @barefootjs/shared@0.39.8

## 0.39.7

### Patch Changes

- 57f2337: A component-scope const computed from props or signals (`const cls = 'btn ' + props.variant`, `const label = props.label ?? 'Default'`) now reads as its initializer wherever a template uses it: text, attributes, conditions, loop rows and memo bodies (Go). Every template adapter used to read it as a template variable nothing defines, so it rendered empty, rendered a same-named prop without the const's default, or failed the Go render. A const whose initializer has no template lowering (`Object.keys(labels)`) now refuses with BF101 instead of rendering an empty value. `ui/xyflow`'s `Flow` reads such a const (`createFlowStore(props)`) as its Provider value and now refuses on the template adapters (see #3502, #3503).
- 209922b: A component-scope const that shadows a prop of the same name with a default (`const label = props.label ?? 'Default'`) now renders its default on a client-side (CSR) mount. The CSR template read the name as the prop (`_p.label`), so the default never applied there while SSR rendered it. A body destructure with a default (`const { label = 'Default' } = props`) still reads the prop, which carries that default. `ui/toast`'s `variant` (`props.variant ?? 'default'`) is one such const.
  
  Such a const is now an ordinary component-scope local in the CSR template, exactly like the same const under a different name (`const text = props.label ?? 'Default'`). So the limits that already applied to that form now apply to it too: a const built from it with a method call (`const upper = label.toUpperCase()`) and read in the template reports BF061 (#3513). Before, it read `_p.label` without the default and without a diagnostic.
  
  A `let` reassigned right after its declaration (`let label = props.label ?? 'Default'; if (!label) label = 'Fallback'`) now renders its render-time value on every template adapter and on CSR. Its side-effect-free reassignments (`x = e`, compound assignments, `if`/`else` and blocks of them) are folded into the initializer before analysis, so every stage reads one value. Before, the template adapters read the bare prop and rendered empty text when it was omitted. A reassignment that cannot be folded (in a loop, after a call, or with a side effect) keeps reading the prop.
- 2ebd9cf: The element markup every template adapter writes the same way (`renderElementShell`, `renderElementAttributes`), the fragment scope wrap (`renderFragmentScope`), the `dangerouslySetInnerHTML` children (`renderDangerousInnerHtml`), the unsupported-attribute BF101 (`unsupportedAttrExpressionError`) and the context-consumer seed (`contextConsumerSeed`) live once in `@barefootjs/jsx`; each adapter supplies only its template spelling. The compiled templates are unchanged.
- 785a604: A numeric index on an array (`pair[1]`, `groups[0][1]`, or a loop row typed as an array, `entries[0]`) now reads the element through `bf_get` on Go instead of a `.Field0` struct field, which html/template failed to render; a condition such as `entries[1] === 'b'` no longer emits the unparsable `.1`. On every template adapter, an attribute filled by an index or computed-key read is omitted when the read is out of range or absent, as Hono omits an `undefined` attribute.
- 0721cd0: A const read through a method call on another inlinable const (`const text = props.label ?? 'd'; const upper = text.toUpperCase()`) now inlines into the CSR template as `(_p.label ?? 'd').toUpperCase()` on an adapter that accepts template calls (Hono). It no longer reports BF061 or falls back to `undefined`.
- 749eac8: A memo whose callback is a `function` expression or a parenthesized arrow (`createMemo(function () { return count() * 10 })`) now renders its value in the CSR template and in Go SSR. The analyzer records the memo's value expression from the callback node (`MemoInfo.bodyExpr`), and consumers no longer match `() =>` in the callback text.
- 46f7326: A memo whose body is more than one statement (`() => { const k = count(); return k * 3 }`) is now seeded by the template adapters that seed memos in-template (Jinja, ERB, Mojolicious, Pebble, MiniJinja, Xslate). It seeds from the analyzer's fold of its statements into one expression instead of rendering empty. Without a type argument, such a memo is also typed from that fold rather than from the block's text, where `{` read as an object, so Go Template no longer declares it `map[string]interface{}` and renders `map[]`.
- a7a58a5: A signal seeded from a prop with a logical fallback (`createSignal(props.a || 'x')`, `props.a && 'x'`) no longer emits `_p.a || 'x' ?? undefined`, which failed to parse. The CSR init body and the controlled-prop sync effect now read one structured fact the analyzer records (`SignalInfo.propSeed`) instead of matching the initializer text, and a `||` fallback is applied when the sync effect writes the prop.
- 05ce085: A component's CSR `template:` lambda no longer emits a bare signal or memo read when the expression starts with a prop (`{label + count()}`). Whether the lambda can be built from the expressions as written is now decided from the IR's free identifiers instead of the expression text.
- 48ea4c0: A method call with arguments that no template lowers, outside a higher-order callback (`s().localeCompare('m')`), now refuses with BF101 (`/* @client */` or a precomputed prop) on every template adapter. It used to render a read of the method name, dropping the call and its arguments; on Go it emitted a method call on a plain field.
- e51420d: A zero-argument call on a JavaScript global in a template position (`Date.now()`, `Math.random()`, `performance.now()`), directly or through a component-scope const the template reads, now refuses with BF101 on every template adapter. The adapters used to read it as a member value (`Date['now']`, `.Date.Now`) and render empty with no diagnostic. A zero-argument getter read (`props.value()`, a context getter `ctx.open()`) still renders as before. Wrap the position in `/* @client */` to evaluate it in the browser, or pass the value as a prop. `ui/sidebar`'s `SidebarMenuSkeleton` now evaluates its random `max-width` with `/* @client */`, which also stops the server and the browser from picking different widths.
- @barefootjs/shared@0.39.7

## 0.39.6

### Patch Changes

- 4058a10: The DSL template adapters lower array and string methods (`join`, `slice`, `padStart`, …) through one shared catalogue, `ARRAY_METHOD_CATALOGUE` in `@barefootjs/jsx`, and only spell the runtime helper call. Compiled templates are unchanged.
- 7745080: The DSL adapters plan an intrinsic element's attribute through one shared decision in `@barefootjs/jsx` (`planAttrExpression`, `planSpreadAttr`). The compiled templates are unchanged.
- 722fb34: A template expression whose `.map` / `.filter` / `.reduce` (or other higher-order) callback reads its index or array parameter, such as `items.map((x, i) => i)`, now fails with BF101 on the DSL adapters. Before, the index was read from an unrelated template variable of the same name, or left undefined. Add `/* @client */` to evaluate it on the client. A `.map` / `.filter` nested inside another callback keeps its index where the runtime evaluator runs that callback (`rows.map(r => r.map((x, i) => i).join(','))`).
  
  The DSL adapters lower higher-order callbacks through one shared chain in `@barefootjs/jsx` (`lowerCallbackMethod`). Its BF101 messages now read the same on every adapter apart from the adapter's name. ERB and Mojolicious used different wording, and the Rust adapter called itself "Jinja".
- 7a2efb0: The ERB and Mojolicious adapters now forward `{...props}` onto a child component (`<Child {...props} tone="x" />`). Before, they dropped the spread, because their templates hold no `props` value. On every DSL adapter, a prop that both the spread and an explicit prop set is now passed once.
  
  The DSL adapters assemble a child component's props through one shared plan in `@barefootjs/jsx` (`planComponentProps`).
- 6b8c031: A delegated loop-row event now reaches its handler when the row item is falsy (`0`, `''`, `false`). The compiled lookup guarded the handler on the item's truthiness; it now tests for a missed lookup (`undefined`) only.
- 84fd851: `isBooleanTypedPropRef`, `parseUndefinedAlternateTernary`, the child-template naming (`childTemplateName`) and the unsupported-attribute gate (`unsupportedAttrExpression`) live once in `@barefootjs/jsx` instead of in each DSL adapter. The compiled templates are unchanged.
- 6a5cc5b: The DSL adapters decide a loop's destructure gate, static source, computed-const refusal, sort lowering and filter-capture aliases through one shared plan in `@barefootjs/jsx` (`planLoop`). The compiled templates are unchanged.
- fb45d18: A parenthesized computed-const loop source (`(entries).map(…)`) is refused with BF101 like the bare one. The computed-const gate now reads the loop source from its parsed tree, so the parentheses no longer hide the const, and Go Template and ERB stop compiling a loop over a variable the template never binds. The BF101 message names the const rather than the source text.
- 30e209f: Arithmetic over a `null` operand renders like JavaScript on every DSL adapter: `null + 1` is `1`. The Jinja, MiniJinja and ERB templates raised on a nil operand under `+`, and on any prop declared `number | null` or optional, instead of reading it as `0`. The DSL adapters now take that decision from one place in `@barefootjs/jsx` (`arithmeticOperandCoercion`).
- bce54f2: Only treat an optional `boolean` prop as always-boolean when its destructure default is itself proven boolean, so `{ on = undefined }` keeps rendering `undefined` (not `false`) on the Perl adapters when stringified.
- 4bb31ff: An optional-chained method call (`props.n?.toFixed(2)`, `props.s?.toUpperCase()`) on an absent value now renders empty on every adapter, alone and under a `??` fallback. A present `0` or `''` still calls the method, and `''` survives the `??`.
  
  - The parser lowers the call to a `recv === null || recv === undefined ? undefined : recv.m(...)` guard.
  - Mojolicious emits `x === null` / `x === undefined` as `!defined(x)`; the numeric `== undef` it emitted before also matched `0`.
  - Twig tests a conditional left operand of `??` with `is null`, because its native `??` only accepts a variable.
  - Go: an optional prop that is the receiver of such a call becomes nillable, an equality against `undefined` lowers to a nil test, the guard under `??` goes through `bf_nullish`, and a `.toFixed()` receiver written `props.x` is typed `float64`. The runtime's string helpers (`bf_upper`, `bf_trim`, …) accept any receiver, because a template pipeline also evaluates the discarded branch on a nil receiver.
- c3bb5b9: A stringified `&&` / `||` whose operands are each a name declared `boolean` (a prop, signal or memo) or a boolean-shaped expression (`String(props.on && !props.off)`, `` `${props.off || props.on === true}` ``) now prints `true` / `false` on Mojolicious and Xslate instead of the native `1` Perl's last evaluated operand carries. `isBooleanResultParsed` takes an optional declared-`boolean` lookup, and the new `collectBooleanValueNames` builds it from a component's metadata; an operand that is not boolean (`props.name || 'x'`) keeps its value.
- c0bd32e: The DSL template adapters share one copy of their boolean-result, literal-value, prop-class and component-tree helpers, now exported from `@barefootjs/jsx`. Compiled templates and diagnostics are unchanged.
- @barefootjs/shared@0.39.6

## 0.39.5

### Patch Changes

- 29aebbf: A `.filter()` predicate that captures an enclosing name now keeps reading the enclosing value when the following `.map()` param reuses that name (#3402). Previously the comparison read the loop's own item, so every item passed the filter.
- 33cacb3: The client JS no longer rewrites an inner `.map()` row's own names as an enclosing row's bindings (#3394). An inner preamble local, item or index named like an outer destructure binding (`const name = t + '!'` inside a row bound as `({ name, tags })`) used to become `const __bfItem().name = …`, which does not parse. Each enclosing loop's accessor rewrite now skips the names the inner row rebinds, found via `BindingScope.enterLoopRow`.
- 92fc2a4: A JS binding named `loop` no longer collides with the engine's own loop variable inside `{% for %}` (#3404). Jinja, MiniJinja, Twig and Pebble now map it to the compiler-internal `__bf_loop`, in both the emitted template and the runtime's prop-name mangling. A real `loop_` stays distinct.
  
  A `.filter()` param is now renamed to the `.map()` row item on the parsed predicate instead of the rendered text, on Jinja, MiniJinja, Twig, Pebble and Blade. A param named `loop` now tests each row, and a string literal spelled like the renamed name stays as written.
  
  New diagnostic BF105: those four adapters refuse a component in which two distinct names visible at the same point would become one template variable (for example `loop` and `__bf_loop`), instead of rendering both with one value.
- d2de627: The client JS of a loop two or more levels deep now reads the enclosing rows' bindings through their accessors (#3397). A nested `.filter().map()` that read the outer row's destructure binding (`tags` from `({ name, tags })`) emitted the bare `tags`, an undeclared identifier at runtime. Each deeper level now gets every enclosing loop's accessor rewrite, composed, not just its immediate parent's.
- d5fc999: Mojolicious and Xslate now print an arithmetic result the way JavaScript does (#3380). The Perl runtime's `string` formats a number with JS `Number::toString`, where it used to use Perl's `%.15g`. `%.15g` padded a small exponent (`1.23456789e-06`) and dropped digits past 15 (`0.1 + 0.2` printed `0.3`). Both adapters route a top-level arithmetic output, in text or in an attribute, through that helper. This closes the `number-exponent-boundary-spelling` limitation on every adapter.
- 37127bc: The compiler no longer reads the Node `process` global on the compile path. The opt-in `BF_ASSERT_NO_JSX_IN_GETJS` gate in `getJS` is now read through `globalThis`, so bundling the compiler into a browser Worker (the site playground) works again instead of failing every compile with `ReferenceError: process is not defined`.
- 1f0d4da: A stateless child whose root is a transparent fragment (`<>{children}</>`) no longer gains `bf-s` / `bf-h` / `bf-m` on the client (#3355). SSR renders such a child with no scope marker at all. `renderChild()` stamped one onto the passed-through content anyway, so hydrating a conditional branch that rendered the child rewrote the server DOM, and a client-side mount diverged from SSR. The compiler now declares `transparent: true` on the child's definition, and `renderChild()` emits its markup as-is, keeping only `data-key`.
- 0017d98: Arithmetic over a signal whose SSR value is `undefined` now renders `NaN` on every template adapter, as JavaScript does (#3390). This covers `createSignal(undefined)`, a zero-arg `createSignal()`, and a memo over either. The template engines hold `undefined` and `null` as the same nil, so the operand used to throw (ERB, Jinja, Pebble, MiniJinja) or read as `0`. The compiler now recognises such an operand (`arithmeticOperandIsUndefined`) and routes it through the runtime's JS `Number()`, which maps nil to `NaN`. Pebble spells the NaN out, and Go seeds such a memo with `bf.Number(nil)`.
- @barefootjs/shared@0.39.5

## 0.39.4

### Patch Changes

- d43e6b5: Fix the CSR template inlining a memo's body against a `.map()` row binding that shadows a name the memo reads (#3352). A memo or inlinable constant read inside a row now resolves its own references in the scope it was declared in, so `label()` under a row param `s` no longer turns the memo's `s()` into a call on the row item (`s is not a function`). When the body reads a module-level name the row param shadows, the value is computed once outside the row.
- 8b0b33c: A reactive attribute on an element forwarded as a conditional child component's `children` (`{show() && <Wrapper><strong data-label={label()} /></Wrapper>}`) now updates. The branch's `qsa` lookup skipped the parent-owned (`^`-prefixed) slot because it renders inside the receiving child's scope. The compiler now passes the slot ids of the receiving components (`qsa(__branchScope, '[bf="^s2"]', ["s3"])`), and `qsa` accepts a nested parent-owned candidate only when every scope between it and the searching component is one of those receivers — so a same-numbered `^sN` another component authored (a sibling, or a receiver's own internal component) is never written.
- a982376: Arithmetic over a signal whose SSR value can be `null` (`createMemo(() => s() * 2)` with `createSignal<any>(null)`) now renders JS's coerced result (`0`) on ERB, Jinja, Pebble and MiniJinja, instead of throwing at render on the native operator's nil operand. A possibly-nullish operand of `-`, `*`, `/`, `%` or `**` reads as `0`, as go-template's `bf.Mul` already did.
- ead21b6: An attribute serialized through `bool_str` as a whole (an ARIA boolean name or a boolean-typed prop) whose ternary mixes a boolean branch with another kind (`aria-hidden={yes() ? false : no()}`) renders the taken branch's truth again (`"false"`), instead of `"true"` from the stringified `'false'` branch. The boolean-result classifier the two Perl adapters kept as identical copies now lives in `@barefootjs/jsx` (`isBooleanResultParsed`, `stringifyBooleanTernaryBranches`).
- 945f6a3: `bf debug profile --scenario` coverage now counts one unit — DOM handler sites — on both sides of the ratio. The denominator is every `on*` event binding on an element plus any rest-forwarded listener the run observed; component callback props (`<Child onClick={…}>`) are no longer counted on their own, since they run inside the child's DOM handler turn. A fully exercised forwarded callback chain (an explicit `onClick={props.onClick}`, a controlled `Switch` / `Checkbox`) now reports 1/1 instead of 1/2, and no longer suggests a scenario file to "cover the rest". An unexercised handler still lowers coverage and fails `--min-coverage`.
- 945f6a3: `bf debug profile --scenario` now attributes the work of an event handler forwarded through a rest/props spread (`<button {...props}>`) to an interaction turn. In profile mode the compiler passes the spread site to `applyRestAttrs`, which brackets each handler it wires with `beginTurn("<Component>#handler:<slot>:<event>")` / `endTurn()` like an explicit `on*` handler; the profiler resolves that id to the spread's source location. Production builds pass no site and attach the handlers unchanged.
- 71649cc: Keep loop-row elements that a `ref` callback portals out of their row working after hydration (#3318). An element in a keyed top-level `.map()` row whose `ref` callback portals it with `createPortal(el, …, { ownerScope })` is now rendered at the portal outlet by SSR, carrying its row key, also when the callback is declared in the component body. Hydration pairs it with its row, the row's bindings reach it, the loop's delegated listeners fire for it, and it is removed with its row. This covers top-level, static-array, branch-scoped and composite loops. A row that cannot be paired is refused with the new BF064 error: an unkeyed row, a nested loop's row, or an element passed as a child component's children.
- @barefootjs/shared@0.39.4

## 0.39.3

### Patch Changes

- f844105: A `.map()` loop whose callback destructures its row param and whose row is a component (`shown().map(({ id, tone }) => <Mark key={id} tone={tone} />)`) now keeps each row's key and values. The client JS row factory read the destructured name where it isn't bound (`get tone() { return tone }`), so hydrating or creating a row threw a `ReferenceError`. It now reads `__bfItem().tone`. On Go, a destructured binding now resolves to its row field for the row's `data-key` and for props re-applied in the row's forwarded children, and those children read a destructured name off the row they render instead of the calling template's `{{range}}` variable. A row wrapper now carries every field of the row's datum struct, including a quoted source key (`'data-priority'` → `DataPriority`), so such a key can be destructured and read there too. The new `lib/loop-row-path.ts` resolves a plain or destructured row read to its Go field path for every one of these sites.
- 908656f: In a `.map()` callback with a destructured parameter (`({ color, label }) => …`), an object-literal key or a member name that matches a binding name is no longer rewritten into an item accessor. `{ color: 1 }` used to compile to invalid JS (`{ __bfItem().color: 1 }`), and `obj.color` became `obj.__bfItem().color`. The destructured-binding rewrite now uses the same AST walk as the plain-parameter rewrite. A shorthand `{ color }` now compiles to `{ color: __bfItem().color }` instead of `{ "color": __bfItem().color }`, which is the same object.
- d3719c1: Static text whose first non-blank character is the engine's line-statement sigil now renders verbatim on the Mojolicious (`%`) and Xslate (`:`) adapters. Text right after a conditional (`{c ? 'on' : 'off'} :y`) lands on its own template line after the closing `% }` / `: }`, and the engine read that line as code: a parse error, or the text silently vanished when the line happened to parse. A line-leading sigil in static text is now emitted through an output expression for the character itself (`<%= '%' %>`, `<: ':' :>`) by the new shared helper `escapeLineStatementSigil` in `@barefootjs/jsx`.
- 0645ba9: A `const` initialized with a boolean literal (`const on = true`), at module or component-function scope, now selects the right branch when read as a conditional's test on every template adapter, as Hono renders it. Each adapter used to carry its own copy of the literal-const lookup, matching numbers and strings by regex but not booleans, so the const read as an unset template variable: the falsy branch rendered, or the template failed at render time. Go also missed a function-scope string const. The lookup is now one shared helper, `lookupLiteralConst` in `@barefootjs/jsx`, reading the analyzer's structured literal (boolean, number, string or `null`); each adapter only renders the result in its own syntax. A module `null` const no longer fails Mojolicious's `strict` compile, and on Go a bare `null` const in text renders empty instead of failing with `nil is not a command`.
- 6ec46ca: An explicit `props.value` read inside a `.map()` row whose callback binds the same name (`props.values.map(value => … props.value …)`) now reads the root prop on the Blade, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate adapters, as Hono does. These adapters flatten `props.X` to the bare template variable `X`, which the loop variable shadowed for the whole row. A loop that shadows a prop now assigns it to a root alias just before the loop (block-scoped on Mojolicious/Xslate), and `props.X` inside the row reads the alias. Blade also restores the prop after `@endforeach`, because PHP's `foreach` leaves the last row in the variable. The alias name never reuses a name the component already has (a prop, local, signal, memo or loop binding). The shared helpers `rootPropAliasNames` / `rootPropAliasesForLoop` / `rootPropReadName` in `@barefootjs/jsx` decide which names need an alias and what it is called.
- eda0c33: An attribute whose value is `undefined` / `null` through a memo (`title={label()}`), an optional member read (`data-name={user()?.name}`) or a ternary branch (`data-choice={on() ? s() : 'x'}`) is now omitted on the template adapters, as on Hono, instead of rendering `attr=""`. Present values, including `''` and `0`, still render. The shared `attrValueMayBeNullish` (`@barefootjs/jsx`) decides which values are guarded. On Go, a memo over an `undefined`-initialized signal is now seeded `nil` in the Props constructor instead of `0`.
- 1f41bc2: An attribute bound directly to a signal whose value is `undefined` or `null` at SSR (`title={s()}`) is now omitted on every template adapter, as Hono omits it. Before, the template adapters rendered it empty (`title=""`). A signal counts as nullable when its type admits `undefined`/`null` (including a zero-arg `createSignal<T>()`) or when it is untyped and its initial value is a literal `undefined`/`null`. The new shared helpers `collectNullableSignalGetters` and `nullableSignalAttrGetter` in `@barefootjs/jsx` make that decision for every adapter.
- da9c1da: Keep text in a conditional branch and attributes like `hidden` bound when they read state through a call the compiler can't see into. An example is `v()` reading a store held in a class instance or an untyped prop. Text inside a branch now gets the same `createEffect` fallback as text outside it, so it no longer keeps its first value until the condition flips. An element whose only dynamic part is such an attribute now gets a slot id, so the attribute is applied and updated on the client.
- a1e19cb: Type the missing JSX event handlers: `onPointerCancel`, `onPointerOver`, `onPointerOut`, `onGotPointerCapture`, `onLostPointerCapture`, plus `onMouseOver`, `onMouseOut`, `onAuxClick`, `onFocusIn`, `onFocusOut`, `onBeforeInput`, `onAnimationCancel`, `onTransitionStart`, `onTransitionRun` and `onTransitionCancel`. The compiler already wired them to the right DOM events; only the types were missing.
- d1d079f: `createSignal()` with no argument now type-checks and compiles on every path. A new overload, `createSignal<T>(): Signal<T | undefined>`, makes the zero-argument call legal: the signal starts as `undefined`, and its type is widened to include it. Before, `createSignal<string | undefined>()` failed with TS2554. The compiler now records a missing initial value as `undefined` and widens the signal's type to `T | undefined`, so a zero-argument call compiles exactly like `createSignal<T | undefined>(undefined)`. Before, the Hono SSR module emitted `const v = () =>  as string | undefined`, which does not parse.
  
  The Go adapter now seeds a nullable signal whose initial value is `undefined` or `null` as `nil`. Before, it seeded the zero value of the non-nullish type (`""`, `0`), so a child's rest bag received `tag=""` where Hono omits the attribute.
- d8f1ad9: A `createSignal()` call with no initial value now compiles to valid client JS. In profile mode, the signal's id used to follow a bare comma (`createSignal(, "Comp#signal:v")`). It is now preceded by `undefined`. Reading such a signal in JSX made the CSR template inline `()` in place of its value, which broke the module even without profiling. The template now inlines `undefined`. `CLIENT_EXPORTS` is now exported, so a test can pin the compiler's list of recognised `@barefootjs/client` imports against the package's real exports.
- @barefootjs/shared@0.39.3

## 0.39.2

### Patch Changes

- 9db6612: Fix reactive attributes and text in nested map rows inside conditional branches, including static outer arrays.
- f8bf1c4: Preserve string addition in nested loop rows using scoped item-type information. Restore enclosing loop values after shadowing callbacks in Blade.
- 2f65656: Render literal computed members through index/key lookup, preserving optional numeric indices and punctuation-containing object keys in values, conditions, and filter predicates. Keep absent optional nested Go objects distinct from present zero-valued objects, and prevent Mojolicious strict literal comparisons from matching an absent lookup to false or zero. Graduate the corresponding silent limitations while retaining their conformance fixtures as regression coverage.
- a0ca4f5: Keep literal-seeded signals independent from same-named bare props by separating their lexical bindings before building IR. Preserve object keys, shadowed callback bindings, caller-facing prop names, and build-supplied type information including custom module/type resolutions. Compute Go numeric memos over distinct signal and required prop values instead of silently seeding zero or truncating fractional results, and render direct/interpolated numeric memo text using JS's decimal/exponent notation. Seed getter aliases after memo recomputation so template backends preserve their live values. Graduate the signal/prop name-collision limitation and retain its fixture as a regression test.
- 89bd4c5: Preserve child component markup in CSR templates when children use an empty nullish fallback.
- @barefootjs/shared@0.39.2

## 0.39.1

### Patch Changes

- d753708: Fixed a `vite build` failure for `CSRAdapter` projects where a component file also exported a plain value (a constant or a function): `compileJSX` appended the file's module-level value exports to `markedTemplate` regardless of the adapter's own `generate()` output, so a CSR file's markedTemplate became that export alone — which `@barefootjs/vite`'s `assertNoRealTemplateOutput` then treated as real template output requiring a configured `templates` dir, even though nothing ever reads a CSR template.
  
  `TemplateAdapter` gains an optional `emitsTemplates` field (default `true`); `CSRAdapter` sets it to `false`, and `compileJSX` now skips markedTemplate assembly entirely — module exports included — for any adapter that opts out this way.
- fa57bd2: Fix the value-elided form of an async reactive factory declaration (`const [, save] = createMutation(...)`, `const [, fetchItems] = createQuery(...)`, #3245) leaking its synthesized internal getter name (`__bfGet_<action>`, analyzer.ts's `collectFactorySignal`) into server-facing output. Since nothing in the source ever references that name (it exists only so getter-keyed consumers like substitution env and SSR seeding stay total), it should never appear anywhere a backend author or the hydration wire format would see it — but it was still baked into the Hono/Test SSR module's getter stub, every template-stash adapter's SSR-defaults manifest and seed plan, and the Go adapter's generated props struct/constructor.
  
  Each of those four sites now skips a signal whose value binding is both a `factory` and `getterElided`, matching the `bf debug graph` precedent already established for this shape (#3227's `debug.ts` filter). The action's own SSR stub (`Object.assign(() => {}, { isPending: () => false, error: () => undefined })`) is unaffected and still emitted whenever the source references it.
- f33a1be: `bf debug graph` / `bf debug trace` now list the signals and memos read inside a loop's `.filter()` predicate and `.sort()`/`.toSorted()` comparator as dependencies of the loop, not just the ones read in the array expression itself. Previously `items().filter(t => filter() === 'all' || !t.done).map(...)` compiled without `/* @client */` showed `filter` with no consumers in the debug graph, because `IRLoop.filterPredicate` is lifted off the chain and kept separate from `IRLoop.array` during IR construction — the debug graph only scanned `array`. The runtime was never affected; this only fixes the debug tooling's reported dependency graph.
- c4497d6: Fix a reactive `.map()` row's plain (non-destructured) callback param being accessor-wrapped (`choice` → `choice()`) at object-literal key, shorthand-property, and member/property-name positions, not just genuine value references. A shorthand property (`{ choice }`) or an explicit key (`{ choice: 1 }`, `{ choice: choice }`) previously produced invalid JS (`{ choice() }`, `{ choice(): 1 }`) that failed to build; a member access (`obj.choice`) previously produced valid-but-wrong JS (`obj.choice()`) that threw a `TypeError` when a new row was created on the client. `wrapLoopParamAsAccessor`'s plain-param branch and `wrapIndexParamAsAccessor` now walk the real AST instead of a `\bname\b`-style regex, so only actual value-reference positions are rewritten — the plain-parameter sibling of #1244's destructured-binding fix.
- 3b2426c: Fixed a `ReferenceError` thrown on every click for an event handler inside a nested `.map()` over static (module-level `const`) arrays, when the handler closes over the INNER loop's own param (e.g. `CHOICES.map(choice => <button onClick={() => setPicked(`${group}${choice}`)}>...</button>)`). Static arrays hydrate their outer loop via a plain `forEach` rather than `mapArray`, so their delegated click listener resolves the loop item positionally (`static-index`) instead of by key. That resolution only ever declared the OUTER loop's item, never the inner one, so a handler reading the inner param read an undeclared identifier and the click silently did nothing (a radio group's `aria-pressed`/`aria-checked` never flipped). The delegated dispatcher now also resolves each nested loop's item — scoping a lookup to the previously-resolved row and reading the clicked element's position within it, the same way the existing static-nested-loop hydration path (#2798) already recovers a nested row — mirroring the keyed delegation path's existing (`data-key-N`-based) nested-loop support. Closes #3240.
  
  Also fixed a follow-up silent-divergence bug in that same nested positional resolution: it never subtracted a nested loop's own leading-sibling offset (a static element, or another loop, preceding the inner `.map()` inside its container), so any such offset silently resolved the click to the WRONG item instead of throwing — e.g. `<div><span>hdr</span>{CHOICES.map(...)}</div>` picked `CHOICES[1]` when the first button was clicked. The delegated-event `NestedLoop` chain now resolves the same static-sibling-count offset the hydration-side `NestedLoop` (`collectInnerLoops`) already applies, via the shared `resolveLoopOffset`.
- 847737a: `popover` (a global attribute, `'' | 'auto' | 'manual' | 'hint'`) is now typed on `HTMLBaseAttributes`, and `popovertarget`/`popovertargetaction` are typed on `<button>` and `<input type="button">`. Previously these Popover API attributes were untyped, so writing them in JSX failed type-checking and the ref-callback escape hatch was refused by BF063 (the ref writes an attribute the JSX never renders). With these types, the attributes can be written directly in JSX — no `@ts-expect-error` or `ref` workaround needed. `popover` intentionally has no `boolean` arm: `popover` isn't in the boolean-attribute set, so a boolean value stringifies instead of toggling the attribute (`popover={false}` would render the invalid keyword `"false"`, which the spec maps to `manual` — the element would still be a popover, not opted out — and the client runtime disagrees by removing the attribute outright, an SSR/CSR mismatch).
- df8e282: A prop that reaches a child component's root only through a statically-expanded, closed-type `{...rest}` spread (e.g. `function Child({ variant, ...rest }) { return <span {...rest} /> }`) now updates reactively on its own. Previously the expanded attribute read the destructured `rest` object once at construction time and never again, so a value that started `undefined` (SSR renders no attribute at all) never reached the DOM once set later on the client. The new binding also leaves alone a rest key that collides with an explicit attribute on the same element (the explicit one keeps winning, matching plain object-spread order) and a rest key that isn't a plain DOM attribute (an event handler, `children`), matching what `applyRestAttrs` already excludes. Closes #3057.
- 1883353: Fix JSX text on its own line keeping its surrounding whitespace. A text child split across lines — the shape Biome/Prettier produce for a long line — now follows the same whitespace rule TypeScript, Babel and React use: whitespace touching a line break is trimmed from each line, empty lines are dropped, and what's left is joined with a single space.
  
  This also fixes a second, related bug: whitespace between inline siblings on one line (`{a} {b}`, `<b>a</b> <i>b</i>`) was previously dropped entirely instead of being preserved as JSX requires — a duplicate, looser "does this render nothing?" check in `transformChildren` discarded it even though it didn't touch a line break. That duplicate check is removed; the space is now correctly kept (`{first} {last}` renders `Ada Lovelace`, not `AdaLovelace`). This is a visible output change for any existing app that relied on the old (incorrect) dropped-space behavior.
  
  A third fix rides along in `isTransparentFragment`, which had its own copy of the old, looser "does this render nothing?" check. `<>{props.children}</>` is treated as a transparent pass-through when its only non-whitespace child is `children`/`props.children`, so its own scope markers are skipped. That check now shares the same whitespace rule as everything else: `<> {props.children} </>` (single-line padding) is no longer misclassified as transparent now that the padding itself renders.
  
  Applies to every adapter, since this is Phase 1 of the shared compiler pipeline.
- @barefootjs/shared@0.39.1

## 0.39.0

### Minor Changes

- 1b61b4d: `bf debug graph` shows `createQuery` and `createMutation`. Each factory is listed in `ComponentGraph.factories`, and its value signal is annotated with the factory and its action. When the value isn't destructured (`const [, save] = createMutation(…)`), the factory is keyed by its action.
  
  A query lists the signals, memos and props its request function reads, and each of them gets a `query:<key>` edge (the factory's key: its value's name, or its action's), since a change re-sends the request. Only the request function counts, because `options` is read once, at creation. A mutation has no such edges, because its request function is read untracked.
  
  Each action's `isPending()` and `error()` accessors are nodes (`ComponentGraph.accessors`), with edges to the template positions, memos and effects that read them. A binding's `deps` names such a read `<action>.<accessor>`, and a binding that reads one counts as reactive, not as a fallback. A loop parameter or arrow parameter that shadows the action name is not a read.
  
  `bf debug trace` accepts an accessor as its target, and the new `traceableNames` lists every name it accepts. `bf debug why-update` explains an accessor read, and a factory's value, by the handlers that call the action and by the query's request inputs. `--json` output carries the same data (`factories`, `signals[].factory`, `accessors`).
  
  The new `createAnchoredProgram` builds the Program a test harness passes to `compileJSX` when it compiles sources under relative names, so type resolution no longer depends on the current directory.
- 3c5c771: Export `createMutation` (with `MutationAction` and `CreateMutationOptions`) from `@barefootjs/client`, and compile it. This is the first release that exports it. `const [saved, save] = createMutation(fn, { invalidates })` is recognised as a reactive factory, the same way as `createQuery`:
  
  - `saved()` is seeded `undefined` on the server on every adapter. A mutation has no `initial`, and passing one is refused with the new BF118, which names `createQuery` as the factory that takes it.
  - The request function is emitted into client JS only, as the call's own argument, with prop reads kept live. It is never evaluated on the server and never wrapped in anything that tracks. `invalidates` passes through unchanged.
  - `save.isPending()` and `save.error()` are seeded through the same gate as a query action's. The gate now also admits `isPending()` in an HTML boolean attribute on an intrinsic element, so `disabled={save.isPending()}` renders the enabled button on every adapter. This applies to a `createQuery` action too.
  - A destructure with more than two elements, or a third argument, is refused with BF115 / BF116, as for `createQuery`.
  
  `createMutation`, `MutationAction` and `CreateMutationOptions` live in the `@barefootjs/client/async` subpath next to `createQuery`, re-exported by the main entry and `/runtime`. The Hono SSR shim exports a `createMutation` stub.
  
  ERB, Mojolicious, Jinja, Twig, Xslate, Blade, Rust (minijinja) and Pebble now lower a dynamic HTML boolean attribute from the IR's pre-parsed expression tree instead of re-parsing its raw source text, so a seeded accessor reaches their output there too. Before, they emitted a read of the undeclared action (`save.isPending`), which rendered the same HTML only because the engine treated the missing variable as falsy.
- 33767d1: Export `createQuery` (with `QueryAction` and `CreateQueryOptions`) from `@barefootjs/client`, and compile it. `const [posts, fetchPosts] = createQuery(fn, { initial })` is recognised as a reactive factory: `posts()` is seeded from `initial` on the server on every adapter (`undefined` when `initial` is absent), and the request function is emitted into client JS only, with prop reads kept live. It is never evaluated on the server. Reading `fetchPosts.isPending()` or `fetchPosts.error()` in a template position is refused with the new BF117 on every adapter, including Hono, until the compiler seeds those accessors; defer the read with `/* @client */` or read it in an event handler or effect.
  
  `http`, `HttpError` and `createQuery` now live in the new `@barefootjs/client/async` subpath, which both the main entry and `/runtime` re-export. A page therefore has one query cache and one `HttpError` class, whichever entry each module imports from. `http` and `HttpError` are also exported from `/runtime` now, which compiled client JS imports from. Importing `http`, `HttpError` or `createQuery` from `@barefootjs/client` no longer reports BF051. The Hono SSR shim re-exports `http` and `HttpError`.
- b17c4bf: `createQuery`'s action accessors, `action.isPending()` and `action.error()`, are now seeded as ordinary, IR-visible values (`false` / `undefined`, spec/async.md §7.3) at the template positions where the seed renders exactly like the Hono reference. Before, a read of either accessor in a template position was refused with BF117. Two positions are seeded:
  
  - a conditional test, for either accessor: `{fetchPosts.error() ? <Spinner/> : null}`;
  - an ARIA boolean-state attribute on an intrinsic element, for `isPending()` only: `aria-busy={fetchPosts.isPending()}`.
  
  A component's pending and error branches render normally on every adapter, including Hono, and `renderToTest` shows both branches structurally. Recognition is structural: it is fed by `createQuery`'s own binding metadata, not by a name heuristic. One gate decides both the seed and BF117's refusal, and the upcoming `createMutation` reuses it unchanged.
  
  Every other read still refuses with BF117, because the seed would diverge from Hono there. `/* @client */` still works as an escape. The reads that still refuse:
  
  - a text child (`{fetchPosts.error()}`);
  - `error()` in any attribute;
  - `isPending()` in a non-ARIA-boolean attribute;
  - a structured template attribute's ternary;
  - calling the action itself (`fetchPosts()`);
  - a compound or transitive read through a memo, constant, function or aliased action binding.
  
  Eight non-Hono DSL adapters now lower conditions and attributes from the IR's pre-parsed expression tree instead of re-parsing raw source text: ERB, Mojolicious, Jinja, Blade, Pebble, Twig, Xslate and Rust/minijinja. This is what lets a seeded accessor reach their output.

### Patch Changes

- 7eb4738: A fragment-rooted component now renders the same scope shape on a client mount (no SSR markup) as SSR and hydration produce. A stateless fragment-rooted child registered without an init (a `.map()` row's `<Tag>` returning `<>…</>`) now declares `comment` / `fragmentRoot` like any other fragment root, so it is scoped with a comment pair instead of getting `bf-s` stamped on its element. An element whose `ref` callback is the recognized SSR-portal pattern (`createPortal(el, document.body, { ownerScope })`) now gets the component's own `bf-po` owner marker right after its callback runs, matching the marker SSR renders at the portal outlet, which the callback's `el.closest('[bf-s]')` cannot find under a fragment root. `createPortal` also moves such an element after the component once a top-level node of a fragment root connects, instead of leaving it before the component. A row component whose fragment root nests another fragment (`<><><li/></></>`) now carries `data-key` on its first element at SSR, as the client already did.
- 562ce5d: A signal seeded from a member of an object-typed prop (`createSignal(initial.label)`, `createSignal(initial.items)`, `createSignal(props.initial.address.city)`) now renders its seed on go-template, matching Hono. Before, the Go adapter refused this shape with `BF101`. The constructor bakes the Input field path the member lives at (`Items: in.Initial.Items`), and the signal's own Props field takes that field's Go type (`Items []Item`), so the value reaches text, conditionals, keyed loops and child component props.
  
  The prop's type must lower to a generated Go struct: an inline object type, or a same-file `interface` / `type X = { … }` object type. An optional object prop, an imported type, or a member of a non-object prop (`name.length`) still refuses with `BF101`, and the message now says which hop has no struct field. A prop member read inside a larger seed expression (`createSignal(initial.count + 1)`, `createSignal(initial?.label ?? 'none')`) now also refuses with `BF101`, even on a required prop. Before, Go silently baked the type's zero value there.
  
  The analyzer now resolves a destructured prop typed by a same-file object type referenced by name (`{ initial }: { initial: State }`, `{ rows }: { rows: Item[] }`) the same way the `props`-object form already did. Before, it declined such a member to `unknown`. A generic, an `extends` clause, a non-property member, a union or function leaf, a recursive reference, or a name declared more than once (interface declaration merging) still declines.
- e44b74e: `createProgramForFile` takes an optional third argument, `{ currentDirectory }`, which sets the directory a relative `filePath` resolves against and the Program's `getCurrentDirectory()`. When it is omitted, behaviour is unchanged. The `test-render` harnesses use it through `@barefootjs/adapter-tests`' `compileFixtureJSX`. Before this change, whether a fixture's `@barefootjs/*` imports resolved to real types or to `any` depended on the directory the tests were started from. The fixture filenames, and so the file-scope ids derived from them, are unchanged.
- decf83c: Report two `createSignal` / `createMemo` call shapes that used to compile silently wrong. BF115: a tuple destructure whose arity does not match the primitive, such as `const [a, b, c] = createSignal(0)` or `const [a, b] = createMemo(...)`. BF116: extra arguments, which were dropped from the emitted client JS. `createSearchParams()` counts as taking no arguments.
- Updated dependencies [e8ff400]
  - @barefootjs/shared@0.39.0

## 0.38.0

### Minor Changes

- 988106f: `@barefootjs/client`'s `formatDate` is now documentation-tier `@internal` and no longer appears in `docs/core/advanced/api-reference.md` or the API comparison table — it is compiler ABI (the lowering target of the `.toLocaleDateString(locale, { timeZone, ... })` sugar), not an authored API. This is a breaking behaviour change for anyone who imported it directly: **an authored `formatDate(...)` call in a template position now fails to compile with BF056**, on every adapter including Hono. Fix it by switching to `date.toLocaleDateString(locale, { timeZone, ... })` with literal options (compiles to the same `format_date` helper), or by deferring the whole read to the client with `/* @client */`.
  
  `@barefootjs/jsx` no longer registers a lowering plugin for authored `formatDate(...)` calls (`formatDatePlugin` removed) and instead refuses them with the new BF056 diagnostic, fired once in the shared IR-build phase ahead of every adapter's `generate()`. The `.toLocaleDateString()` sugar's own lowering is unaffected.
  
  Each of the nine template-language adapters (plus Hono) pins the new `format-date` conformance fixture's BF056 refusal in its own `conformance-pins.ts`.

### Patch Changes

- caa37b7: The child-root prop mirror's boolean-IDL branch (`open`, `checked`, `disabled`, `hidden`, `selected`, `required`, `readonly`, `multiple`, …) now seed-gates on `hasAttribute` the same way the `presenceOrUndefined`/generic branches already do, instead of writing `target.open = …` unconditionally. A prop named after a native boolean attribute (e.g. `open`, matching `<details>`/`<dialog>`) but passed to a child component whose own root is an ordinary element no longer gets a live DOM property planted on it after hydration that SSR never had — the case `#2716`'s fix covered for `value` but missed for this branch.
- 17df55b: The child-root prop mirror (`emitReactiveChildProps` / `emitReactivePropBindings`) no longer plants attributes the child never rendered. A reactive named prop passed to a child component call is now written onto the child's root only when that root already carries the attribute (from SSR, or from the child's own `applyRestAttrs` forwarding), so a prop the child consumes as text, a class token or data no longer appears as a stray attribute after hydration or on a client-constructed child. Props the child forwards onto its root via `{...rest}` keep updating reactively.
- 9b4802b: A client-interactive component whose entire JSX return is a single child-component call (no wrapping element) now renders the parent's `<!--bf-scope:...-->` / `<!--bf-/scope:...-->` comment marker pair on every adapter, so the parent hydrates and its forwarded handlers and reactive props reach the child. The decision (`IRComponent.needsScopeComment`) is now computed once in `@barefootjs/jsx`, right after client-JS analysis runs, instead of being re-derived per adapter: Hono reads it instead of its own local check, the eight DSL adapters gained the wrap they never had, and go-template's existing partial support now also emits the closing marker (previously missing, which could leak sibling content into the scope's query range).
- 63c7117: A component prop whose name merely starts with `on` (`only`, `once`, `online`) is no longer treated as an event handler. The compiler now classifies a prop as a handler only when `on` is followed by an uppercase letter (`onClick`), the same rule it already used for element attributes, so such a prop is passed and updated as a normal prop in the client JS. The rule is exported as `isEventHandlerName` for adapters to share.
- 99f9083: A child component rendered directly inside a reactive conditional branch that was active when the page hydrated (or client-mounted) was initialized twice: once by the branch's own `insert()` bindEvents and once by the component's trailing static child-init pass, against a node the branch had already re-rendered away. Its `onMount` listeners and effects ran in two instances, and removing the branch disposed only one of them. `collectElements` now leaves every child a conditional branch initializes to that branch (`collectConditionalBranchComponentNodes` is the single definition of which children a branch owns), and the `@bf-child` import markers for those children are collected from the branch itself. The `conditional-child-listener-cleanup` fixture and the `child-listener-cleanup` / `child-effect-disposal` exploration scenarios are the regression tests.
- 1b186e6: A component literally named `Child` (or any other name that turns `init<Name>` into a `@barefootjs/client/runtime` export, currently only `initChild`) compiled a top-level `export function initChild(...)` into the same client-JS module that also `import { initChild } from '@barefootjs/client/runtime'` — two top-level declarations of the same identifier, a hard `SyntaxError` under real ES module semantics (the same unbundled shape `bf build` ships), so the whole hydration script failed to parse and every action on the page silently broke, not just that component's own reactive content. `initFunctionName` (`ir-to-client-js/utils.ts`) now disambiguates the generated declaration (`initChild$`) whenever it would collide with a runtime import name, computed consistently everywhere the name is declared, registered, called, or located for source-mapping. The bounded state-space exploration scenario `child-prop-slots` is the regression test.
- 4e9266a: A child component rendered in a keyed loop row forwarded its JSX `children` element with reactive attributes (`<Cell><span class={row.active ? 'on' : 'off'} /></Cell>`), but those attributes were never patched after hydration: the row's per-item effects only reached the child component itself, not the element it forwarded. The component-loop plan now emits the forwarded children's reactive attribute effects against the child's scope, and stops the row-level `reactiveEffects` from double-patching a nested child's forwarded text, which the child's own init already patches. The `loop-row-child-children-attrs` fixture is the regression test.
- 8fb696c: A keyed loop row whose child component received parent-owned reactive text as `children` (`<TableCell>{payment.id}</TableCell>`) lost its SSR `<!--bf:^sN-->…<!--/-->` slot markers on hydration: the row's effect rewrote the whole child root with `.textContent =`. `buildChildrenTextEffect` / `stringifyChildrenTextEffect` (the single shared decision for both the component-root and composite loop paths) now patch each expression child through its own marker. The whole-root `.textContent` join is kept only for a text-only conditional mix or a slot-less child. The `data-table` fixture is the regression test.
- 7b8bab3: A keyed leaf inside a complex `.flatMap()` body (statements before the `return`) now renders its reconciliation attribute on the server too: the branded SSR body rewrites each leaf's `key={…}` to `data-key={String(…)}`, and the client string templates (hydrate template, CSR descriptor, module-scope template) render the same attribute, escaped like any other. Previously a JSX runtime dropped `key` from the SSR HTML while `mapArray` stamped `data-key` on every row it adopted, so hydration changed the DOM on exactly the attribute reconciliation keys on (the `tag-cloud` browser-oracle divergence).
- 4c6f395: A component whose multi-return `if`/`else` chain has a branch wrapped in a bare JSX fragment (`return <>…</>`, no wrapping element) now refuses to compile with `BF029` whenever that branch hydrates, which is when the component is `'use client'` or the fragment branch renders a child component the parent must initialize. This replaces silently shipping a branch whose events never bind after hydrating existing server HTML. `ComponentDef`'s comment-scope flags are decided once per component, not per branch, so the client can't tell which branch needs the comment-scope boundary; SSR and a fresh client mount were already correct, only claiming existing SSR markup during hydration missed it. Wrap the branch in a real element instead of a bare fragment, or add `/* @client */` immediately before the fragment to compile it anyway and accept the known hydration gap.
- 737ce71: Known limitations now live in an in-repo registry (`packages/adapter-tests/limitations/<id>.ts`) instead of the `known-limitation` GitHub label. `ConformancePin.issue` is replaced by the required `limitation` id, `unescapable` becomes a bare `true`, and `RenderDivergences` values cite a limitation id instead of a prose reason. Every adapter's `conformancePins` cites the registry accordingly.
- 73e370b: Removed `trackPosition` (Alpha) from `@barefootjs/client`. It was floating-UI plumbing used only by `ui/` overlay components — it moved to `ui/lib/track-position.ts` as an internal helper (no longer a public runtime API, so its stability tag is dropped). If you called it directly, copy its implementation (it is a small, dependency-free function) or vendor `ui/lib/track-position.ts`.
  
  `@barefootjs/jsx`'s analyzer no longer recognises `trackPosition` as a known runtime import or a browser-only API imported from `@barefootjs/client`.
  
  `@barefootjs/hono`'s client shim no longer stubs `trackPosition`.
- ffb1026: A component-body local bound to an opaque call (`const label = makeLabel(); {label()}`, or a library-returned accessor like `const posts = createQuery(...)`) invoked in text position now refuses to compile with `BF101` on every non-JS-runtime adapter, instead of silently lowering to a bare template-variable lookup with no backing value (an empty or failing render, with no diagnostic). Hono's real JS runtime keeps evaluating this shape correctly and is unaffected. Add `/* @client */` before the call to defer it to the client, or pre-compute the value in the backend.
- f2f2287: New compile error BF063: an element's `ref` callback that unconditionally writes an attribute on mount (`el.setAttribute('<name>', …)` or `el.dataset.<key> = …`, directly in the ref body or in a `createEffect` / `onMount` directly inside it) which the element's own JSX never renders is now refused, because a ref never runs at SSR — the server HTML always lacked that attribute and hydration always added it, a visible change at the hydrate boundary. Render the attribute in JSX from props or signals so SSR already carries it, or put `/* @client */` before the ref expression to accept it appearing only after hydration; conditional writes, writes inside listeners or timers, writes to other nodes, attributes the JSX already renders, and elements with a spread are not affected.
- 877d61e: Removed `cleanupPortalPlaceholder` (Beta) from `@barefootjs/client`. It had zero in-repo callers, and nothing in the runtime or the compiler ever called it on the author's behalf. Delete any call you had — the server-rendered `<template bf-pp="...">` placeholder it removed is inert (an untargeted `<template>` renders nothing) and needs no cleanup. `createPortal`, `isSSRPortal` and `findSiblingSlot` are unaffected.
  
  `@barefootjs/jsx`'s analyzer no longer recognises `cleanupPortalPlaceholder` as a known runtime import or a browser-only API.
  
  `@barefootjs/hono`'s client shim no longer stubs `cleanupPortalPlaceholder`.
- 6fc45fc: Removed `createSelector` (Alpha) from `@barefootjs/client`. It was SolidJS-compatible O(changed) selection primitive with zero authored call sites in `ui/`, `site/` or `integrations/`, and no conformance fixture exercised it. If you called it directly, replace it with a per-key `createMemo`: `const memos = new Map(); const isSelected = (key) => (memos.get(key) ?? memos.set(key, createMemo(() => selected() === key)).get(key))()`, or for a small/fixed key set just compare the signal inline (`selected() === row.id`).
  
  `@barefootjs/jsx`'s analyzer no longer recognises `createSelector` as a known runtime import or as a trigger for type-based reactivity detection.
  
  `@barefootjs/hono`'s client shim no longer stubs `createSelector`.
- f68d4a4: Fix the `ref-callback-portal-content-inline-at-ssr` known limitation on the Hono adapter: a `ref` callback whose body calls `createPortal(el, document.body, { ownerScope })` (the pattern `dialog`/`dropdown-menu`/`popover`/`portal` use) is now recognized structurally by the compiler and the flagged element renders at its portal outlet (`<BfPortals />`) during SSR, matching where hydration's `createPortal` places it — so hydration is a structural no-op instead of a relocation. The client `isSSRPortal` guard also recognizes `bf-po` set directly on the element, not only a `bf-pi` wrapper ancestor. Every other template adapter still renders the flagged element inline (no SSR portal outlet yet) and is pinned with a `render-divergences.ts` entry citing the registry limitation.
- 0b85965: Fix #3044: a `.map()` over a nested array property of a destructured OBJECT-shaped prop (`data.items` where `data` is a prop, or `props.data.items`) now reconciles via `mapArray` instead of silently freezing on the SSR-time array. `isArrayExprDirectPropRef` previously only recognized a bare destructured-prop identifier or a single member access off the WHOLE props object (`props.items`) as prop-derived; a nested member access off a destructured object prop fell through both cases and stayed on the static SSR-row-bind path, so a parent signal driving the prop from an empty array to a non-empty one (e.g. in `onMount`) never inserted rows into the child. The property-access branch now walks to the chain's root identifier and accepts it as prop-derived whether it resolves to the whole props object or to a destructured prop binding, through the same alias-hop chain as before.
- @barefootjs/shared@0.38.0

## 0.37.1

### Patch Changes

- 35208e3: Fix #2992: Go-template's cross-file type resolution no longer depends on file discovery/compile order. `GoTemplateAdapter.buildLocalTypeTables` previously populated its cross-file type registry only as a side effect of compiling the type's defining file, so a consumer resolved a borrowed type only when the definer had already compiled first — but `@barefootjs/vite`'s discovery pipeline sorts files alphabetically, not by import graph, so an unfavorably-named consumer (e.g. `App.tsx` importing from `Zebra.tsx`) silently fell back to `interface{}`/`nil`. A new `ensureCrossFileTypes` pre-pass resolves a not-yet-registered relative import by reading and analyzing the definer file directly (`resolveRelativeImportToFile`, newly exported from `@barefootjs/jsx`) before a consumer's own resolution runs, so resolution now depends only on the import existing on disk.
- b64dcd1: Fix #3009: a `ref` on an element inside a keyed `.map()` row's conditional branch now (re-)fires on every branch activation, not just once at row creation. `collectLoopChildRefs` previously descended straight through a nested reactive conditional and hoisted the ref to row level, where it only ran once per `mapArray` renderItem call — so a branch that started inactive, or that a row's key round-tripped away from and back to, never got its ref (re-)run. Branch-interior refs are now collected onto `LoopChildBranchSummary.refs` (mirroring `events`) and emitted inside that branch's own `insert()` bindEvents.
- @barefootjs/shared@0.37.1

## 0.37.0

### Patch Changes

- @barefootjs/shared@0.37.0

## 0.36.0

### Patch Changes

- 231688e: Tag every public export of the documented surfaces with `@since` / `@stability` / `@example` JSDoc tags (or `@internal`), the source of the new generated API reference (`docs/core/advanced/api-reference.md`, `scripts/generate-api-reference.ts`) — one linkable section per API with its example.
  
  The `beta` tier is scoped to what a component author actually writes, measured against authored call sites in `ui/` / `site/` / `integrations/`: `@barefootjs/client`'s `provideContext`, `forwardProps` and `unwrap` are compiler ABI (emitted from `@barefootjs/client/runtime`, zero authored imports) and are now `@internal`; `createRoot`, `createSelector` and `splitProps` are `alpha`; the three portal helpers `isSSRPortal`, `findSiblingSlot` and `cleanupPortalPlaceholder` are `beta`, since `createPortal` is unusable in an SSR app without the first and the other two have authored call sites in six `ui/` components and a docs page respectively. No export was added or removed.
  
  The reference also covers the two APIs an app calls itself on the browser-only `@barefootjs/client/runtime` entry — `render` (CSR) and `setupStreaming` — which are now tagged `beta`. They stay on that entry rather than moving to `@barefootjs/client`, whose root must remain safe to import from a server bundle.
  
  `@barefootjs/jsx` additionally exports the compiler's two directive spellings as constants (`USE_CLIENT_DIRECTIVE`, `CLIENT_EXPRESSION_DIRECTIVE`) from a new `directives.ts` that every detection site now reads instead of repeating the literal. Comments and docs only — no behavior change.
- ca16b1a: Fix a module-top-level `function` helper that calls another module-top-level helper (a "helper chain") silently emitting an empty CSR template seed (`${''}`) instead of being referenced by name — `computeInlinability`'s function loop now shares the same module/init scope fixpoint `compute-scope.ts` already used for emission placement, instead of an independent, overly conservative check.
- 07a5bc5: Fix a module-top-level `const name = (params) => expr` helper (arrow form) that closes over nothing but its own parameters silently emitting an empty CSR template seed (`${''}`) instead of being referenced by name — the equivalent `function name(params) { ... }` form already worked correctly.
- Updated dependencies [231688e]
  - @barefootjs/shared@0.36.0

## 0.35.8

### Patch Changes

- 8aaa3e1: Fixes #2924: a component prop whose value was (or contained) a bare — uncalled — reference to a local signal or memo getter (`<Display value={count} />`) compiled cleanly but threw a `ReferenceError` at runtime whenever the parent mounted fresh on the client (a new loop row, a portal, a conditionally-mounted subtree — any `createComponent(...)` call not going through SSR + hydration). Hydration of SSR-rendered markup was unaffected.
  
  Root cause: `csrSubstitute` (`packages/jsx/src/ir-to-client-js/csr-substitute.ts`) registers signal getters and memos only as call-kind substitution entries, matching the called form `count()`. A bare reference to the same name never matched that check, so it passed through untouched and leaked the source-level identifier straight into the module-scope `template` lambda, which has no closure over `initCounter`'s local `count`.
  
  Now a bare reference to a call-kind entry substitutes to a thunk over the same value the call form produces (`(() => (5))`) — the CSR-template mirror of the reference (Hono) adapter's own SSR shim for this shape (`const count = () => 5`). This also fixes a related silent-wrong-output case found while designing the repro: a local `const` object literal containing a getter (`const obj = { v: count }`) previously froze `{ v: undefined }` into its CSR-inlined value instead of resolving `count`.
- d2a2f74: Follow-up to #2924: a component prop whose value was a bare — uncalled — reference to a local signal SETTER (`<Display update={setCount} />`, any non-`on*`-prefixed prop name) hit the identical CSR-fresh-mount `ReferenceError` as the getter case, because `csrSubstitute` had no substitution entry for a signal's setter name at all.
  
  A bare setter reference now substitutes to the reference (Hono) adapter's own SSR noop shim (`() => {}`) — an `identifier`-kind entry, not `call`-kind: a setter is never itself invoked as a zero-arg accessor the way a getter is, so no thunk-wrapping is needed.
- 92a920c: Fixes #2986: a `'use client'` component calling a plain helper declared at module top level as `const name = (params) => { ... }` (arrow form) could crash two ways — a sync helper's inner declarations leaked into the component's init function with their parameter references unbound (`ReferenceError` at mount), and an async helper's inner `await` leaked into a non-async scope (esbuild parse failure at build time). The `function name(params) { ... }` declaration form was unaffected.
  
  Root cause: `analyzer.ts`'s module-level `visit()` walk descended into the body of a module-level arrow-valued `const`, collecting that body's own inner `const`/`function` declarations as if they were declarations of the file itself. `visitComponentBody` already had the guard that prevents exactly this; `visit` never did. Both walks now share one `isFunctionScope` predicate deciding when a nested declaration collector must stop.
- 2a8e0a5: Fixes #2985: a cross-file reactive factory that imports and calls `batch` from `@barefootjs/client` compiled clean, but the generated client module's `@barefootjs/client/runtime` import never included `batch` — a bare `batch(...)` call in the emitted bundle threw `ReferenceError: batch is not defined` at hydration.
  
  Root cause: `batch` was missing from `RUNTIME_IMPORT_CANDIDATES` (`ir-to-client-js/imports.ts`), the list `detectUsedImports` scans to decide which runtime helpers the generated client bundle needs to import — every other reactive primitive (`createSignal`, `onMount`, etc.) was already provisioned this way, `batch` alone was never added.
- @barefootjs/shared@0.35.8

## 0.35.7

### Patch Changes

- 0ec5d6c: Fixes #2940: a body-destructured prop's arrow-function default (`const { fmt = (v) => 'v' + v } = props`) now compiles to valid JS instead of a genuine `SyntaxError`.
  
  `collectConstant`'s body-destructure branch (`analyzer.ts`) built the local's `value` as a bare `props.fmt ?? (v) => 'v' + v` — `??`'s right operand may not be a bare arrow function without parens. This string was spliced verbatim into the client-JS init body and the Hono SSR component alike, so both were broken, and two downstream passes (`rewriteDestructuredPropReads`, `pruneUnusedPropExtractions`) silently skipped themselves because the generated code no longer parsed.
  
  The fix routes the analyzer's `value`-building through the same `??`-operand-parenthesizing decision `propReadFallback` already applied to every other live prop read (`props-binding.ts`'s new `coalesceDefaultText`), so an arrow/function-expression default is wrapped in parens everywhere it's spliced after `??`, matching what the parameter-destructured sibling form already did.
- c0ce754: Fixes #2960: a ternary conditional whose one arm is a single element and whose other arm is a multi-root JSX fragment now compiles correctly even when the fragment's roots share the SAME tag name (e.g. `cond ? <div>...</div> : (<><div id="before">...</div><div id="after">...</div></>)`).
  
  `addCondAttrToTemplate`'s `isSingleRootElement` helper decided "single root" by checking whether the branch's HTML string ended with a closing tag of the root's own tag name — a check that a second, unrelated sibling of the same tag name satisfies just as well as a genuine single root's own closing tag. Misclassified this way, the multi-root branch got `bf-c="<id>"` stamped onto only its first element instead of being comment-wrapped, which routed the client runtime's branch swap (`insert()`) through `updateElementConditional`'s `fragment.firstChild`-only path and silently dropped every sibling after the first on a live toggle.
  
  `isSingleRootElement` now walks top-level tags tracking nesting depth instead of that lexical shortcut, while keeping the same entry/exit guards as before so a shape the `bf-c` splice can't stamp (a self-closing root, a hyphenated custom-element tag) still falls through to comment-wrap exactly as it did previously.
- @barefootjs/shared@0.35.7

## 0.35.6

### Patch Changes

- 5c551d6: BF044 (signal/memo getter passed without calling it) no longer refuses a bare getter passed directly to a component prop (`<Foo x={val} />`) — it now compiles, matching the already-legal object-literal-wrapped form (`<Foo x={{ val }} />`). Both forms are this codebase's deliberate Context-Provider idiom: the child owns *when* to call the accessor, so it can subscribe reactively at its own read site instead of the value being frozen at the parent's render time (measured: 66 real-world uses of this idiom, none a forgotten `()`). The diagnostic's entire check — top-level included, not just its nested-descent walk — is now gated on whether the position is genuinely RENDERED (a DOM attribute, a JSX text child), which a component prop never is (#2760).
- e8cf360: Fixes #2943: a BODY-destructured prop's default (`function Foo(props: Props) { const { label = 'none' } = props; ... }`, renamed or not) now renders correctly on SSR across every backend, matching the parameter-destructured form (`function Foo({ label = 'none' })`). Previously `extractPropsFromTypeMembers` built `propsParams` purely from the TYPE annotation, with no notion of a body destructure's own default — every template-based adapter's presence-guard classification (`collectNullableOptionalProps` and its per-language equivalents) treated the prop as defaultless and OMITTED the attribute entirely when the caller didn't pass it, instead of falling back to the default the way Hono's real JS destructuring naturally does. A RENAMED default (`const { label: text = 'none' } = props`) was worse: it had no `propsParams` entry at all, so Jinja/Xslate/ERB/Blade/Twig/Rust read an undefined template variable unconditionally, Mojolicious fataled under Perl strict mode, and Go's Input struct had no field mapping for it — a `go run` compile error, not a soft divergence.
  
  Fixed at the source: the analyzer now overlays a body-destructure default directly onto `ir.metadata.propsParams` (an unrenamed default overlays the existing type-member entry; a renamed one ADDS a second entry carrying `sourceName`, so the original un-renamed prop stays correctly classified too) — the same shared `ParamInfo` every consumer (each adapter's SSR classification, `extractSsrDefaults`'s stash seed, the CSR-fresh-mount `template:` lambda) already reads for a parameter-destructured default. A previous, narrower workaround in `jsx-to-ir.ts` (`_destructuredPropInfoByName`'s overlay, added for #2934) is removed as redundant now that the default lives on `propsParams` itself.
  
  Two adapter-specific fixes were needed for the renamed+default shape: Hono's hydration-payload serialization now reads `props[sourceName ?? name]` instead of `props[name]` (a renamed synthesized entry has no real property under its local name), and Go's generated Input struct de-duplicates fields that share a caller-facing name, with an `interface{}`-safe fallback extraction for the case where the SAME underlying prop is also read bare elsewhere in the same component (which independently flips that field to a nillable `interface{}` type).
  
  Graduates the `body-destructured-props-live` fixture on all 8 non-Hono adapters (their `renderDivergences` pins are removed) and adds `body-destructured-prop-default-renamed`, a new fixture covering the renamed+default shape across all 9 adapters.
- eb42b3d: Fixes #2934: a pure single-prop passthrough local in a bare-props-form `"use client"` component (`function Foo(props) { const { value } = props; ... }`, or the equivalent `const value = props.value`) now reads live everywhere — plain text, `createMemo`/`createEffect` bodies, event handlers, `.map()` row bodies, and reactive attributes — the same way `props.value` and a parameter-destructured `{ value }` already did. The previous "Prop Boundary Contract" pass (#2932) fixed the parameter-destructured form only; the body form still captured its value once at the destructuring statement and never saw later updates from the parent.
  
  Two call sites needed the fix: the compiled `init*` body's live-read rewrite (`rewriteDestructuredPropReads`'s new `rewriteBodyAliasReads` branch, `props-binding.ts`'s `resolveBodyPropAliases`) and, separately, the CSR-fresh-mount `template:` lambda (`jsx-to-ir.ts`'s `rewriteBarePropRefs`), which previously dropped a body alias's destructure DEFAULT entirely on a CSR-only mount (e.g. a new loop row, a portal) since it read the value from a type-member `ParamInfo` that carries no default of its own — now overlaid from the same `resolveBodyPropAliases` resolution.
  
  A local that does its own computation (`const doubled = value * 2`) or is reassigned (`let`) is unaffected and stays an ordinary once-evaluated local, same as before. `children` keeps its one-time captured extraction (reading it live would re-invoke the child-instantiating getter on every access).
  
  This also fixes two real, previously-shipped reactivity gaps surfaced by the fix: `AccordionTrigger`'s `className` and `DropdownMenuSubTrigger`'s `disabled`-derived attributes (`aria-disabled`, `tabindex`, class list) were captured at mount and never updated when the parent changed those props — both now track live.
- 0852a93: Fixes `stopPropagation()` called inside a `.map()` row's event handler not stopping a sibling handler the row's static container itself carries for the same event (#2930). `.map()` rows compile via event delegation — a single `addEventListener` on the loop's container resolves `event.target` back to the row — so when the container ALSO carries its own directly-authored handler for the same event, both used to become separate `addEventListener` calls on the identical DOM node, and native `stopPropagation()` cannot stop another listener already registered on the same node (only bubbling to other nodes). The container's own handler is now folded into the delegated listener and only fires when the event's `cancelBubble` flag is still false after the row dispatch runs, matching the DOM bubbling semantics the JSX nesting visually suggests.
- 0e30eb3: Fixes #2946: a `'use client'` component that declares a static array at MODULE scope and `.map()`s it directly — no `createSignal` wrapper in between — now renders its rows correctly on every adapter. Previously ERB, Jinja, Twig, Blade, Xslate, Rust (minijinja), and Mojolicious silently rendered the loop body empty, and Go template raised an execution-time `can't evaluate field ... in type ...Props` error; only Hono (the reference adapter) rendered correctly.
  
  Root cause: `resolveStaticLoopSource` (`packages/jsx/src/static-literal.ts`) — the one shared resolver every adapter's `renderLoop` consults to inline a `.map()` loop's array source as a native literal — deliberately excluded module-scope consts, on the theory that a separate seeding path (`ssr-defaults.ts` / Go's `convertInitialValue`) already handled them. That path only ever sees a module const through a `createSignal(...)` argument, never a bare `.map()` with no signal in between, so a directly-mapped module array was left completely unresolved.
  
  Fixed at the source: `resolveStaticLoopSource` now resolves a bare identifier bound to a local const's static initializer regardless of whether it's declared at module or function scope — the only remaining exclusions are a name shadowed by the enclosing loop scope, a non-literal (runtime-computed) initializer, and a const flagged `mutatedAfterDeclaration` (#2910 — its initializer would otherwise bake a stale snapshot). Each adapter's own "unresolvable local const" BF101 diagnostic is widened the same way, so a module-scope const computed via a function call (e.g. `const items = buildItems()`) now refuses loudly and uniformly instead of only being caught when declared inside the component.
  
  Adds `module-const-loop-source` (plain-element loop body) and `module-const-loop-source-child-component` (child-component loop body, exercising Go's per-item bake path) as new passing fixtures across all 9 adapters, plus `module-const-loop-source-computed` (BF101-pinned on the 8 non-Hono adapters) with its `/* @client */` escape twin `module-const-loop-source-computed-client`.
- 07dd6b1: Tightens the boundary between a prop as **data** (must survive the SSR → JSON → CSR hydration round trip) and a prop as a **live binding** (a call-through reference resolved lazily at its own read site), across a four-part design pass:
  
  - BF044 no longer refuses a signal/memo getter passed bare to a component prop (`<Foo x={val} />`) — it already allowed the object-literal-wrapped form (`<Foo x={{ val }} />`), and both are this codebase's deliberate context-provider idiom: the child decides *when* to call the accessor, so it can subscribe at its own read site instead of the value freezing at the parent's render time.
  - A destructured `"use client"` prop (`function Foo({ count })`) now reads live, matching the reactivity that props-object mode (`props.count`) already had. Previously the two syntactically equivalent forms diverged silently: destructuring captured the value once at mount and never saw later updates from the parent.
  - A function-typed prop a component calls itself (not merely forwards to a child) is now rejected with a pinned, actionable error instead of silently hydrating against `undefined`. JSON can't carry a function, so `bf-p` serialization always dropped it — this makes that boundary loud exactly where dropping it would break the mount, and only there; a pure pass-through function prop keeps working unchanged.
  - Elision of a prop across a component boundary (a parent skipping serialization of a prop it only forwards to a child that never reads it) was measured, not built: real corpus census plus a per-prop cost benchmark showed the residual case is already covered by existing elision (only-used props are serialized; children never serialize at all) and not worth the cross-adapter surface it would add. See `spec/compiler.md`'s "Cross-component prop elision" section and the benchmark script it links for the numbers and the reasoning.
- @barefootjs/shared@0.35.6

## 0.35.5

### Patch Changes

- 03bfbea: Fixed two silent rendering failures (#2910) that combine in `@barefootjs/chart`'s `LineChart`/`Line` whenever their series/config are built dynamically instead of as static JSX/object literals:
  
  - A `.map()`-produced child component nested two component-levels below a comment-scoped wrapper (e.g. `<ChartContainer><LineChart>{series.map(s => <Line .../>)}</LineChart></ChartContainer>`) never initialised on hydration — its parent's own `__scopeId` resolved against the wrong scope, so every `[bf-h="…"]` child lookup matched nothing. Fixed by a new `ownScopeId` runtime helper that reads the comment-scope registry instead of the proxy element's own `bf-s` attribute.
  - A `const` mutated in place after its declaration (`const config = {}; for (const s of series) config[s.key] = {...}`) was re-inlined by its stale pre-mutation initializer text wherever referenced as a component prop, silently dropping the mutation. The analyzer now flags such bindings so every inlining consumer falls back to a live reference instead.
- @barefootjs/shared@0.35.5

## 0.35.4

### Patch Changes

- 056ef3c: Fix #2903: `bf debug graph` reported `(no tracked deps)` for a `props.value` read the IR itself marks reactive. Prop reads (`props.x`, destructured props, and props captured by a prop-derived local const) now appear in each DOM binding's `deps` alongside signals and memos, the graph gains a `props` node list (also in `--json`) with `dependency graph` edges, and `bf debug why-update` / `bf debug trace` accept a prop name.
- fd9c06d: Fix #2897: a reactive conditional (`{cond ? A : B}`) inside a static (non-signal) array's `.map()` row — either the row's own content or a depth-1 nested loop's row — never wired up reactively on the client. Neither the static `forEach` bake nor the `inner-loop-nested` clone-and-wire architecture (#2798) has any conditional-handling machinery, so the branch silently froze at its SSR-time value and never updated again. The client-side loop-routing decision now falls through to the plain/composite dynamic path (the same machinery a signal-backed array already uses correctly for this shape) whenever a conditional is present anywhere in the row tree; a row with only ref/reactive-text/reactive-attr bindings and no conditional keeps taking the static fast path unchanged.
  
  Follow-up fix: narrow that escalation to conditions that can actually change after first render. `classifyReactivity` reports any loop-param-referencing condition (e.g. `item.key === 'messages'`) the same way it reports a signal read — array static-ness plays no part in that classification, by design — so the escalation above was firing for a static array's row conditional even when the condition read only the (for a static array, fixed-forever) loop item, regardless of whether the branches were a bare element or a child component. That over-escalation moved such rows onto the composite `insert()` path unnecessarily, which double-mounted a child-component branch on hydration. The escalation now checks a new `reactiveBeyondLoopScope` flag — computed independently of `classifyReactivity`'s loop-param-first precedence — so only a condition that itself reads a signal/memo/prop/preamble-reactive local escalates; an item/index-only condition stays on the static path, exactly as bakeable as it always was.
- @barefootjs/shared@0.35.4

## 0.35.3

### Patch Changes

- 8b214df: Fix #2856: `replaceBranchLocalRefs` (the #1425 branch-local-in-attr/reactive-expression substitution machinery in `jsx-to-ir.ts`) used a regex-based text scanner (`replaceInExprContexts`) with no notion of AST position. Substituting a branch-local referenced via object-literal shorthand (`{ local }`, simultaneously the key and the value) wrapped the substitution in parens and silently dropped the key, emitting invalid JS like `{ (_p.tag) }` — a syntax error that could break the whole client bundle's parse at hydrate time, with no compile-time diagnostic.
  
  `replaceBranchLocalRefs` now tries a new AST-based, scope-aware `rewriteScopedValueRefs` (`prop-rewrite.ts`, generalized from the existing `applyScopedPropRefRewrite` used for destructured-prop rewriting) first, falling back to the legacy regex scanner only when the text doesn't parse as an expression or statement list. This also fixes an unrelated pre-existing gap for the same reason: a branch-local referenced inside a template-literal interpolation hole (`` `label:${local}` ``) used to be skipped entirely (the regex scanner treats a whole template literal as one opaque token) — it now resolves correctly there too.
- 0233c2f: Fix #2798: a static (non-signal) array's nested `.map()` over PLAIN ELEMENTS (not child components) inside a static outer row wired up nothing at all — no `ref` invocation, no reactive text or attribute effect — even though the outer row's own bindings, and a depth-N CHILD COMPONENT inner loop, were already faithfully wired. `buildStaticArrayChildInitsPlan`'s `elem.innerLoops` pass only ever ran for a matching nested child component (`innerComps.length === 0` skipped the loop entirely), so a plain-element inner loop's row stayed frozen at its SSR-baked value. The same `inner-loop-nested` double-`forEach` shape now also wires the inner loop's own reactive attrs/texts/refs, scoped to depth-1 nesting under a plain-element-rooted outer item (deeper nesting remains a documented known limitation — `NestedLoop` has no parent link to thread a second offset through).
- @barefootjs/shared@0.35.3

## 0.35.2

### Patch Changes

- @barefootjs/shared@0.35.2

## 0.35.1

### Patch Changes

- a8f6145: Fix eager reactive-attribute writes rewriting the DOM unconditionally on every `createEffect` rerun, regardless of which binding in that effect actually changed. This mattered most for a keyed `.map()` row's fused row effect, where a sibling binding's legitimate change reran the whole effect and rewrote every attribute in it — including one wrapped in `untrack()`, which only suppresses dependency registration, not re-execution of the surrounding effect. Every eager reactive-attribute write is now guarded against its previous value (`Object.is`), matching the guard the lazy row graph already had.
- 336fbd0: Fix #2868: a reactive conditional branch (`{cond ? <A/> : <B/>}`) inside a keyed `.map()` row could corrupt its own re-render `template()` HTML when a branch's root tag name collided with the enclosing loop's item/index parameter name (e.g. `<i>` became `<i()>` when the loop declared `.map((item, i) => ...)`). The corruption came from re-wrapping the branch's already-assembled HTML string with a word-boundary regex meant to turn a bare loop-param/index reference into an accessor call — that regex can't tell a real identifier reference apart from a tag name spelled the same way, since `<`/`>` are non-word characters.
  
  Every loop-param-wrapped HTML string is now rendered against the full loop-param chain structurally, at IR-render time (`irToHtmlTemplate`'s `loopParams`), instead of being wrapped a second time afterward: removed the post-hoc `wrapLoopParamAsAccessor` calls over branch-arm HTML in `build-reactive-effects.ts`, `build-loop-child-arm.ts`, and `build-lazy-row.ts`. `collectLoopChildConditionals` now accepts the full ancestor loop-param chain (not just the immediate loop's own), fixing an adjacent gap where a conditional inside an inner `.map()` couldn't reference an *outer* loop's item/index in its branch HTML at all. The plain-row eager template (`build-plain-row.ts`) gets the same treatment via a new `templateIndexed` field — a second structured render with the index wrapped, computed alongside the existing item-only `template` — replacing its own post-hoc `wrapIndexParamAsAccessor(loop.template, ...)` call.
  
  Follow-up fix (found by the real `site/ui` `DashboardBuilderDemo` component's e2e suite, not by any fixture in this PR): removing the post-hoc regex pass over branch-arm HTML also removed a pass that had been accidentally fixing a separate, pre-existing gap — `irToHtmlTemplate`'s `case 'component':` branch never wrapped a child component's prop expressions through `wrapExpr`/`loopParams` at all. A child component rendered inside a reactive conditional branch, with a prop reading the row's own loop item or index (e.g. `{item.active ? <Badge text={item.label} /> : null}`), emitted a `renderChild(...)` call reading the bare loop param instead of its live accessor, so the prop froze at its value from row-creation time. Fixed by wrapping that expression the same way every other JS-expression position in `irToHtmlTemplate` already does.
- ec7205f: Fix #2861: a `.map()` row's text/attribute/conditional binding that reads only the loop's index parameter — with no signal, memo, prop, or function call anywhere in the expression (e.g. bare `{i}`, `class={i % 2 === 0 ? 'even' : 'odd'}`) — was compiled as static and never got a `createEffect`, so it went stale after a keyed reorder even though `mapArray`/`mapArrayLazy` already re-run row callbacks with the row's current index on every reorder (fixed for signal-and-index-mixed expressions by #2859/#2860). `classifyReactivity` now recognizes an index-only expression as its own reactivity source (`loop-index`) so it gets a patchable slot like any other reactive binding; the existing eager/lazy row-update machinery already knew how to keep an index-driven slot current and needed no changes.
  
  Also fixes the same staleness for a nested loop's binding that reads an **ancestor** loop's own index (not its own) — `collectInnerLoops` now threads a stacked `BindingScope` through arbitrary nesting depth instead of only seeing the immediate parent, and the composite-loop/conditional-branch-arm plan and stringify layers thread the ancestor index through the second, separate component-prop/event-handler wrap pass so it is wrapped consistently with text/attribute bindings.
- d155ffb: Fix #2867/#2830: `shouldAutoDeferReactiveBrand` (the auto-defer check for a brand-package reactive read in a JSX conditional or attribute, #1638) used to stringify its whole candidate expression to regex-test it for a native signal/memo call. For a `.map()` loop or a ternary/`&&` with JSX arms, that expression is JSX-bearing — whenever the TypeChecker was active and resolved a `Reactive<T>` brand anywhere in the expression, this tripped the compiler's `getJS()` trust-boundary assertion (armed by the `map-body-no-silent-divergence.test.ts` harness) with an uncaught exception instead of a normal compile. This reproduced deterministically whenever `@barefootjs/client`'s `dist` was built and the checker resolved the brand — which looked like an environment-dependent flake (#2867) rather than the actual compiler bug it was (also reported separately as #2830).
  
  Fixed two things: `jsx-to-ir.ts`'s `transformExpressionInner` now checks `ir.type === 'conditional'` before calling `shouldAutoDeferReactiveBrand` at all (it only matters for conditionals; calling it for every `.map()`/element/component was both wasted checker work and the trigger for the crash), and `shouldAutoDeferReactiveBrand` itself now reads only the brand-carrying leaf node(s) of the expression (via a new `collectReactiveBrandLeaves` in `reactivity-checker.ts`) instead of the whole expression, so it's safe even for a genuinely JSX-bearing conditional. Also tightened the `getJS()` trust-boundary assertion's gate (`analyzer-context.ts`) to ignore `warning`-severity diagnostics (e.g. BF043 props-destructuring) so it isn't silently disarmed by them — only an `error`-severity diagnostic does that, as intended.
- 7e4eb5a: Fix #2865: a nested `.map()` — one lexically inside an outer `.map()`'s JSX body, under a dynamic (composite) outer loop — used to be classified "reactive" or "static" purely by checking whether its array textually referenced the outer loop's item. Anything else the inner array (or a text/attr/conditional inside its rows) depended on — a component signal, a memo, a prop, an imported function call, a `.map()`-callback preamble local, a destructured outer param, an outer-index-derived array — fell through to a hydration-only `forEach` that never wired a single `createEffect` and never re-ran, silently freezing that content forever after the initial render. A destructured outer param made it worse: the static path skipped the destructure-unwrap statement entirely, so the emitted `forEach` could reference a bare identifier that was never declared in scope.
  
  Every nested loop now gets the full reactive `mapArray` emission unconditionally — the same fix already applied to the analogous inner-loop-inside-a-conditional-branch path. A `mapArray` over a genuinely non-reactive array simply subscribes to nothing and runs once, a strict superset of what the deleted static path did, so this costs nothing for the truly-static case while fixing every shape that was silently frozen before.
- cbc3acd: Fix a `.map()` callback preamble local (e.g. `const cls = row.done ? 'a' : 'b'`) going stale inside a loop row's branch conditional: a reactive attribute reading the local, or a nested conditional's own condition reading it, used to freeze at whatever value the local had on the row's last full render instead of refreshing on a same-key data update — silently diverging from a sibling binding that read the underlying data directly. Both are now fixed by re-running the row's preamble inside the branch's own effect / condition getter, matching how this was already handled everywhere else (`emitAttrSlotsGranular`, `emitConsolidatedRowEffect`, the outer conditional's own condition getter).
- @barefootjs/shared@0.35.1

## 0.35.0

### Minor Changes

- aadbc5c: Escape-by-default for client-JS HTML template holes (#2795). Whether a `${...}` hole in a compiled client template was escaped used to be an opt-in each builder remembered on its own — the `escapeInClientTemplate` IR flag, a pre-baked `escapeText(...)` string inside `templateExpr`, the `escapeLeafTextExpressions` rewrite pass, and a hand-written `escapeText` in `buildPreambleRegionPlans` — and a forgotten opt-in shipped raw text twice (#1694; #2765/#2792, the same miss in two builders). All four mechanisms are deleted. New `ir-to-client-js/safe-html.ts` introduces a compile-time nominal brand, `SafeHtml`, on JS expression strings that evaluate to already-safe HTML; `interp()` is the only way to write a hole and accepts `SafeHtml` only, so a builder holding a plain string cannot splice it. Named producers brand each known-safe construction at its source (`escapedText`, `branchSlotValue`, `childrenMarkup`, `joinedMarkup`, `renderChildCall`, `conditionalMarkup`, `mappedRowsMarkup`, `dangerousInnerHtml`), and one door, `spliceChildValue`, decides the producer for every child-position expression in all five builders — its last arm is `escapeText`, and no arm returns the input unwrapped. `markupSlotIdsOf()` (`markup-slots.ts`) replaces three copies of the initial-render markup-slot derivation and shares its writer-kind constant with `emit-reactive.ts`. The migration also closes a previously unreported member of the family: a module-scope string constant in text position (`const LABEL = 'a<b'; <div>{LABEL}</div>`) was constant-inlined into the bare-splice fallthrough unescaped. Emitted bytes change only for flatMap/preamble leaves (`escapeText((x))` → `escapeText(x)`) and the init-only-ref placeholder in a slotted position (`${escapeText('')}` → `${''}`). Backstopped by `client-template-escape-soundness.test.ts`: a TS-AST sound-or-loud ratchet over emitted templates with an empty, shrink-only hole set, pinning #1694, #2765/#2792 and the inlined-constant shape; it subsumes and replaces `text-slot-escaping.test.ts`.
  
  Two follow-up fixes landed in the same PR: `itemAnchorTemplate`'s `<!--bf-loop-i:KEY-->` anchor comment (whole-item conditional loops, #1665) spliced its key raw, so a key containing `-->` could close the comment early — standard HTML escaping doesn't help inside a comment, so `@barefootjs/client` gains a new `escapeCommentText` export that neutralizes `-` instead. And `spliceChildValue`'s arm order (`joinArrayChild` now checked before the branch-slot context) was corrected for an element-array child inside a conditional branch, pinned by a new `safe-html-splice-door.test.ts`.

### Patch Changes

- b1cfe57: Fix #2813: a `.map()` loop whose source is a local `const` alias of a signal getter (`const items__alias = items`) now renders correctly on every adapter, not just Hono. `ssr-defaults.ts` seeds the template stash under the alias name too (reusing `resolveGetterAliases`, the alias-hop walker #2778 introduced), and the Go adapter's `rootFieldRef` resolves a bare identifier/call through the same alias map before capitalizing it into a struct field.
- 9a794f9: Fix #2788: a bare-props-form component (`function Foo(props: Props)`) whose body destructures a prop under a different local name (`const { children: kids } = props`) now reaches SSR correctly on Mojolicious and Go instead of dying/failing template execution. Added `resolveBodyDestructuredPropAliases` (`props-binding.ts`), which recognizes the analyzer's `props.<key>` member-read shape for such a destructure and seeds/routes the local name alongside the caller-facing key.
- 0bdee87: Fix #2758: a controlled `<select value={signal()}>` whose value matches no `<option>` now SSRs an explicit "nothing selected" state instead of the browser's implicit first-option default. `lowerFormControlValueSsr` injects a hidden, disabled placeholder `<option value="">` whenever a single-selection `<select>`'s options are statically enumerable, with `selected` computed as the negation of every real option's match condition — so the initial paint agrees with hydration's `select.value = ...` assignment (which already yielded `selectedIndex = -1` for an out-of-range value), instead of visibly flipping from the first option to nothing the moment hydration runs. `multiple` / `size > 1` selects and `.map()`-rendered option lists are unaffected.
- 30195aa: Fix #2859: a keyed `.map()` row's index-derived output (text/attribute/class bindings, and a direct — non-delegated — event handler on a nested/composite loop row) went stale after a same-key reorder, staying pinned to whatever index the row was first created at instead of following its current position. `mapArray`/`mapArrayAnchored` now hand `renderItem` an index ACCESSOR (mirroring the existing item accessor) and push each row's current position through it on every same-key reconcile, and the compiler's `wrapLoopParamAsAccessor` rewrites a `.map()` callback's index parameter into a call through that accessor everywhere it already rewrites the item parameter (reactive attrs/texts, preamble, refs, component props, and direct event listeners) — so a row surviving a reorder reads its live position instead of a number frozen at row creation. The top-level delegated click dispatcher (`build-event-delegation.ts`, #2189/#2191) already re-derives the index at click time and is unaffected. Static (non-keyed) `.map()`-to-`forEach` loops are also unaffected.
  
  Follow-on widening: the lazy row graph (`mapArrayLazy`, `spec/slot-unification.md` §9) no longer refuses a loop solely because a reactive binding, row conditional, or `.map()` callback preamble references the loop's index parameter. A row's current position is now tracked on `entry.index` the same way its item is tracked on `entry.item`, and the compiler classifies an index-referencing binding as item-driven, so it lands in `applyItem`; the runtime also calls `applyItem` on a pure reorder (no item change) for a plan marked `indexDriven`. This shrinks the eager `mapArray` runtime's footprint to the cases it structurally still needs — a row that owns an imperative ref, a child component, an inner loop, or a multi-root fragment — without touching those. Also extracts the duplicated "wrap item → decide lazy → wrap index" sequence from `build-loop.ts`/`build-branch-loop.ts` into one shared `buildPlainRowCore` helper (`control-flow/plan/build-plain-row.ts`), and fixes a latent gap the duplication had left: a `ref` callback closing over the loop index at the top-level plain-loop call site wasn't wrapped into a live accessor call, unlike its branch-loop counterpart.
  
  A reactive expression whose ENTIRE dependency is the loop's own index (no item, no signal — e.g. bare `{i}` or `class={i % 2 === 0 ? 'a' : 'b'}`) is unaffected by either change: it still isn't classified as reactive at all in either the eager or lazy path, a separate pre-existing gap tracked in #2861.
- fe526d0: Fix #2828: `collectAstPropRefs` now discovers a destructured prop referenced only via object-literal shorthand (`{ page }`), not just an explicit `key: value` pair. Previously the shorthand form was skipped entirely during discovery, so `rewriteBarePropRefs` found zero prop references and never rewrote the expression — e.g. a reactive `queryHref(base, { tag, page })` attribute spliced the bare shorthand names into the hydrate template lambda's module scope, a `ReferenceError` at hydrate time.
- 131cc63: Fix #2848: new `trackPosition(update)` runtime helper anchors a floating element while it is open — it runs `update` now, on every capture-phase `scroll` and on `resize`, and its dispose re-runs `update` once, synchronously, before detaching. `scroll` events are coalesced per rendering frame and report the scroll position current at dispatch time, so a programmatic scroll that landed in the same frame as the close (a `focus()` on an offscreen item, a `scrollIntoView()`) never reached the listener and the closed element kept a position from one scroll earlier; the closing overlay's inline position now depends only on the geometry at close time. Six site/ui overlays that positioned themselves from `getBoundingClientRect()` with their own copy of the scroll/resize wiring (`combobox`, `dropdown-menu`, `hover-card`, `menubar`, `navigation-menu`, `popover`) now share this one implementation. (`select` has the identical pattern and would benefit the same way, but fixing it fully also surfaces a second, unrelated nondeterminism tracked separately in #2745 — left untouched here so as not to override that issue's own disposition.) The compiler recognises `trackPosition` as a browser-only `@barefootjs/client` API (so importing it requires `'use client'`, like `createPortal`), and the Hono SSR shim returns a no-op dispose.
- @barefootjs/shared@0.35.0

## 0.34.0

### Minor Changes

- 5761d58: Fix #2843: a registered lowering call (`queryHref`, `formatDate`, or any userland `LoweringPlugin`) reached through a NESTED value position — a ternary branch, a template-literal interpolation, an array-literal element, an object-literal property value — is now recognized everywhere a `ParsedExpr` tree is walked, not only when the adapter's own top-level `convertExpressionTo*` entry point is asked to lower the call directly. The registry consultation moved into shared core code: `checkSupport`/`isSupported`/`isSupportedValue` (`expression-parser.ts`) now accept an optional `loweringMatchers` option so the support gate itself recognizes a registered call's shape instead of refusing its arguments (e.g. `queryHref`'s object-literal params) with BF101; and `emitParsedExpr`'s shared `call` case (`adapters/parsed-expr-emitter.ts`) now tries a new optional `lowering` seam on `ParsedExprEmitter` before falling to the adapter's own `call()` method. New public exports: `LoweringEmitter` (the seam's interface) and `loweringNodeChildren` (walks a `LoweringNode`'s child expressions, used by the support gate to recurse into a matched call's arguments).

### Patch Changes

- @barefootjs/shared@0.34.0

## 0.33.6

### Patch Changes

- 43fc359: Fix #2833: a stateful keyed-loop row root rendered via the static-array `single-comp` init path never wired up on a pure CSR mount (no existing SSR markup to hydrate against). `renderChild()` only stamped `(bf-h, bf-m)` slot-identity attributes on a slotted child that DERIVES its scope from the parent slot — a loop item root deliberately does not derive its scope (it owns its own per-row identity, matching Hono), so the CSR template emitters dropped its slot argument entirely, leaving it with no `(bf-h, bf-m)` at all. The static init's `qsaChildScopes` selector, which matches on `(bf-h, bf-m)`, then never found the row, so `initChild` never ran — the row's own signals and event listeners never wired up.
  
  `renderChild` now takes a `loopItemRoot` parameter (#2833): a loop item root still gets `(bf-h, bf-m)` slot identity, matching Hono's `__bfParent`/`__bfMount` stamping, but keeps deriving its own independent scope id rather than the parent's. The two CSR template emit sites now share one decision point, `renderChildScopeArgs` (`packages/jsx/src/adapters/child-scope.ts`), so they can't drift the way `derivesScopeFromSlot` itself once did (#2444). A static loop's materialize `forEach` (which runs during `init`, after the parent's own template evaluation and its ambient parent-scope id have already unwound) now re-establishes that id via a new `withParentScope()` runtime helper for the duration of the row's template evaluation, so its `bf-h` matches the same `__scopeId` the static init's own selector interpolates.
- 33a195f: Fix #2724: a bare `const x = y` alias hop between a prop and a keyed `.map()` of a child component (`const toggleItems__alias = toggleItems; toggleItems__alias.map(...)`) made the loop's array look, to `isArrayExprDirectPropRef` (jsx-to-ir.ts), like a local constant with no prop/signal origin. The loop was then misclassified `isStaticArray: true` and compiled to the static `qsaChildScopes`-based init path instead of `mapArray`. That static path's `renderChild()` calls carry no `bf-h`/`bf-m` scope-relationship attributes on a pure CSR mount (no existing SSR markup to hydrate against), so the row's child component never got `initChild`ed — its own signals and event listeners never wired up on the CSR-mount leg, even though hydration worked correctly.
  
  `isArrayExprDirectPropRef` now resolves a bare-identifier array expression through its alias-hop chain via the existing shared `resolveAliasOrigin` walker (`props-binding.ts`, already used for the rest/props-spread alias case), recognizing each hop as a direct prop binding either by name or by a `<propsObjName>.<key>` member access read off the constant's structured shape. Kept structural rather than switching to a regex-based check, since the same boolean also feeds `IRLoop.isPropDerivedArray`, which the Go adapter reads to decide whether a nested component's field is literally the loop's prop-sourced data.
  
  Found by the #2481 mutation sweep's `alias-props` mutation against the `toggle-shared` shared fixture.
- d32e897: Fix #2835: for a whole, non-destructured `(props: Props)` parameter, `isArrayExprDirectPropRef`'s same-name terminal check (`isDirectPropBindingName`, jsx-to-ir.ts) read `ctx.patterns.props`, which includes every one of `Props`'s type-member names regardless of whether that name is bound to anything in the current component. An unrelated module or local identifier that happened to share a name with a `Props` member (e.g. a module `const base = [...]` alongside `type Props = { base: T[] }`) was misclassified prop-derived by that name collision alone — reproduces with zero aliasing involved, and pre-dates #2724.
  
  `isDirectPropBindingName` now checks a new `ctx.boundPropNames` set (`boundPropLocalNames`, `props-binding.ts`) — the names the props parameter actually binds locally, empty for a whole `(props: Props)` parameter since its `propsParams` there are type-member names, not bindings. `ctx.patterns.props` itself is unchanged: it stays the wider set `isPropsReference`'s regex matching needs for `props.<key>` detection.
- @barefootjs/shared@0.33.6

## 0.33.5

### Patch Changes

- 7b678a5: Fix #2777: a client component referenced under an import alias (`import { Foo as Bar } from './Foo'`, `<Bar/>`) compiled with no diagnostics, but the parent's emitted client JS registered/initialized/rendered the child under the caller-LOCAL alias (`initChild('Bar', ...)`, `renderChild('Bar', ...)`, `@bf-child:Bar`), while the child's own module always self-registers under its DECLARED/exported name (`hydrate('Foo', ...)`). The runtime registry is keyed by string name, so the lookup missed and the child's hydration (`onMount`, event wiring, everything) silently never ran.
  
  `component-scope.ts` (the existing single door every `initChild`/`renderChild`/`createComponent`/`upsertChild` call already resolves its registry key through) now also resolves an import alias back to the declared name, built from the parsed import metadata the analyzer already collects (`ir.metadata.imports`' `{ name, alias }` — no analyzer change needed). An aliased import takes priority over the existing non-exported-sibling disambiguation, so an aliased reference can never be mistaken for a same-file private sibling of the same declared name.
  
  Adds the shared-corpus fixture `aliased-import-child-component` and discovers a **second**, previously-masked bug it exposed: the `adapter-hono` test-render harness inlines a `components:` child by literal source splice and unconditionally dropped its import line, which is only safe when the local binding equals the declared name — an aliased import left the local name (`AliasedLabel`) undeclared, throwing `ReferenceError` even though the compiler's own output was already correct. Fixed alongside (`test-render.ts`'s `aliasDeclarationsFor`).
  
  Also files #2822 (a separate `known-limitation` issue) for the equivalent bug on every DSL (non-JSX-runtime) adapter's SSR side — confirmed failing at runtime on ERB, Jinja, Mojolicious, Twig, Blade, Xslate, and minijinja, each pinned in its own `render-divergences.ts` — since each of those emits a cross-template/partial call built from the same caller-local alias rather than the declared name, independent of this PR's client-JS fix.
- 651659a: Fix #2822: on every DSL (non-JSX-runtime) adapter, a client component referenced under an import alias (`import { Foo as Bar } from './Foo'`, `<Bar/>`) compiled with no diagnostics, but the SSR cross-template/partial call was built from the caller-LOCAL alias name (`Bar`) instead of the child's own DECLARED/exported name (`Foo`, what the child's own module registers its template under). This broke the call at runtime — confirmed on real Ruby ERB, Python Jinja2, Perl Mojolicious, PHP Twig, PHP Blade, Perl/Text::Xslate (which silently DROPPED the child, the worst variant), Rust minijinja, and Go `html/template`.
  
  This is the SSR-side counterpart of #2777 (fixed for the client-JS registry key in a prior PR): `initChild`/`renderChild`/`@bf-child:` emission was already correct, but each DSL adapter's own cross-template-call-name builder (`toTemplateName`-equivalent) was not.
  
  Exports `buildImportAliasMap` (local alias -> declared name, built from `ir.metadata.imports`) from `@barefootjs/jsx`'s public API — previously internal to the client-JS generator (`ir-to-client-js/component-scope.ts`) — so every DSL adapter package can build one alias map per compile and resolve `aliasMap.get(comp.name) ?? comp.name` at each cross-template-call-name site, rather than each adapter growing its own alias-resolution implementation (`CLAUDE.md`'s "one decision, two implementations" rule).
  
  The Go template adapter needed the widest set of fixes since `IRComponent.name` (the caller-local alias) also drives the parent-side `New<Name>Props`/`<Name>Input` constructor call, several cross-file shape lookups (`childComponentShapes`, `childContextConsumers`, `childDerivedFieldDeps`, `childPropFieldNames`, `childRepropsReady`), and the static-child struct field's Go TYPE (as opposed to its field NAME, which stays keyed by the alias — that field is parent-private and self-consistent). The adapter's own real-Go-backend test harness (`test-render.ts`) also had a latent bug in `collectImportedComponentNames`, which computed the "reachable child" set from the caller-local alias instead of the declared name — an aliased import's compiled artifact was silently excluded from the combined build even once the adapter itself emitted the correct declared-name reference.
  
  Graduates the `aliased-import-child-component` shared-corpus fixture (added alongside #2777) on all eight DSL adapters, each verified against its real backend (Ruby, Python, Perl, PHP x2, Rust/cargo, Go), closing #2822.
- a35fa5c: Fix #2702: a conditional (ternary) inside a fragment-wrapped, non-`children` component prop (`header={<>{cond() ? <a>x</a> : <b>y</b>}</>}`) reached the child's reactive `initChild` getter door unbranded — `isSingleElementJsxChildren`'s narrow gate (#2651) only wrapped a LONE `'element'` jsx-children value in `bfMarkup()`. SSR was correct on every adapter, but the child's own `escapeTextOrNode` reactive effect re-escaped the chosen branch's HTML as literal text the moment it first ran, corrupting the DOM at hydrate time — with no diagnostic, since the shape compiled clean.
  
  `jsxChildrenPropGetterExpr` (`ir-to-client-js/html-template.ts`) replaces both duplicated single-element gates (`collect-elements.ts` and `html-template.ts`'s own twin) with one shared door that brands every `'element'` LEAF after flattening fragments and conditionals (`irNodeToJsExprs`/`irChildrenToJsExpr` gained an optional `brandMarkup` parameter, threaded recursively). This makes a lone element, a fragment wrapping one, and a conditional or nested conditional between elements all reduce to exactly one branded expression. A non-element branch (plain text, an arbitrary expression, `&&`'s `''` fallback) is never branded, so it still reaches `escapeTextOrNode` as ordinary content and gets escaped normally. A multi-child fragment (`header={<>text<strong/></>}`) still flattens to more than one part — neither runtime unwrapper has an array contract — so that shape is unchanged, a separate, pre-existing gap left for its own issue.
  
  Also corrects `reportNakedJsxWrapperProp`'s (#2667's BF021) prose, which previously told users the fragment-wrap escape was unsafe for the ternary shape; it's now offered as a safe escape there (still refused for an array-literal wrap, which reduces to the unbranded multi-part shape).
  
  Follow-up (pullfrog review, PR #2820): the shared door wasn't wired into EVERY builder that constructs the identical `get <propName>() { return <expr> }` getter — `buildComponentPropsExpr` (`control-flow/shared.ts`, shared by loop and conditional-branch component reconciliation) and `buildStaticPropsExpr` (`ir-to-client-js/plan/build-static-array-child-init.ts`) both still called the plain, unbranded `irChildrenToJsExpr` directly, so this exact bug was still reachable when the affected component was instantiated inside a `.map()` loop or a conditional branch instead of at the top level. Both now route through `jsxChildrenPropGetterExpr`.
- 6bbf391: Fix #2778: a local `const` alias of a signal or memo getter (`const items__alias = items`) was substituted as the literal `undefined` in the CSR template instead of following the alias to the getter's initializer/computation — `(undefined)().map(...)` is a guaranteed `TypeError` the moment a component using this shape pure-CSR-mounts (SSR and hydration were unaffected, since only the module-scope `template:` lambda takes this path).
  
  The alias binding is not a value copy — `items__alias` IS `items` for CSR-substitution purposes — so `resolveGetterAliases` (`csr-substitute.ts`, built on a new shared `resolveAliasOrigin` hop-walker generalized out of `props-binding.ts`'s existing rest/props-alias resolver) registers the alias as the SAME call-kind substitution entry its origin has in `buildSignalMemoEnv`, so `items__alias()` is substituted by the exact mechanism that already substitutes `items()` correctly, through every hop of a multi-hop chain (`const a = items; const b = a`). `compute-inlinability.ts`'s `classifyConstantInitial` and `populateCsrInlinable` both consult the same alias set, so a two-hop alias no longer trips a spurious BF061 diagnostic that a one-hop alias didn't.
  
  Also files #2813 (a separate, SSR-side "one decision, two implementations" gap this investigation surfaced): every non-Hono adapter fails to render the same aliased-loop-source shape, since each resolves the loop's array-source identifier by name lookup against seeded/struct data keyed by the signal's real name, with no alias-hop resolution — pinned per-adapter (`render-divergences.ts`) with the new `aliased-loop-source` conformance fixture until fixed.
  
  Follow-up (pullfrog review, PR #2814): `csrSubstitute`'s post-substitution `freeIdentifiers` was computed by re-parsing the rewritten text in isolation (`extractFreeIdentifiersFromText`), with no way to see `enclosingScope` — the loop-row bindings introduced OUTSIDE the expression's own AST. A `.map()` row parameter sharing a name with a component-scope getter alias (e.g. `rows.map(items__alias => <li key={items__alias.id}>...)` alongside an unrelated `const items__alias = items` above) was correctly left un-substituted (the substitution step already consulted `enclosingScope`), but still came back as a "free" identifier and tripped the caller's `unsafeLocalNames` check — silently baking `key={items__alias.id}` to `data-key="undefined"` for every row. `csrSubstitute` now filters `enclosingScope`-bound names out of `freeIdentifiers` too, keeping both checks in agreement.
- 7ae3354: Fix #2756 (input sub-mechanism): a keyed loop row's hoisted shared-`<template>` fast path (`buildLoopSkeletonTemplate`, perf #2143) now refuses to hoist a row carrying a non-`clientOnly` property-only bind (`value`/`checked`, per the shared `classifyDOMProp` classifier), falling back to the per-row interpolated template that already bakes the attribute correctly. Previously it omitted these attributes exactly like an ordinary reactive attribute, trusting the row's `createEffect` to restore them on its eager first run — true for attribute-reflected binds (the effect calls `setAttribute`), but false for `value`/`checked` on `<input>` (and any other tag), whose effect deliberately writes only the DOM property (#2716), never the attribute. SSR bakes a literal `value="…"`/`checked` attribute for these, so a row cloned from the skeleton after a row-count change permanently lacked it while a hydration-reused row kept it forever. The same fix also corrects the identical, previously-unmeasured divergence on `<option value={…}>` rows built through the `mapArrayLazy` lazy-row path.
- 55cacaf: Fix #2771: `import * as bf from '@barefootjs/client'` followed by `bf.createSignal(0)` (or any other reactive primitive — createMemo/createEffect/onMount/onCleanup/createSearchParams — accessed off the namespace binding) compiled with zero diagnostics, but the analyzer's fast-path primitive detection only recognizes a bare identifier callee. The checker-based slow path that DOES resolve a namespace-qualified call only runs when a shared `ts.Program` is supplied (`CompileOptions.program`, which `@barefootjs/vite` always provides) — without one, the declaration was silently dropped from the compiled output and every reference to it threw `ReferenceError` at hydrate.
  
  New `BF013` diagnostic (`validateNamespaceQualifiedPrimitives`, `analyzer.ts`) refuses loudly instead, gated on non-recognition rather than on the namespace-import shape itself — a compile that supplies a program is untouched, since `resolvePrimitiveKind`'s checker-aided path already lowers the shape correctly there. Suggests importing the primitive by name as the fix. Adds the `namespace-import-primitive` fixture (pinned identically across all nine adapters, since the refusal fires ahead of any adapter's `generate()`) and its named-import escape twin.
- c90e035: Fix #2737: a local `const` alias of the whole props object (e.g. the SolidJS-style `const props__alias = props`) leaked the pre-rewrite name into a component's CSR template. Constant inlining correctly substitutes the alias with `props`, but as a parenthesised receiver (`(props).label`) — and `html-template.ts`'s four template-builder closures (`irToComponentTemplateWithOpts`, `generateCsrTemplateWithOpts`, and the flatMap/loop preamble transforms) each ran their own `\bpropsObjectName\.` regex to rewrite `props.x` → `_p.x`, which requires the name to be immediately followed by `.` and so left `(props).x` untouched. The init body's own rewrite (`rewritePropsObjectRef`, an AST walk over real TypeScript) never had this gap; the four template sites now call that same function instead of their own regex copies, and `csr-substitute.ts`'s now-redundant `applyPropsRewrite` regex sibling is deleted. `rewritePropsObjectRef` also gained an optional `enclosingScope` (`BindingScope`) so a `.map()` row parameter that happens to share the outer props object's name is correctly left un-rewritten (it shadows, per CLAUDE.md's `isBound()` shadow-guard convention) rather than skipped by having two separate rewrite implementations disagree on when to stop.
- d09b46f: Fix #2741: `rewriteDestructuredPropsInExpr` (the reactive `createEffect` update path's destructured-prop rewrite) ran a bare `\b<prop>\b` regex over the whole expression text, so an object literal whose property KEY happened to share a destructured prop's name (`queryHref(base, { tag: tag, page: page ? page : '' })`) had the KEY rewritten too (`{ _p.tag: _p.tag, ... }`) — not valid JS, so the whole client module failed to parse. No diagnostic was raised; the invalid module was written out silently.
  
  `rewriteDestructuredPropsInExpr` now delegates to `rewriteBarePropRefs` (`prop-rewrite.ts`) — the same AST walk the hydrate template lambda already used, which distinguishes a value reference from an object-literal key, a property-access name, a shorthand property, or a name shadowed by an inner binding (`items.map((tag) => tag.a)`). `applyScopedPropRefRewrite` and `applyRegexPropRefRewrite` (its unparseable-text fallback) gained an optional `replacementFor` override so the effect path's `(_p.x ?? <default>)` destructure-default wrapping stays call-site-specific without a second copy of the walk.
  
  Graduates the `query-href` CSR-conformance skip entry (`packages/adapter-tests/src/csr-skip-set.ts`); the CSR test harness also gained a `queryHref` runtime mirror (`csr-render.ts`), a second, previously-masked gap the syntax error had hidden (the harness strips real imports and stubs each runtime helper a fixture's generated code calls, and `queryHref` had no stub yet).
- 9c7d798: Fix #2806: a component reading its own rest-bag spread directly in JSX (`{rest.header}`, not spread onto an element's attrs via `{...rest}`) emitted a CSR template referencing the bare, unbound `rest` identifier — a guaranteed `ReferenceError`. The rest binding is `_p` at runtime (the init body already rewrites `rest.x` → `_p.x` via `rewritePropsObjectRef`, #2723, and `applyRestAttrs` excludes the consumed keys by name from that same object rather than constructing a narrower one), but the four CSR/static template builders in `html-template.ts` were calling `rewritePropsObjectRef` with `null` for the rest name — the same four sites #2737 just migrated onto this shared door for `propsObjectName`. They now thread `ctx.restPropsName` through as well, so a direct rest-bag read resolves the same way in the template as it always did in init.
- @barefootjs/shared@0.33.5

## 0.33.4

### Patch Changes

- 89f4350: Fix #2797: a loop-row preamble local (e.g. `const handleRowClick = () => {...}` declared inside a `.map()` callback) referenced only as a prop value on a child-component-per-row loop had its declaration dropped from the emitted module while the call site survived — a guaranteed `ReferenceError` at runtime. The `'component'` loop-plan variant now declares its preamble the same way the `'plain'` and `'composite'` variants already do, hoisted once before the hydration-reuse/fresh-row split so both branches read the same value.
- 12a3b3b: Fix #2763: a `.map()` whose callback body returns a fragment (`<><li key={..}/><li/></>`) now resolves its row key instead of silently losing it. `extractLoopKey` and its write-side twin `applyLoopKeyAttr` gained a `fragment` case that reads/stamps the key on the fragment's first ELEMENT child (skipping whitespace-only text), matching the "first element, not first node" rule `IRElement.keyAttr`'s docstring already documents for the render-root relay case. Previously `extractLoopKey` returned `null` for a fragment body, so every SSR adapter omitted the row-key attribute and `mapArray` reconciled positionally — while `ir-to-client-js/html-template.ts`'s client row builders kept baking `data-key` from the raw `key` JSX attribute independently of that decision, a silent SSR/CSR divergence with no diagnostic. Those builders now read `IRElement.keyAttr` (via a new `resolvedKeyAttrName` helper) instead of the raw attribute, so a row the SSR side doesn't recognize as keyed no longer gets a `data-key` baked into it client-side either.
- dea130f: Fix #2750: a `ref` callback's referenced `const`, when the element carrying `ref` sat inside a nested (depth-2+) `.map()` loop, had its call site emitted but its declaration dropped as dead code — a guaranteed `ReferenceError` at runtime. The Phase 3 reference-graph safety net now traces `ref` the same way it already traces `attrs`/`events` on every element, so a nested-loop ref's declaration is correctly kept alive.
- @barefootjs/shared@0.33.4

## 0.33.3

### Patch Changes

- 05d4dde: Widen BF044 (signal/memo getter passed without calling it) to descend into
  rendered positions instead of testing only an expression's top-level node.
  
  `checkBareSignalOrMemoIdentifier` opened with `if (!ts.isIdentifier(expr)) return`,
  so it caught `className={count}` but nothing nested: `className={count ? 'a' : 'b'}`,
  `className={Boolean(count)}`, `` className={`x-${count}`} ``, `className={[count].join('')}`
  and `style={{ color: count }}` all compiled silently. The bare accessor then reached
  every downstream emitter, each mishandling it differently — a controlled input's live
  `.value` became the source text of the client runtime's internal `read()` (#2755), and
  the module-scope CSR template thunk referenced an init-scope binding and threw
  `ReferenceError` (#2751). Both were downstream symptoms of this one gate, not three
  separate lowering bugs.
  
  The check now walks the whole expression, but only where the value is RENDERED — a DOM
  element's attribute value, or a JSX text child. It deliberately does NOT descend inside a
  component's prop: passing a live accessor to a child is this codebase's Context idiom
  (`<SelectContext.Provider value={{ open, value: () => … }}>` hands descendants the
  accessor so each consumer subscribes at its own read site), and calling those eagerly at
  the provider would freeze the value and break reactivity for every consumer. A blast-radius
  scan over `ui/components/**`, `site/**` and the fixture corpus found 66 instances of that
  idiom and zero genuine forgotten-`()` bugs, so nothing that compiled before this change
  stops compiling. Top-level behaviour is unchanged, so `<Foo x={count} />` keeps its
  existing refusal; the resulting asymmetry with `<Foo value={{ x: count }} />` predates this
  change and is tracked separately in #2760.
  
  Two supporting fixes the walk needed: it stops at `JsxElement`/`JsxSelfClosingElement`/
  `JsxFragment` boundaries, since descending into JSX embedded in the checked expression
  (a `.map()` callback returning JSX) misread a nested element's own attribute NAME as a bare
  reference; and it consults the existing `BindingScope` (`ctx.scope.isBound()`) so a name
  shadowed OUTSIDE the checked expression — a loop-row or callback parameter — is not flagged,
  mirroring how `csrSubstituteOnce` takes an `enclosingScope`.
  
  Also fixes three latent bugs this newly catches in the adapter authoring docs, where
  `items.map(...)` was written for a signal `items` (correct: `items().map(...)`) — silently
  mislowered through a static-array codegen path, so anyone copying those examples got
  working-looking but non-reactive output.
- f3fa9de: Recognize `children` spliced through a renamed destructure, so it gets the
  same nullish guard as the two spellings #2775 already covered.
  
  `const { children: kids } = props` followed by `{kids}` still rendered the
  literal text `undefined` on a pure-CSR mount when the caller passed no
  children, while SSR and SSR+hydration rendered nothing.
  
  `isChildrenPassthroughExpr` tested only `node.expr`, the pre-substitution
  source text, which reads `kids` for this shape and matches nothing. The
  compiler had already resolved the alias by then — the expression the emitter
  was about to splice read `(_p.children)` — so the information needed was
  present at the decision point and simply unused. `bareSpliceExpr` now tests
  the resolved expression as well as the source text. `node.expr` stays the
  primary test because it is the one form that does not vary between the four
  template builders.
- be0b2c6: Stop an unguarded `{props.children}` from rendering the literal text
  `undefined` on a pure-CSR mount when the caller passes no children.
  
  The client template emitted `children` as a bare `${_p.children}` splice, and a
  caller that passes no children leaves the key absent from the props object
  entirely — so the splice stringified `undefined` into the DOM. SSR and
  SSR+hydration both rendered an empty body, which broke the three-way contract on
  the SSR-equals-CSR-mount leg, and only there: an SSR-first check could not see
  it. The shape is ordinary component code, and seventeen fixtures in the corpus
  (kbd, dialog, tooltip, select, tabs, popover, combobox, …) were emitting it.
  
  The new `markupOrEmpty` runtime helper does exactly one thing: a nullish value
  becomes the empty string, every other value passes through completely
  unescaped. It is deliberately not `escapeTextOrMarkup`, which its sibling props
  use — that helper only lets a value through unescaped when it carries the
  `bfMarkup()` brand, and a children payload never does, since
  `materializeComponent` joins children into a plain HTML string before the
  template lambda runs. Routing children through it would HTML-escape real markup
  into visible `&lt;span&gt;` text on every call that actually has children. The
  guard matches how the other two families already render the same source: Hono's
  JSX runtime renders `undefined` as nothing, and the DSL adapters route through
  `bf.string(children)`.
  
  On the compiler side the decision lives in one place. `bareSpliceExpr` is the
  single door for the no-`slotId` splice — the counterpart to `escapeTextSlotExpr`
  for the branch that must not escape — and all four `case 'expression'` template
  builders call it rather than each carrying its own copy.
  
  The fixture corpus had been routing around this rather than pinning it:
  `jsx-element-prop-no-children` and `component-with-jsx-children` both guarded
  their source with `?? ''`, which is why no conformance layer reported it. Both
  guards are dropped and a dedicated fixture with the unguarded source is added.
- da77d25: Collapse the row-key attribute (`data-key` / `data-key-N`) onto one IR-resolved field, `IRElement.keyAttr`, fixing #2753's two measured shapes: the client runtime stamping a positional-index `data-key` onto an unkeyed loop's rows that SSR never emits (Shape A), and the client stamping a second, plain `data-key` alongside SSR's depth-suffixed `data-key-N` on a nested loop's rows (Shape B).
  
  `IRElement.keyAttr` replaces the `carriesDataKey` boolean (#2732/#2744) and is now the single decision every adapter and the client runtime reads, resolved once in `jsx-to-ir.ts`:
  
  - Mechanism 1 (`applyLoopKeyAttr`): an element directly inside a `.map()` this component compiles inline gets `{ name: keyAttrName(loop.depth), value: <the key expression> }` — absent entirely for an unkeyed loop.
  - Mechanism 2 (`resolveRootKeyAttr` + the existing `markDataKeyCarrier`): one of this component's own possible render roots (a plain element/if-statement-branch root, or a `needsScopeComment` fragment's first eligible element) gets `{ name: 'data-key' }` (no local value) to relay a key its OWN caller supplies at runtime.
  
  All 9 SSR adapters now emit from `element.keyAttr` alone. Deleted per-adapter duplication this replaces: Hono's `loopKeyStack` (a mutated stack of loop keys) and its parallel `carriesDataKey`/`__dataKey` branch; every one of the other 8 adapters' `currentLoopKeyDepth` field (Go template: `loopKeyDepthStack`) and their `attr.name === 'key'` rewrite in `renderAttributes`; and the `rootScopeNodes`/`collectRootScopeNodes` duplication (byte-identical across 8 `lib/ir-scope.ts` copies) that fed each adapter's own `carriesDataKey` gate — that walk now lives once, in `jsx-to-ir.ts`'s `resolveRootKeyAttr`.
  
  On the client runtime side (`map-array.ts`, `map-array-lazy.ts`, `component.ts`), every `data-key` stamp is now gated on the loop actually being keyed (`getKey` non-null) and reads/writes the SAME compiler-resolved attribute NAME (a new `keyAttrName` parameter, defaulting to `'data-key'` so every depth-0 call site is unchanged) instead of a hardcoded `BF_KEY`. An unkeyed loop's rows are never touched at all — `mapArray` keeps positional identity in its own `scopes` Map. The stale hydration-detection check this replaced (`!existingRanges[0]?.primaryEl.hasAttribute('data-key') || scopes.size === 0`) was already vacuous (`scopes` is always empty the one time that line runs); the new signal is simply `existingRanges.length > 0`.
- 7023b59: Fix #2756 and #2754 — two places where a client-side emitter re-decided how a prop is represented instead of reading the answer the shared IR already carries.
  
  #2756: `irToHtmlTemplate` — the builder for keyed-loop rows and conditional branches — passed `honorClientOnly: false` and had no `clientOnly` skip of its own, so it baked a `value="…"` attribute onto a controlled `<textarea>` / `<select>` that `lowerFormControlValueSsr` had already marked `clientOnly` and re-expressed as element content / per-option `selected`. Every SSR adapter omits the attribute, so a row the reconciler rebuilt and a row hydration reused disagreed the moment a row-count change made both coexist in one list. The builder now honours `clientOnly` like the component and CSR template paths do; the row's own effect already owned the value (the loop-row reactive-attr collector has always picked `clientOnly` attrs up), so nothing else moved.
  
  #2754: a component whose only dynamic attribute source is a `{...props}` / `{...rest}` forward got no client-side patch point at all — Phase 1 gave the host element no slot id (a spread trips none of the reactivity heuristics) and `needsClientJs` did not count `restAttrElements`, so `init` was empty and the component fell to the template-only mount. Neither template can carry a bag whose keys are unknown at compile time, so a pure `createComponent` mount silently dropped every caller-supplied attribute — `data-*` hooks, ARIA attributes, test ids — while SSR and hydration looked correct. An unresolved caller-props forward now makes its host element need a slot, and `needsClientJs` counts the rest-attrs application, so `applyRestAttrs` is emitted and addressable. The "does this spread forward the caller's leftover props" walk (including the `const x__alias = props` hop from #2723) is now one exported function, `resolveRestSpreadOriginCore`, shared by the phase that allocates the slot and the phase that emits the call.
  
  An ordinary object spread (`{...someConst}`) is unaffected: it is statically emitted into both templates and still earns no slot.
- d886f4e: Stop the child-component reactive-prop mirror from turning a `ref` into a DOM
  attribute, and give a top-level root-is-a-child-call component a scope id to
  thread into its nested `renderChild`.
  
  Both are cases where the correct answer already existed elsewhere in the
  pipeline and one path did not consult it.
  
  **`ref` on a child-component call site (#2749).** `collectReactiveChildProps`
  (`ir-to-client-js/collect-elements.ts`) decided "is this prop a DOM attribute?"
  with a hand-rolled `on[A-Z]` test and no `ref` case, so a reactive `ref` prop
  fell through to the generic dynamic-prop mirror and the emitted `init` ran
  `__scope.setAttribute('ref', String(__v))` — the callback's SOURCE TEXT as an
  attribute value. SSR never emits a `ref` attribute, so only the hydrate leg
  grew one and the SSR-vs-hydrated snapshot diverged. The same prop was always
  passed correctly to `initChild` as `get ref() { … }`; the runtime child then
  routes it through `applyRestAttrs`, which reads `classifyDOMProp` — documented
  as "the single source of truth for how should this prop reach the DOM" — gets
  `kind: 'ref'` back, and invokes the callback. The mirror now reads that same
  classifier and takes the same three exclusions (`ref` / `event` / `skip`) that
  `applyRestAttrs` takes, so the two sides can no longer disagree. With the
  attribute leak gone the callback runs; what a `ref` still cannot do is run
  during SSR at all, which is the separate capability gap tracked in #2714.
  
  **Top-level root-is-a-child-call scope (#2757).** `materializeComponent`
  (`client/runtime/component.ts`) threaded `_parentScopeId` from its own
  `scopeId`, or from `slot.parent`. A `comment: true` / `fragmentRoot: false`
  wrapper has neither at a top-level mount: `scopeId` is null by design (the
  parsed firstChild is the child's own already-scoped element, so stamping over
  it would break the wrapper's own `$c` lookups) and a top-level
  `createComponent(name, {})` is passed no slot. `renderChild` therefore fell
  through to its "no parent known" fallback and named the child after ITSELF
  (`Row_xyz_s2` where SSR and hydration both produce `Wrapper_xyz_s2`), with no
  `bf-h`/`bf-m` pair. It now derives a scope id for threading only — the same
  split #2722 made for a genuine fragment root, which keeps a non-null `scopeId`
  purely so this threading works and skips only the attribute write. Guarded on
  there being no ambient scope, so a wrapper materialized during an outer
  template eval still inherits that caller's scope. A hoisted-children
  `bf-s="__BF_PARENT_SCOPE__"` placeholder under such a wrapper now resolves to
  that derived scope instead of stripping, which is what the Hono reference
  already emitted for the same source.
- 82c3b11: Restore the caller-key relay (`IRElement.keyAttr`, #2753's "mechanism 2") on components whose root is a `<Ctx.Provider>`.
  
  `resolveRootKeyAttr` looked for the component's render root by walking down from the IR root through `element` / `if-statement` / `fragment` and stopping at anything else. A provider is none of those, but `transformProviderElement` passes `ctx.isRoot` through to its children — so the element under the provider IS a render root, carries `needsScope`/`bf-s`, and the walk never reached it. Every adapter then emitted that root without the relay, and a caller rendering such a component as a keyed loop row got a row with no key attribute for `mapArray` to reconcile against.
  
  The relay is now resolved by testing `needsScope` throughout the tree rather than by an enumeration of the constructs `ctx.isRoot` passes through, which is the same predicate the reference adapter applied at emit time before the decision moved into the IR, and matches the client runtime's own CSR half (`renderChild` / `materializeComponent` splice `data-key` onto the rendered markup's first element whatever wrapper nodes sit above it).
  
  Affects every provider-rooted component, including `select`, `popover`, `accordion`, `carousel`, `combobox`, `command`, `dropdown-menu` and `radio-group`. The DSL adapters had never emitted the relay for this shape; Hono had, and regressed when the decision was centralized.
- 63fadd6: Fix #2767 — a `'use client'` component nested as a static child of a plain server component (no `'use client'` on the parent) was never hydrated: `@barefootjs/vite` decided which files become Rollup client-bundle entries, and which get a `<script>` registered on the page, purely from a text scan for the `'use client'` directive — never from whether the file's compiled output actually needs to run in the browser. A plain server parent that merely renders a client child already gets a real `initChild(...)` call in its own compiled init (`@barefootjs/jsx`'s existing `childInits` collection), but that init never shipped to the browser.
  
  `packages/jsx/src/analyzer.ts` gains `scanComponentFile(source, filePath)`, a single-parse structural scan returning both a file's exported component names and the JSX tags it references. `@barefootjs/vite`'s `discoverComponents` uses it to compute `DiscoveredComponent.needsClientEntry` — a cycle-safe closure over the component-instantiation graph, seeded from every `'use client'` file and walked upward through JSX tag references — which now gates both the Vite build entry list and the per-component script-registration pass, replacing the `isClient`-only checks that missed a plain server ancestor of a client component. A fully static server tree still produces zero entries: the closure is deliberately not based on the compiler's own `needsInit` signal, which is true for almost any server component with dynamic content at all, not just ones that own a client descendant.
  
  Fixing this surfaced a second, previously-unreachable bug: a plain server component that both owns a client descendant AND default- or namespace-imports a third-party module (e.g. `import lock from './data.json' with { type: 'json' }`) had that import re-emitted into its own compiled client bundle as a named import (`import { lock } from './data.json'`) — a real, silently-wrong ESM import that only failed once a bundler actually resolved it, which never happened before this fix (the server component's compiled init was never a reachable Rollup entry). `packages/jsx/src/ir-to-client-js/imports.ts`'s `collectExternalImports` now emits default and namespace specifiers with their correct import syntax, via a new shared `renderUsedImportLines` helper.
  
  That same helper closed two more instances of the identical defect, both surfaced by real (not synthetic) test scenarios: `compiler.ts`'s multi-component client-JS merge used to dedupe import lines by exact string, so two sibling components compiling the SAME shared default import with different used-specifier sets (`import cfg from 'x'` / `import cfg, { helper } from 'x'`) both survived into the merged bundle — a hard `SyntaxError` redeclaring `cfg`, one specifier away from the very `sections.tsx` shape this fix targets. Separately, the state-only-file client-JS path (a `.tsx` with no JSX return but an exported `/* @client */` module signal) used to filter default/namespace specifiers OUT entirely rather than mis-emitting them, silently dropping the import and leaving a `ReferenceError` in the browser; it now routes through the same shared renderer.
  
  `compiler.ts`'s multi-component client-JS merge previously found import lines with a text/regex scan over the compiled output (`line.startsWith('import ')` + a brace-matching regex) — exactly the "compiled client JS" case CLAUDE.md's import-parsing rule forbids doing this way, since a string or template-literal value that merely contains a line starting with `import ` can be torn out of its literal and hoisted into the imports block (issue #1702, which `combine-client-js.ts`'s `parseAndMerge` already exists to prevent for the parent-child-inlining case). New `mergeCompiledClientJsImports` in `ir-to-client-js/imports.ts` mirrors that established AST-walk precedent (`ts.createSourceFile` + `ts.isImportDeclaration`) instead, with default/named specifiers folded by source and an unresolved `@bf-child:` placeholder kept (not dropped, since this merge runs before `@barefootjs/vite`'s `resolveId` gets to rewrite it). `mergeTemplateImports` keeps its existing text-based fold for the SSR-template-imports merge, which only ever sees adapter-generated import lines, not arbitrary compiled user code — a materially different, already-safe input shape.
- a691d05: Fix a controlled `<textarea>`'s value breaking out of the element when its
  row is rebuilt by the reconciler.
  
  `lowerFormControlValueSsr` lowers a controlled `<textarea>`'s value into
  element content, and attaches two forms of the expression precisely so the
  client side can escape it while SSR adapters (whose template engines
  escape text children natively) keep the clean form. The loop-row and
  conditional-branch builders in `ir-to-client-js/html-template.ts`
  interpolated the SSR form into an `innerHTML` string instead, so a value
  containing `</textarea>` closed the element early on a row the reconciler
  rebuilds, promoting the remainder of the value into live DOM. Observed in
  a real browser: the value itself reads back intact (a per-row binding
  repairs it), so only the injected element betrays the defect — asserting
  just the value is not enough to catch this class of bug.
  
  The IR now carries an explicit `escapeInClientTemplate` flag on the
  expression node, set only where a lowering has moved a value into element
  content this way. The affected builders wrap the value in `escapeText(...)`
  when the flag is set, without swapping which binding they read — the SSR
  form's expression text is still the correct one to evaluate in the
  builder's own scope, only its output needs escaping.
- Updated dependencies [da77d25]
  - @barefootjs/shared@0.33.3

## 0.33.2

### Patch Changes

- 63fc5f2: Close the two review-only halves of the change-time coupling rule (`spec/subset-conformance.md`) with mechanical floors. New exhaustiveness-pinned registries `SORT_KEY_TYPES` / `SORT_KEY_TARGETS` / `SORT_KEY_DIRECTIONS` are exported alongside `PARSED_EXPR_KINDS`, so widening `SortKey` without listing the new member is a compile error; the coverage ledger (`packages/adapter-tests`) recomputes numerators for both halves — `lowering:<plugin>` axes by re-running each `BUILTIN_LOWERING_PLUGINS` entry's own `prepare`/match seam over fixture IRs, and `sort-key:`/`sort-target:`/`sort-direction:`/`sort:multi-key` axes by classifying each loop's comparator arrow through `sortComparatorFromArrow` — and new floor tests demand a covering fixture or documented allowlist entry per denominator member. The floors start with zero allowlist entries: the two holes they found on day one are filled by new fixtures (`query-href`, `array-sort-self`), the first of which immediately surfaced #2741 (queryHref's effect-update emit produces syntactically invalid client JS), pinned via a CSR-conformance skip.
- c659bf3: Fix #2732 for a fragment root whose only top-level child is a conditional. `markDataKeyCarrier` located the carrier with a flat `children.findIndex(c => c.type === 'element')`, which returns -1 for `<>{done ? <li class="done"/> : <li/>}</>` — the elements live in the `IRConditional`'s `whenTrue`/`whenFalse`, never as siblings. `carriesDataKey` was therefore never set on either branch and SSR omitted `data-key` entirely, reproducing #2732's own symptom for a single-visual-root shape the fix was meant to cover (distinct from the multi-root gap, which stays declared).
  
  The search now descends through `conditional` and marks BOTH branches. They are mutually exclusive at render time, so whichever is taken carries the key; marking only `whenTrue` would drop it exactly when the condition is false. The `fragment-root-conditional-loop-row` fixture pins both polarities for that reason — one row with `done: true`, one with `done: false`.
- 07fc28a: Fix #2722: a pure CSR mount (`createComponent()`, no SSR) of a fragment-rooted client component (`return <>...</>`) lost its own scope identity. `materializeComponent` treated every `comment: true` definition as the #2649 "root is a single child component call" shape — where the parsed markup already carries the child's own `bf-s` and the wrapper must leave its `scopeId` null — but a genuine fragment root's markup carries no scope id anywhere (SSR moves it onto a wrapping `<!--bf-scope:-->` comment pair instead). Forcing `scopeId` to null for this shape too skipped threading it into `_parentScopeId`, so every nested `renderChild()` call fell back to a random, un-prefixed scope id instead of the parent-derived one SSR/hydrate use — visible as a CSR-mounted root missing `bf-s` entirely, and (once nested children are involved) as a scope-name mismatch against the hydrated leg (e.g. `Select_*` instead of the expected `SelectBasicDemo_*_sN`).
  
  Fixed with a new `ComponentDef.fragmentRoot` flag — set by the compiler (`emit-registration.ts`) exactly when a component's root is a genuine fragment (`ir.root.type === 'fragment'`), never for the root-is-a-child-call shape — that lets `materializeComponent` generate its own scope id and its own `<!--bf-scope:-->` boundary comments for a CSR mount, mirroring `wrapWithScopeComment`'s SSR shape instead of leaving both null. `createComponent()`'s return type widens to `HTMLElement | DocumentFragment`: the one case with no known mount target (a bare top-level call, no placeholder or loop-row position) has no single element to hand back once boundary comments are involved, so it returns a `DocumentFragment` bundling the comments with the element — a plain `container.appendChild(result)` moves both as a unit.
- 58ee57a: Fix #2732: a fragment-rooted component (`return <>...</>`) used as a keyed `.map()` row emitted no `data-key` in its SSR bytes at all. `transformFragment` clears `needsScope` on the wrapped element when a fragment root gets a comment-based scope (`wrapWithScopeComment` carries the five hydration markers instead), and `renderElement`'s `data-key` emission lived only inside that `needsScope` block — so the component never even declared a `__dataKey` parameter, let alone emitted the attribute. `mapArray`'s hydration adopt loop still stamps the key onto the row afterward (`primaryEl.setAttribute(BF_KEY, key)`), so this was a genuine, observable DOM mutation the SSR bytes never had — breaking the snap oracle's no-op-hydration invariant.
  
  Fixed with a new `IRElement.carriesDataKey` flag, set by `transformFragment` on the first ELEMENT among a comment-scoped fragment's own top-level children. "First element, not first node" deliberately reuses the CSR runtime's own resolution of the identical ambiguity (`component.ts`'s `roots.find(isElement)`, #2735) rather than inventing a second answer, and keeps `data-key` as a plain DOM attribute (not moved onto the scope comment) so `mapArray`'s existing `primaryEl.dataset.key` read needs no change. `renderElement` (hono-adapter.ts) now emits the same `data-key` spread for a `carriesDataKey` element that it already emits for a `needsScope` one.
- ec88bdb: Fix #2723: a semantically-inert `const x__alias = x` hop between a destructured prop and its use site (exactly what the `alias-props` mutation sweep inserts, #2481) silently dropped the attribute's `createEffect`, and — independently — broke recognition of a `{...rest}` spread once the rest parameter was aliased too, dropping `applyRestAttrs` and folding the spread into the SSR template's `spreadAttrs({...})` merge under the alias's name instead. When the dropped effect was `init`'s only content, the whole function collapsed to `function initX() {}`, taking the `$`/`createEffect`/`applyRestAttrs` imports with it — so any caller-passed attribute (`id`, `aria-*`, `for`, …) silently never reached the DOM, surfacing as hydration removing real attributes.
  
  Both defects were the same shape: `ir-to-client-js`'s Phase 2 re-derives reactivity/spread-source identity from expression text without following a local-const alias chain the way Phase 1's `isPropsReference`/`isSignalOrMemoReference` already do against `ctx.patterns.constants`. Fixed by porting that same constant-chain walk onto Phase 2's `ClientJsContext.localConstants` — `needsEffectWrapper` (`ir-to-client-js/reactivity.ts`) now recurses through a local-constant alias to the prop/signal/memo it ultimately reads, and a new `resolveRestSpreadOrigin`/`resolveRestSpreadNames` (`ir-to-client-js/prop-handling.ts`) resolves a spread's source expression through the same kind of alias chain onto the rest parameter or props object. A third, related gap surfaced once the first two were fixed and a rest-parameter alias's own declaration stopped being dead code: `rewritePropsObjectRef`'s fallback for destructured-prop components previously only recognized a rest binding literally spelled `props` (an accident of convention every real UI component happened to follow) — it now also resolves the analyzer's actual `restPropsName`, so `const rest__alias = rest` correctly becomes `const rest__alias = _p` regardless of what the rest parameter is named.
  
  None of this reintroduces ad-hoc loop-scope tracking (`BindingScope` is unrelated — it resolves loop/callback bindings, not a component-body `const` aliasing a prop) or a new tracking structure — every fix reads the existing per-component `ctx.localConstants` list Phase 2 already carries.
- @barefootjs/shared@0.33.2

## 0.33.1

### Patch Changes

- 3336997: Fix #2649: a third level of stateless composition (grandchild) used to reuse its parent's `bf-s` scope id instead of deriving its own, silently colliding with the parent's scope on CSR (`test_s0` reused instead of `test_s0_s0`, diverging from the SSR reference — #2444 had already fixed the sibling case). `renderChild` now pushes `_parentScopeId` to a child's own derived scope while that child's template evaluates, so a grandchild's scope is derived from the child, not the grandparent.
  
  That push alone reopens a different bug for a `comment: true` synthesized wrapper (e.g. `<Flow renderNode={(n) => <Body id={n.id} />}>`, #1211): the wrapper's element IS its single real child's element, and its init used to resolve that child through `$c(scope, 's0')`'s self-match fallback — once the child's own first grandchild also derives a `bf-s` ending in the same slot suffix, the precise `$c` search matches the grandchild instead of falling through to self-match, silently misrouting `initChild` onto the wrong element (an early attempt at this fix broke `site/ui`'s xyflow Highlight-Depth demo). Fixed at its source: a `comment: true` component's own root-level child needs no `$c` lookup at all — it already IS `__scope`, and the client-JS codegen (`ClientJsContext.commentScopeRootSlotId`) now references `__scope` directly instead of re-deriving it through `$c`.
  
  `grandchild-composition` graduates out of the CSR conformance skip set.
- 9e78064: Fix #2705: a keyed inner `.map()` living inside a loop-row `&&`-conditional whose branch content sits behind an intervening wrapper element (e.g. `<article>{cond && items.map(...)}</article>`) used to search for its own loop markers against the WHOLE conditional's bind scope instead of the wrapper — `collectInnerLoops` never assigns the loop a `containerSlotId` in this shape, because the wrapper sits outside the branch's own IR subtree and the collector's slot-tracking walk never observes it. `mapArray`'s marker lookup only scans a container's direct children, so it silently misdetected the wrapper itself as the first item (stamping the wrong `data-key`) and appended any further items as siblings OUTSIDE the wrapper. Reproduced on the very first hydration pass.
  
  `buildBranchInnerLoopsPlan` now falls back to a new runtime helper, `findCondContainer(scopeVar, condSlotId)` (`@barefootjs/client/runtime`), which resolves the conditional's own `<!--bf-cond-start:id-->` marker and returns its parent element — the one DOM anchor guaranteed to sit inside the real wrapper regardless of adoption vs. fresh-splice.
- ff13862: Fix #2706: a per-item conditional living inside a NESTED (inner) `.map()`'s own row (`rows().map(row => <div>{row.items.map(item => cond ? <span/> : null)}</div>)`) used to be baked directly into the row's static HTML template — the condition evaluated exactly once, at row creation, and never revisited, even when it read a signal (a silent divergence, confirmed by experiment: an independent signal read by the condition kept flipping while the DOM stayed frozen). The reactive text nested in the true branch still assumed `insert()` kept the branch's marker mounted, so when a row was first created with the false branch active — the marker never rendered at all — its `claimSlots` effect warned `slot sN marker not found; skipping` / `no claimed slot for id sN; write ignored` on the very first run.
  
  A NESTED loop's own row conditionals now get the same `insert()` parity a top-level loop's row conditionals already had: `collectInnerLoops` collects `bindings.conditionals` for every inner loop (branch-scoped or not), routes them through the existing `buildLoopChildConditionalsPlan`/`stringifyLoopChildConditionals` machinery the branch-arm path already used, and stops flattening a reactive conditional's own content into the old bake-and-reclaim path (`stopAtReactiveConditionals: true`) so the two mechanisms never double-bind the same text.
- bb5dc90: Fix #2667: a ternary or array literal WRAPPING JSX at a non-`children` component prop position (`header={cond ? <a/> : <b/>}`, `header={[<a/>, <b/>]}`) used to fall through the `jsx-children` classifier (which only recognizes JSX given DIRECTLY as the initializer) into the plain `expression` AttrValue path, which spliced the initializer's raw JSX SOURCE TEXT into the emitted client JS — invalid at runtime, a silent divergence discovered by the #2651 door inventory. This shape now refuses loudly at compile time with BF021, recommending the sound escape (move the conditional/array out of the prop and into the component's children) — the fragment-wrap escape this diagnostic might otherwise suggest is a known, separately-tracked unsound shape (a conditional-in-fragment reaches the child's `initChild` prop getter unbranded, corrupting the DOM on the child's first reactive read) and is deliberately not recommended.
- f514b76: Fix #2720: a component whose render is bound to a local `const`/`let` and returned by name (`const __root = <jsx/>; return __root`, or the block-scoped variant `{ const __root = <jsx/>; return __root }`) used to produce `{files: [], errors: []}` — neither sound (nothing emitted) nor loud (nothing reported), since return position never resolves an identifier through its initializer the way JSX-child position does. Now reports **BF027** instead of silently dropping the component. The `blockBody` mutation the #2481 mutation sweep applies to every corpus fixture reproduced this identically (41/41, `refused=0`); this fix flips them all to `refused` under the sound-or-loud trichotomy. The faithful fix — actually resolving the identifier so the component compiles — is tracked separately by #2720.
- 3a2522e: Fix #2716: a reactive `value` prop/attribute unconditionally wrote the live `.value` DOM IDL property, even onto elements that aren't form controls — most visibly a child component's root `<div>` reactively mirroring a parent-passed `value` prop (e.g. `<ReactiveChild value={count()} />`). SSR never renders a `.value` property, so hydration silently planted an expando the server-rendered DOM never had — a hydrated/SSR DOM-state divergence, and a hazard for any code that duck-types form controls via `'value' in el`.
  
  The write is now gated at runtime to genuine form controls (input/textarea/select/option, the controlled-value contract) via the same `'value' in target` check `applyRestAttrs` already used for its own rest-spread handling. A developer-authored `value=` attribute on a plain element (SSR already renders it) falls back to a plain attribute write; the child-root prop MIRROR (`emitReactivePropBindings`/`emitReactiveChildProps`, which has no SSR-rendered counterpart at all) writes nothing on a non-form-control root instead, matching what SSR rendered there.
- @barefootjs/shared@0.33.1

## 0.33.0

### Minor Changes

- af82c38: #2696 Step 2: object-literal spread (`{ ...t, editing: false }`) is admitted at value position; `todo-app`/`todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters.
  
  `ObjectLiteralProperty` (expression-parser.ts) becomes an order-preserving discriminated union — `{ kind: 'prop'; key; keyKind; shorthand; value }` alongside a new `{ kind: 'spread'; expr }` — instead of a flat `{ key; shorthand; value }` shape. Order is significant (`{...t, k: v}` and `{k: v, ...t}` differ in which value wins a shared key), so spread and prop entries share one list rather than splitting into parallel arrays. `convertNode` now converts a `SpreadAssignment` into a `spread` entry instead of falling through to `unsupported` (a computed key, method, or getter/setter still refuses). `checkSupport`'s `object-literal` arm (value position) now checks a spread entry's source expression the same way it checks a prop's value. Every direct consumer of `properties` — `toEvalNode`, `freeVarsInBody`/`freeIdentifiers`, `inlineBinding`, `materializeGetterCalls`, the rewrite walkers, adapter `objectLiteralTo*` helpers, Go's static-literal bakers — is exhaustive over the new `kind` discriminant, so this PR is the complete TS-side fallout of the type change (drift defence: a missed site is a compile error, not a runtime gap).
  
  **Runtime evaluator** (Go `eval.go`, shared Perl `Evaluator.pm`, Python `evaluator.py`, Ruby `evaluator.rb`, PHP `Evaluator.php`, Rust `evaluator.rs`) — all six backends now decode a `spread` entry in an `object-literal` node (the SAME `kind`-tagged shape `toEvalNode` emits for a compiled `*_eval` payload and the raw `ParsedExpr` the `eval-vectors.json` golden corpus carries) by evaluating its source and shallow-merging the result's own keys; a non-object result (including a null/undefined JS spread source) is a no-op. Later entries win on a shared key, in source order, matching JS object-spread exactly — pinned by six new `eval-vectors.json` cases (spread-then-override, override-then-spread, double-spread, the todo-app shape, and two null/undefined-spread no-op cases), proven isomorphic across all six language harnesses.
  
  **Direct value-position lowering** (the 7 template-stash adapters' `objectLiteral` `ParsedExprEmitter` case, for an object-literal spread reached OUTSIDE any evaluator-serialized callback body): each adapter's own merge idiom, folding an order-preserving list of segments (a maximal run of `prop` entries collapses into one native literal; each `spread` entry contributes its own emitted source) — Blade/Twig via a new shared `BarefootJS.php::merge(...$args)` (NOT PHP's own `array_merge()` / Twig's `merge` filter, neither of which accepts the `stdClass` representation a `json_decode()`-sourced object prop uses), ERB via chained `Hash#merge`, real-Perl Mojolicious via a single flattened hashref literal (`{ %{$t}, 'k' => v }`, relying on Perl's own last-write-wins list-to-hash construction), Kolon/Xslate via chained `.merge()`, real Jinja2 via chained `dict(acc, **seg)`, and Go via a new variadic `bf_merge` runtime helper (`bf_map`'s sibling, `runtime/eval.go`) — null-safe (skips a non-map argument) for consistency with the evaluator's semantics. minijinja (Rust) has no `**expr` call-site unpacking (only the power operator), so its builtin `dict(value, **kwargs)` can only express a spread as the FIRST entry followed by identifier-keyed props; any other arrangement self-reports BF101 rather than silently dropping keys (`groupObjectLiteralSegments`, exported from `@barefootjs/jsx`'s `parsed-expr-emitter.ts`, is the one backend-neutral helper every non-Go adapter above builds its fold on; Go reuses it too).
  
  `todo-app` / `todo-app-ssr` graduate off `renderDivergences` on all 7 template-stash adapters: their `todos` signal seeds from `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))`, and the spread inside that `.map()` callback body now resolves through the runtime evaluator instead of refusing — `computeSsrSeedPlan` classifies the signal `derived`, closing the null-seed gap `#2696` tracked. New fixture `signal-object-spread-init` pins the DIRECT (non-`.map()`) value-position spread with an override (`{ ...base, done: true }`), passing on all 7 template-stash adapters plus Hono — except Go, where it surfaces a PRE-EXISTING, unrelated gap (a `derived` OBJECT-typed signal/memo has no live-template-expression lowering on Go at all, spread or not — every other backend can emit `{% set merged = dict(...) %}`-equivalent live template code, but Go always bakes an object-typed signal/memo field into Go SOURCE at `NewXxxProps` time, and that baker is static-only), pinned in Go's own `renderDivergences` with the reproduction (identical failure with the spread removed).
  
  Also fixes a latent `ssr-seed-plan.ts` bug this step's own fixture exposed: `classify()`'s signal path re-parsed `signal.initialValue` WITHOUT the paren-wrap `analyzer.ts`'s own `signal.parsed` pass already applies, so a bare object-literal initializer (`createSignal({ ...base, done: true })`) misread as a block statement and silently opaqued instead of classifying `derived` — invisible before object-literal could classify `derived` at all. Now prefers the analyzer's already-parenthesised `signal.parsed` (falling back to a parenthesised re-parse, not the bare string).
- #2696 Step 1: value-position object literals are admitted by the SSR seed support gate; `callback-param-shadows-prop` graduates, `todo-app`/`todo-app-ssr` remain pinned.
  
  `checkSupport` (expression-parser.ts) gains a `pos: 'rendered' | 'value'` parameter: an `object-literal` was refused unconditionally as a standalone template expression, which also blocked it at every VALUE position reachable through it — an array-literal element, an object-literal property value, and the receiver/callback-body/args of a `.map()`-family call or `array-method` (all container-CONTENTS positions; every other recursive site inherits the position it was entered at, so `cond ? {a:1} : {b:2}` at a rendered position stays refused). `isSupported` keeps checking at `'rendered'` (unchanged, byte-identical refusal reason — Roadmap A-1); the new `isSupportedValue` checks at `'value'`, admitting an object literal there when every property value is itself supported. `computeSsrSeedPlan`'s `classify` now uses `isSupportedValue` (a signal/memo initializer is an assignment, never a render).
  
  This makes `[{ a: 'p' }].map(t => t.a).join(',')` (`callback-param-shadows-prop`'s `first` signal) classify `derived` instead of `opaque`. Its free set is empty (a compile-time constant), so every template-stash adapter's derived-seed generator still degrades to the STATIC `extractSsrDefaults` value rather than emitting an in-template recompute (no free var survives into the lowered text) — exactly the graduation path #2696 calls out, so `extractSsrDefaults`'s static evaluator (`ssr-defaults.ts`) gains `.map()` support (single-param expression-bodied arrow over a resolved array) and its property-access arm now reads a resolved plain-object base instead of unconditionally refusing, closing the gap the `renderDivergences` entries named ("`.map()` is unsupported for any receiver").
  
  Each of the 7 template-stash adapters' `objectLiteral` `ParsedExprEmitter` case — previously reachable ONLY as the empty (`?? {}`) fallback and refusing any populated literal — now lowers a populated object literal to its language's native dict/hash/hashref (PHP/Perl array, Ruby Hash, Jinja/Twig/minijinja dict, Kolon hashref), keyed the same way each adapter's existing spread-path `objectLiteralTo*` helper quotes keys. `@barefootjs/go-template` has no map-literal template syntax at all, so its `objectLiteral` case instead lowers through a new variadic `bf_map` runtime helper (`packages/adapter-go-template/runtime/bf.go`), the object counterpart of the existing `bf_arr`; the pre-existing `?? {}` self-reported BF101 (Go genuinely can't render an empty map literal as a template action either) is unchanged.
  
  `callback-param-shadows-prop` graduates off `renderDivergences` on all 7 template-stash adapters. `todo-app` / `todo-app-ssr` remain pinned — their `.map(t => ({ ...t, editing: false }))` uses object SPREAD, which `checkSupport`'s `object-literal` arm still refuses regardless of `pos` (out of scope for this step; spreads, computed keys, methods, and getters/setters all still fall through to `unsupported`).
  
  New fixture `map-object-literal-body`: a `.map()` callback body returning an object literal with a NON-EMPTY free set (a sibling signal), forcing a genuine in-template recompute (not the constant-skip path above) on every template-stash adapter and Go's `bf_map`.

### Patch Changes

- @barefootjs/shared@0.33.0

## 0.32.0

### Minor Changes

- 40cec78: The 7 template-stash adapters' conformance test harnesses (`test-render.ts`) now seed a root component's signal/memo template vars EXCLUSIVELY from `deriveStashFromDefaults(extractSsrDefaults(...), props)` — the same manifest-driven value a real before_render-equivalent plugin/integration consumes at runtime. Removes the harness's own `evaluateSignalInit` re-evaluation of a signal's initializer against raw props, and the `?? 0` fallback a memo used to get when the manifest had no entry for it; the #2669 self-derivation propName-skip these loops carried is gone too, since `deriveStashFromDefaults` already resolves a propName-carrying entry correctly on its own. Root-path seeding is now the same semantics the child-component-renderer path already had.
  
  `@barefootjs/jsx` removes `evaluateSignalInit`/`tryEvaluateSignalInit`/`SignalInitEvalResult` (`signal-init-eval.ts`, added for #2209): a test-harness-only sandboxed real-JS evaluator (`new Function`) strictly more powerful than production's own static `extractSsrDefaults`/`tryStaticEval`, which has no support for `.map()` on any receiver shape. That extra power was silently masking a real production gap — a signal/memo initialized via a `.map()` chain never gets a working SSR seed in production either, on any of the 7 backends. The 7 harnesses were its only remaining callers.
  
  This export removal is a breaking change, bumped **minor** rather than patch: pre-1.0 (0.31.x), a minor is this repo's breaking-change slot under semver §4 (precedent: the `renderImportMapHtml`/`BfImportMap`/`TemplateAdapter.importMapInjection` removal, 0.31.0). #2209, which ADDED this export, was correctly patch — adding an export isn't breaking — but removing one is.
  
  Surfaced (and pinned via `renderDivergences`, `#2696`) on all 7 adapters:
  
  - `todo-app` / `todo-app-ssr`: the `todos` signal (`(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))`) seeds `null`/`nil`/`undef`/`None` — `extractSsrDefaults` can't statically resolve the `.map()` over a differently-named prop, and `computeSsrSeedPlan` classifies it opaque (no in-template recompute). `todo-app-ssr`'s unmarked todo-list loop throws on Python/Ruby/Perl (jinja, erb, mojolicious) and silently renders empty on Kolon/PHP/minijinja (xslate, blade, twig, rust); `todo-app`'s unmarked toggle-all conditional silently renders as if there are zero todos on every backend.
  - `callback-param-shadows-prop`: the `first` signal (`[{ a: 'p' }].map((title) => title.a).join(',')`) is a constant expression that's still unresolvable the same way, and — unlike the fixture's sibling `joined` memo, whose structurally similar `.map().join()` chain over a signal getter DOES get an in-template recompute — also classifies opaque, so `<span>{first()}</span>` SSRs empty instead of `p`.
  
  `@barefootjs/mojolicious`'s child-renderer path (`buildChildDefaultsPerl`) had one further leftover `evaluateSignalInit(..., undefined)` call for an ordinary (non-propName) child signal default, inconsistent with the memo loop right beside it (which already used the static `ssrDefaults` value verbatim) — fixed to match; no currently-covered fixture exercises a child component with a non-statically-resolvable signal, so this is not a new pinned divergence.
  
  Graduation path per entry: fix `extractSsrDefaults`'s static evaluator (or add an in-template recompute for the affected signal shapes) so the manifest's own seed is correct, regenerate `expectedHtml` from the fixed reference, delete the `renderDivergences` entries.

### Patch Changes

- @barefootjs/shared@0.32.0

## 0.31.10

### Patch Changes

- 883e2c5: Analyzer resolves structural (array/object) types for destructured-parameter props, closing a `unknown`-degradation asymmetry with the `props`-object form (#2677)
  
  `collectMemberTypes` (`packages/jsx/src/analyzer.ts`) gated every destructured-parameter member's `TypeInfo` through a primitives-plus-catalogued-rich-types-only predicate — anything else, including a perfectly well-formed inline array or object type, degraded to `kind: 'unknown'`. That gate was `#2150`'s fix for a real problem (a non-primitive `TypeInfo` used to mean a typed adapter would emit an unchecked scalar assertion that panics for a shape the template layer had no representation for), but the reasoning went stale for structural types once `#2674`/`#2676` taught go-template's `emitSynthPropStructs` to synthesize a real, json-tagged Go struct for any anonymous object type reachable through `ir.metadata.propsParams[].type` — array-element positions included. The gate itself was never widened to match, so the exact same declared type resolved differently depending on parameter syntax:
  
  ```tsx
  function TagList(props: { items: { id: string; tags: string[] }[] }) { ... }        // resolved fully
  function TagList({ items }: { items: { id: string; tags: string[] }[] }) { ... }    // degraded to unknown
  ```
  
  The gate (renamed `isResolvableMemberType`, still living in `analyzer.ts`) now also admits `kind: 'array'` (with a resolvable element type) and `kind: 'object'` (with every property resolvable), recursively — matching the full recursive shape `typeNodeToTypeInfo` already builds. It still declines a union, a function, and an un-catalogued named type (`Map`, `Set`, a local type alias) reached ANYWHERE inside the structure — declining the WHOLE member, not just the offending leaf, since this is an all-or-nothing gate and per-field graceful degradation (`interface{}` for what a typed adapter can't represent) is `typeInfoToGo`'s job downstream, not this gate's.
  
  **go-template**: the widened `propsParams[].type` is exactly the input `emitSynthPropStructs`'s "walk root 2" (every props param's own `TypeInfo` tree) already consumes — no adapter code changed. A destructured array-of-object or plain-object prop now synthesizes the same named, json-tagged struct the `props`-object form already got, replacing the historical `interface{}` / PascalCase-keyed `map[string]interface{}` fallback. Fixes the silent `bf-p` hydration-payload casing divergence measured in `#2677` (destructured `{ users }: { users: { name: string }[] }` shipped `{"users":[{"Name":"Ada"}]}` instead of the reference `{"users":[{"name":"Ada"}]}`) for `array-map-value-field`, `array-flatmap-tuple`, and `flatmap-expression-body`, plus every other destructured-parameter fixture with an array/object-typed prop across the corpus (`array-flat`, `array-flat-depth`, `array-flat-infinity`, `array-flatmap-self`, `array-flat-dynamic-depth`, and more) — those previously fell to `interface{}`-backed `[]any`/`map[string]interface{}` and now bake through the typed struct/slice path instead.
  
  Also fixes a latent test-harness-only bug the widening surfaced: `test-render.ts`'s `buildGoPropsInit` convenience literal-builder (used only to seed the Go conformance harness's `main.go`, not shipped as part of the adapter) didn't recurse into a doubly-nested array VALUE when baking a typed slice literal, so a newly-concrete `[][]int` field (`{ rows }: { rows: number[][] }`, previously `interface{}`) received an untyped `[]any{…}` inner literal and failed to compile. `goTypedSliceLiteralFromArray` now recurses with the inner element type for a nested-array value, matching what the production adapter's own `typeInfoToGo` already did correctly.
  
  Every other adapter (Hono, ERB, Jinja, Twig, Xslate, Blade, Mojolicious, Rust/minijinja) was verified to emit byte-identical output for every fixture in the corpus — none of them key adapter behavior off a destructured prop's `TypeInfo` kind beyond primitive-vs-not, so the widened structural cases pass through unchanged.
  
  New conformance fixture `destructured-object-prop-nested` covers the shapes `#2676`'s three array-of-object fixtures didn't: a destructured prop that is itself a plain (non-array-wrapped) object type, with a nested array-of-primitives property and a nested object property, both newly resolvable.
- 032e6dd: A signal or memo whose name collides with the prop its own initializer derives from now seeds its SSR template variable from the RAW prop instead of the derived value (#2669)
  
  `extractSsrDefaults` builds its manifest map in three passes — prop entries, then signals, then memos — and the last two unconditionally overwrote a same-named prop entry, discarding its `propName`. The collision only arises in the bare-props-arg form (`function C(props: P)`), since `function C({ label })` alongside `const [label] = …` is a redeclaration error.
  
  Template-stash adapters lower such a signal to an in-template recompute that READS the stash variable as its input (the raw caller prop) and OVERWRITES it with the derived value under the same name — `{% set label = (label if (label is defined and label is not none) else 'Default') %}`. With `propName` discarded, the manifest consumer (`_derive_stash_from_defaults` and its per-language twins) seeded that variable with the DERIVED value, so the recompute saw a non-nullish value and kept it: a caller-supplied `label='Hello'` could never win, and the SSR body rendered `Default` while `bf-p` correctly carried `Hello`. A non-idempotent derivation was wrong even with no caller props at all — `createSignal((props.count ?? 1) * 2)` seeded with the evaluated `2` re-derived to `2 * 2 = 4`.
  
  Such an entry is now a prop entry (`propName` set, `value: null`), letting the template's own `?? <default>` guard supply the fallback and a caller-supplied prop win. This establishes an invariant consumers can rely on: a signal/memo entry carries `propName` if and only if it is one of these self-derivation collisions. A collision whose initializer does NOT read the same-named prop is unchanged.
  
  **Text::Xslate is the exception.** Kolon's `: my $x = …` is a fresh lexical already in scope inside its own initializer, so a self-referencing derived step cannot be lowered to an in-template recompute at all and the adapter skips it. Xslate therefore has nowhere to perform the derivation at SSR time: a caller-supplied prop passes through un-derived, and an absent prop now renders empty rather than the static default it previously reached by coincidence. That gap is declared in the adapter's published fixture divergences and tracked in #2679.
- 57d936b: The #2669 self-derivation fix now sees THROUGH a component-scope `const` sitting between a signal/memo's initializer and the prop it derives from, closing the gap found in review
  
  ```tsx
  'use client'
  import { createSignal } from '@barefootjs/client'
  export function C(props: { label?: string }) {
    const mid = props.label
    const [label, setLabel] = createSignal(mid ?? 'Default')
    return <span>{label()}</span>
  }
  ```
  
  #2669's fix (`referencesOwnProp` in `packages/jsx/src/ssr-defaults.ts`) only recognized a DIRECT `props.<name>` access in the initializer expression. One hop of pure indirection defeated it on both sides of the pipeline:
  
  - **Manifest**: `collectPropRefs` (both the self-derivation check and the bare-props-arg safety net that seeds a prop a signal/memo initializer reads, #1297/#2126) never looked through a local `const` — the `label` entry lost `propName` and fell back to `{ value: 'Default' }`, so a caller-supplied `label='Hello'` could never win.
  - **Template**: even with `propName` restored, `computeSsrSeedPlan` (`packages/jsx/src/ssr-seed-plan.ts`) classified the signal as `opaque` because `mid` (a component-scope const) wasn't part of its `baseScope` — no adapter emitted an in-template recompute at all, so an absent prop rendered permanently empty instead of falling back to `'Default'`.
  
  Both now resolve transitively through any chain of component-scope `const` locals (`collectPropRefsTransitive` on the manifest side; `resolveThroughLocalConsts`, reusing the same structural `inlineBinding` let-inline step `foldBlockToExpr` already performs for a block-bodied memo's own locals, on the seed-plan side) — never string splicing, per this repo's write-side rule. The seed-plan fix lives in the shared `computeSsrSeedPlan`, so every template-stash adapter's existing self-referencing-lowering handling (Jinja/Twig/Blade/Rust's re-read-before-reassign `{% set %}` semantics, Xslate's capture-before-shadow `: my $__bf_seed_*` lowering) picks it up with no adapter-side changes.
  
  **go-template**: the manifest/seed-plan fix applies equally, but the pre-existing #2683 props-struct field-name-collision bug (keyed on the signal's name colliding with its prop field, independent of how the initializer reaches that prop) still drops the derivation for the non-idempotent via-const shape — pinned in `render-divergences.ts` alongside the direct-access form #2683 already covers.
- @barefootjs/shared@0.31.10

## 0.31.9

### Patch Changes

- a4ef805: Fixed a JSX element passed at a non-`children` component prop position (e.g. `<Card header={<strong>Title</strong>}>`) rendering as HTML-escaped text on the client (`&lt;strong&gt;`) instead of the intended markup. The compiler now carries the assembled HTML through a runtime-checked brand from every producer emission (`renderChild` / `initChild` props) to the two consuming escape functions, so the receiving component's claim-plan `'markup'` slot renders it raw at both initial paint and reactive re-render, matching server-rendered output. Plain string props, and JSX passed via the `children` position, are unaffected.
- 2c16d6b: MathML-rooted `mapArray` / conditional-branch bodies now clone in the MathML namespace, porting the existing SVG synthetic-wrap fix (`<math>...</math>` instead of `<svg>...</svg>`) to MathML root tags (`mrow`, `mfrac`, `msup`, `msub`, `mn`, `mi`, `mtable`, ...). Previously a `.map()` or ternary body rooted at a MathML tag cloned as an `HTMLUnknownElement` in the xhtml namespace and rendered nothing. The runtime's `parseHTML` gained the matching MathML wrap for dynamically-inserted markup whose parent lives in the MathML namespace.
  - @barefootjs/shared@0.31.9

## 0.31.8

### Patch Changes

- b95ecdf: CSR `template:` lambdas now declare the env-signal getters (`createSearchParams()`) they reference, fixing a `ReferenceError` at template evaluation.
  - @barefootjs/shared@0.31.8

## 0.31.7

### Patch Changes

- 3745c4f: BF021's diagnostic no longer recommends a bare `/* @client */` as an escape for a method call on a host rich-typed prop (`Date`, `Map`, …) — following it compiled clean but crashed at hydrate with a `TypeError`, since the prop crosses the `bf-p` boundary as JSON with no type-aware revival. The suggestion now leads with pre-computing the value server-side, and for `Date`/`URL` (the two types whose `toJSON()` output round-trips through their own constructor) offers a genuinely hydrate-safe `/* @client */` form that explicitly revives the receiver first, e.g. `new Date(createdAt).toISOString()`.
- bbfe9a6: New diagnostic BF049: refuse at compile time when a prop provably typed as a JSON-unsafe host rich type (`Map`, `Set`, `BigInt`, `RegExp`, …) is used anywhere in the component's own client code (a handler, an effect), regardless of whether a method is called on it. Before this, only a _method call_ on such a prop in a template-lowered position was caught (BF021, #2273) — BF021 never analyzes handler/effect bodies at all, so a prop merely read there, or even method-called there (e.g. `data.get(...)` inside an `onClick`), still silently crossed the `bf-p` hydration boundary, where it either threw (`BigInt`) or de-serialized to `{}`/`null` with no diagnostic. `checkRichTypePropSerialization` (`packages/jsx/src/rich-type-refusal.ts`) is BF021's sibling for this "client-side use" shape.
- 345840a: Fix a `TypeError` at hydrate when a catalogued rich-type method call (e.g. `Date.prototype.toISOString`, or an explicit-locale `toLocaleDateString(...)`) appears inside a `/* @client */` expression or a reactive attribute binding. These sites used to splice the call's source text verbatim into the emitted client JS instead of routing it through the same `date`/`formatDate` runtime helper the static template and non-`@client` reactive text already use, so the receiver — which crosses the `bf-p` hydration boundary as a JSON-de-riched value — threw when the raw method was called on it.
- b893f99: Fix a SSR/CSR byte-parity violation where a `/* @client */` text expression on a bare destructured prop (e.g. `{/* @client */ createdAt.toISOString()}`) had its value inlined directly into the static/CSR client-JS template instead of being elided to an empty region like SSR. `irToComponentTemplateWithOpts`'s `'expression'` case now nests the same `clientOnly && slotId` / `markerless` elision branch `generateCsrTemplateWithOpts` already had.
- 77b0e3f: Fix a `ReferenceError` at hydrate when a destructured prop's only use in a component is inside a `/* @client */`-marked expression. The prop is now correctly extracted from `_p` before the client-side `createEffect` reads it.
  - @barefootjs/shared@0.31.7

## 0.31.6

### Patch Changes

- 6469e4c: `ConformancePin` gains an optional `unescapable?: { issue: string }` field, and every adapter's own `conformance-pins.ts` now declares it where a refusal has no verified escape yet (#2613).

  This is the declaration an adapter uses to say "I refuse this fixture and there is no working `/* @client */` (or other) escape for it yet, tracked here." It matters for adapter authors: the escape-coverage floor test derives its entire domain from `loadCompatAdapters()`, so **a new adapter package declares its own escape debt in its own `conformance-pins.ts` and needs no change to `@barefootjs/compat`**. Previously the equivalent ledger was a set of hardcoded `"adapterId/fixtureId"` strings inside a core test, which would have required editing core to land a community adapter.

  No runtime or emission behavior changes; this is a declaration surface only.

- 2004fc3: Fix a real SSR/CSR divergence in the compiled client JS for a bare (non-loop) `/* @client */` text expression: the standalone CSR template — `generateCsrTemplateWithOpts` in `packages/jsx/src/ir-to-client-js/html-template.ts`, used for `registerTemplate()`'s CSR fallback — never consulted `IRExpression.markerless` before emitting the `<!--bf:sN-->…<!--/-->` marker pair, so it kept the markers even where `client-only-elision.ts` had already decided (before either SSR or CSR generation runs) that the whole marker pair could be dropped. SSR already elided the marker pair correctly for this shape; a fresh (non-hydrating) CSR mount did not, and a hydrating mount claiming via `elidedPath` also embedded the extra dead marker comments. `generateCsrTemplateWithOpts` now emits nothing for a markerless `clientOnly && slotId` expression, matching SSR byte-for-byte and matching what `irToHtmlTemplate`'s own `markerless` check already did for its (different) domain (#2617).

  **Emitted-output effect**: any bare, non-loop `/* @client */` text expression compiled today loses two marker comments from its compiled client JS template (e.g. `<strong bf="s1"><!--bf:s0--><!--/--></strong>` becomes `<strong bf="s1"></strong>`). This is strictly a byte-size/parity fix — no behavioral change for hydration or fresh-mount rendering, since the claim plan already resolves this position via a precomputed child-index path (`elidedPath`), not a marker scan.

  `@barefootjs/jsx`'s escape-coverage-adjacent adapter packages (`blade`, `erb`, `go-template`, `jinja`, `mojolicious`, `rust`, `twig`, `xslate`) each drop `unescapable: { issue: '.../2613' }` from seven `conformance-pins.ts` entries (`fill-unsupported`, `find-typeof-predicate`, `some-typeof-predicate`, `every-typeof-predicate`, `reduce-typeof-body`, `reduce-right-typeof-body`, `flatmap-typeof-projection`) now that each fixture's `/* @client */` escape twin is a verified, CSR-conformant escape — declaration-only, no runtime behavior change on these packages themselves (their own SSR output was never affected by this bug).

- a2e5540: `ErrorSuggestion` gains an optional `escape?: ReadonlyArray<{ kind: EscapeKind }>` — the structured half of a refusal's suggestion (#2613, #2614). `EscapeKind` and `ESCAPE_SSR_COST` are exported from `@barefootjs/jsx` alongside it.

  This is what lets a tool answer "how does the user get out of this refusal?" without parsing prose. `suggestion.message` stays authoritative for humans — several sites have site-specific wording no enum should flatten — while `escape` is authoritative for machines, and `ESCAPE_SSR_COST` is the one place the trade each kind makes is defined (`'client-directive'` renders nothing at SSR until hydration; `'prop-precompute'` and `'rewrite'` keep full server output). Consumers surfacing an escape should surface its cost from that map rather than restating it, so the trade cannot be quietly dropped on the way to a user.

  The field is additive and one-way: it is populated at the BF101 refusal sites behind #2320/#2321 in every DSL adapter, and absent elsewhere. **Absent means "not declared yet", never "no escape exists"** — do not infer unescapability from its absence.

  Adapter authors: what you claim here is checked. `escape-coverage.test.ts` verifies that every kind a diagnostic claims is demonstrated by a conformance twin that actually compiles clean on the refusing adapter, so a claim can no longer outrun its proof.

  No emission or runtime behavior changes.

  - @barefootjs/shared@0.31.6

## 0.31.5

### Patch Changes

- 59cce78: Migrate the seven template-string adapters (Twig, Jinja, Blade, Xslate, Rust/minijinja, ERB, Mojolicious) onto `BindingScope` for loop-callback shadow guards (#2482 stage 2). Each adapter's ad-hoc device pair — a coarse whole-component shadow-name `Set` plus a ref-counted, position-accurate `Map<string, number>` (or, for ERB/Mojolicious, a single already-live map) — collapses into one threaded, immutable `this.scope: BindingScope`, entered/exited by reference around `renderLoop`'s body exactly like the Stage 1a/1b `ctx.scope` precedent in `jsx-to-ir.ts`. `IRLoop` already structurally satisfies `LoopBindingSource`, so `renderLoop` passes the loop node straight to `enterLoopRow`.

  This ends a real coarse/live drift: `resolveStaticLoopSource`'s `isNameShadowed` callback previously received the coarse whole-component set from five adapters (twig/jinja/blade/xslate/rust) but the live, position-accurate map from ERB/Mojolicious — same shared function, two different meanings depending on caller. All seven adapters now feed the same canonical, position-accurate predicate (`scope.asShadowPredicate()`). The five Twig-family adapters' `_resolveLiteralConst`/`_resolveStaticRecordLiteral` module-const-inlining guards are also canonicalized from a coarse whole-component exclusion to the position-accurate scope, matching ERB/Mojolicious's existing (already-correct) behavior: a same-named const outside any shadowing loop now inlines even when a same-named loop param exists elsewhere in the component — previously an accepted-but-imprecise trade-off, now fixed.

  `@barefootjs/jsx`: `lookupStaticRecordLiteral` (`augment-inherited-props.ts`) gains a required `isShadowed` guard parameter instead of leaving the shadow check to caller discipline — every one of the seven call sites now passes its threaded scope's `isBound` predicate.

- c8b0e95: #2482 Stage 4 (final): drive the binding-scope ratchet allowlist to its documented floor.

  Go adapter: `renderLoop`'s loop-array const lookup gains a `!this.scope.isBound(arrayName)` guard — an enclosing loop's own item param shadowing a same-named module const could previously misfire a false BF101 diagnostic. Narrow, real correctness fix.

  `@barefootjs/jsx`: internal only — `bf debug graph`'s `collectDomBindings` migrates its private loop-param Set onto `BindingScope` (18 occurrences, zero output change), and the internal `BindingEnvironment.loopParams` field (not part of the public surface) is renamed to `loopValueBoundNames` to say what it has actually carried since Stage 1a. Every remaining ratchet allowlist entry now carries a written FLOOR justification (no-live-scope prepasses, unrelated-domain `.find(` matches, accessor-payload structures), and the convention is documented in `spec/compiler.md` and `CLAUDE.md`.

- 54f130e: Keep the declarations that WRITE a mutable binding when that binding survives into an emitted SSR template (#2598). Reachability is seeded from the rendered JSX, which has already had client-only attributes stripped, so a handler reachable only through `ref={setRef}` (or `onClick={handleClick}`) is pruned — deliberate, since it is client-only. The hole was a `let` that outlives its writer: it survives because another surviving declaration reads it, leaving the template to declare and read a binding it never assigns, which TypeScript narrows to `never` at every guarded use (TS2339). `findReachableNames` now closes over writers of surviving mutable bindings, detected via the TS AST so a read, a comparison, or a property write through the binding does not count.
- b5cf855: Fix a `.map()` loop-body conditional whose condition bare-references a preamble-declared local (a pre-return `const` in the callback body) never re-evaluating when that local reads a signal/memo/reactive prop. Phase 1 now derives the condition's reactivity from the preamble local's own dependency set (`computePreambleReactiveNames`, transitive through earlier preamble declarations) and grants it the same `reactive` flag + slot id ordinary conditions get; Phase 2's `collectLoopChildConditionals`/`emitOuterConditional` got the `readsPreamble` bypass + preamble-re-run-in-getter treatment reactive attributes already had (#2447), the condition-position twin. A conditional whose preamble local is purely item-derived (no signal/memo/prop read) stays non-reactive, as before.

  Closes #2596

- a823e49: Fix a type-level emission defect surfaced by the `ui/` corpus type-check gate (#2573): the SSR no-op signal setter stub was declared as `(..._args: any[]) => {}`. Calling it with an updater function (`setBars((prev) => [...prev, bar])`) put that arrow in a rest-`any[]` argument position rather than a function-typed one, so `tsc` had no contextual signature to infer the arrow's own parameter from and flagged it implicit-any (`TS7006`).

  The stub now mirrors the real `createSignal<T>` setter's signature (`T | ((prev: T) => T)`, from `packages/client/src/reactive.ts`'s `Signal<T>`) whenever the signal's type is known — the same `SignalInfo.type` field the getter's own type assertion already reads — so updater-function call sites infer correctly. Falls back to the untyped rest-args stub when the type can't be resolved. Type-only — no change to rendered output or runtime behavior. Shared by every `JsxAdapter` subclass (Hono, the internal `TestAdapter`), so both benefit uniformly.

  Ratchets the `corpus-typecheck.test.ts` allowlist: `chart TS7006` drops from 34 to 16 (the remaining 16 stem from a distinct, deeper mechanism — SSR context values typed `unknown` — tracked separately in #2573).

- 05c00ab: Fix a type-level emission defect surfaced by the `ui/` corpus type-check gate (#2573): a generic component function's own type parameters (`function Flow<NodeType, EdgeType>(...)`) were dropped from the emitted `.tsx` SSR template. The function came out as `function Flow(...)` even though its props type annotation — and often its body — kept referencing the type parameter names verbatim (`props: FlowComponentProps<NodeType, EdgeType>`, `createFlowStore<NodeType, EdgeType>(props)`), so `tsc` reported `TS2304` ("Cannot find name 'NodeType'") at every such reference.

  `IRMetadata.typeParameters` now carries the source's type parameter list verbatim (per-parameter `node.getText()`, mirroring `ConstantInfo.typeAnnotation`'s #2589 precedent), and `HonoAdapter`/`TestAdapter` splice it between the function name and the parameter list. Type-only — no change to rendered output or runtime behavior. Non-generic components (the overwhelming majority) are unaffected.

  Ratchets the `corpus-typecheck.test.ts` allowlist: `xyflow TS2304` (7) drops to zero.

  - @barefootjs/shared@0.31.5

## 0.31.4

### Patch Changes

- 42ea62e: Migrate the client-JS emitter's loop-callback scope tracking onto `BindingScope` (#2482 stage 1b): `html-template.ts`'s CSR materialize template (`opts.loopBoundNames`) and `csr-substitute.ts`'s `csrSubstitute` now thread a `BindingScope` instead of an ad-hoc flat name set, so a `.map()` callback preamble local (#2447) shadowing a same-named module/component constant is no longer const-folded into the CSR-only hydrate template. Also guards `prop-handling.ts`'s `expandDynamicPropValue` / `expandConstantForReactivity` against the same class of bug for per-item reactive attribute effects (`reactivity.ts`'s loop-child collectors and `collect-elements.ts`'s loop-child conditionals) — a loop row binding (item / index / destructured / preamble) that shadows a component const no longer resolves to the outer const's value inside a per-row `createEffect`.
- 1961421: Re-anchor relative specifiers inside dynamic `import()` and `typeof import()` when emitting SSR templates (#2588). Those specifiers ride along inside declaration source text re-emitted verbatim (module-scope consts/functions, a component body's local handlers), so they never reach `metadata.templateImports` and were left pointing at the source file's directory — an unresolvable path once the template lands at a different depth, failing the backend bundler with `Could not resolve "…"`. Adds `rewriteDynamicImportsInSource` (TS AST + span splicing) to `@barefootjs/jsx`, applied by `HonoAdapter` alongside the existing static-import rewrite.
- 4212376: Fix `$`-containing identifiers (`$item`, `count$`, `a$b`) being silently dropped from reactivity/loop-param classification and accessor-wrapping — the compiler's `new RegExp(`\\b${name}\\b`)` identifier-reference heuristic treated an unescaped `$`as a regex anchor and, even escaped,`\b`doesn't recognize`$` as identifier-like, so a leading/trailing `$` broke the boundary match (#2592).
  - @barefootjs/shared@0.31.4

## 0.31.3

### Patch Changes

- 6be666e: Add `BindingScope`, the shared scoped binding-resolution service for loop-callback-bound names (#2482 stage 0). New public export only — no existing code path is migrated yet; a shrink-only ratchet test pins the current inventory of the six legacy ad-hoc scope mechanisms it will replace.
- 2677adf: Migrate the compiler's loop-callback scope tracking onto `BindingScope` (#2482 stage 1a) and bind `.map()` preamble locals into the scope, so a preamble-declared local shadowing a same-named module/component constant is no longer const-folded into every row. Adds `BindingScope.valueBoundNames()` for reactivity/slot classifiers.
- 35cd538: Preserve explicit `let` type annotations in emitted `.tsx` templates (function scope and module scope), fixing TS7034/TS7005/TS2339-on-`never` under strict (#2589).
  - @barefootjs/shared@0.31.3

## 0.31.2

### Patch Changes

- a732fd9: Fix two type-level emission defects surfaced by the `ui/` corpus type-check gate (#2573)

  - **`<svg>`-rooted component props** (icons, spinner): a new `SVGSVGAttributes`
    export (`@barefootjs/jsx`) gives components whose root is an `<svg>` a
    properly-narrowed `ref?: (element: SVGSVGElement) => void`, instead of the
    generic `HTMLBaseAttributes` whose `ref` targets `HTMLElement`. Spreading
    `HTMLBaseAttributes`-typed rest-props onto an `<svg>` element failed to
    type-check under `strictFunctionTypes` (`ref`'s param types are unrelated
    DOM interfaces) — every `IconXxx`/`Icon`/`Spinner` component's emitted
    `.tsx` template hit this (35 `TS2322` instances across the corpus). `ui/`'s
    `icon` and `spinner` components now extend `SVGSVGAttributes`. Type-only —
    no change to rendered output or runtime behavior.
  - **Uninitialized `let`/`const` locals lost their type annotation on emit**:
    `generateSignalInitializers` (`packages/jsx/src/adapters/jsx-adapter.ts`,
    shared by every JSX-runtime adapter incl. Hono) re-declared a local with no
    initializer (e.g. `let emblaApi: EmblaCarouselType | undefined`) as a bare
    `let emblaApi`, discarding the source's type annotation and forcing
    implicit `any` (`TS7034`/`TS7005`) wherever the local was later read. Now
    carries `ConstantInfo.type.raw` through when `preserveTypes` is set.
  - `ui/slider`: added an inline non-null assertion at the one genuine
    possibly-`undefined` read (`currentValue()` in `percentage()`) — TS can't
    see across `currentValue`'s own `isControlled() ? controlledValue() :
internalValue()` ternary that the controlled branch is only live when
    `props.value` (and so `controlledValue()`) is defined. Type-only.

  Ratchets the `corpus-typecheck.test.ts` allowlist: `icon TS2322` (34),
  `spinner TS2322` (1), `carousel TS7005` (2), `carousel TS7034` (1), and
  `slider TS2532` (1) all drop to zero. `chart`/`xyflow` entries are
  unchanged — untouched by this PR (tracked in #2573).

- 23c2d84: `_p` props-object keys are now uniformly the caller-facing property name (`sourceName ?? name`)

  Fixes aliased destructured props rendering empty on the CSR/hydration path
  (#2524 CSR half). A renaming destructure (`{ n: count }`) previously
  compiled to client JS reading `_p.count` — the LOCAL binding — while the
  caller always passes `n`, so the local binding hydrated to `undefined`
  and the corresponding slot rendered empty.

  Every `_p` producer and consumer is now keyed by the caller-facing name:
  the SSR `bf-p` hydration blob (Hono adapter), the generated `initXxx`
  props-extraction, the CSR `template:` lambda, controlled-signal sync,
  rest-spread exclude keys, and the `relocate()` prop-lift path. `sourceName
?? name` is an identity for un-aliased props, so every existing snapshot
  and fixture stays byte-identical — this is a rename-only fix.

- 18b9be8: Fix `layer-:` CSS layer prefixing dropping classes from a referenced class
  constant whose initializer carries TypeScript syntax (`as const`, a
  `satisfies`/`Record<...>` annotation, …). `applyCssLayerPrefixToFile`
  rewrote only `ConstantInfo.value`, but `preserveTypes` emitters (Hono)
  prefer `ConstantInfo.typedValue ?? value` when emitting a module-scope
  constant, so the type-carrying string it actually renders stayed
  unprefixed. `typedValue` is now prefixed in lockstep with `value` wherever
  a referenced constant is rewritten.
- d8add61: Go adapter: replace type-string/value-text regex parsing with structural typing (#2484)

  Two migrations, both scoped to keep generated Go byte-identical:

  - **Type resolution** (`tsTypeStringToGo`, `type-codegen.ts`): deleted the
    `t.endsWith('[]')` / `/^Array<(.+)>$/` regex branches. By the time a
    `TypeInfo` reaches `tsTypeStringToGo` (via `typeInfoToGo`'s `'interface'`
    case), `typeNodeToTypeInfo` has already normalised every array spelling
    (`T[]`, `Array<T>`, `ReadonlyArray<T>`) to `kind: 'array'` — the regex
    branches were dead code matching a shape that could never arrive. The
    function is now a plain local-struct/alias lookup. The same dead-code
    pattern was found and fixed in `resolveLoopDatumFields`
    (`go-template-adapter.ts`), which regexed a trailing `[]` off a loop
    item's `TypeInfo.raw` instead of reading `elementType` off an
    array-`kind` `TypeInfo`.

  - **Value-literal classification** (`numberPrimitiveGoType`,
    `inferTypeFromValue` in `type-codegen.ts`; `convertInitialValue` in
    `value-lowering.ts`; `parsedLiteralToGo` in `parsed-literal-to-go.ts`):
    each now prefers a caller-supplied `preParsed?: ParsedExpr` — the SAME
    default/initial value already parsed to structure (`SignalInfo.parsed`,
    `ParamInfo.parsed`) — over regexing the value's source text
    (`/^-?\d+\.\d+$/`, `value === 'true'`, quote-swapping). `ParamInfo.parsed`
    is a new field (`packages/jsx/src/types.ts`), attached by the analyzer
    (`packages/jsx/src/analyzer.ts`) via `tsNodeToParsedExpr` on a destructured
    prop's own default-value AST node — mirroring the existing
    `SignalInfo.parsed` convention, no re-parsing of already-stringified text.
    `typeInfoToGo` grew a `preParsed` parameter threaded from every caller that
    has a structural counterpart for its `defaultValue`/`initialValue`
    (signal/prop struct-field typing, memo type inference, prop-type
    overrides, boolean-memo detection).

  Text-based fallbacks remain ONLY where no structural counterpart exists yet
  (a caller passing `preParsed: undefined` because `tsNodeToParsedExpr`
  doesn't cover that value's shape) — each is commented as a fallback and
  names the caller relationship (`typeInfoToGo`'s two callers-with-no-parsed
  paths, `convertInitialValue`'s per-primitive text branches).

  No behavior change: Go adapter conformance and adapter-tests suites pass
  unchanged.

- 2e8972e: Inlining a `Record` const into a JSX binding no longer re-exposes an
  unnarrowed index. The IR's lookup key is type-stripped source text, so a
  narrowing assertion written at the use site
  (`strokePaths[name as keyof typeof strokePaths]`) was gone by the time the
  record's cases were folded into the emitted `.tsx`, leaving the literal's
  exact key set indexed by the binding's full union — TS7053 in any consumer
  that type-checks its compiled templates. The inlined object literal is now
  annotated `as Record<string, string>` for adapters that preserve types, on
  both emit paths (element attributes and the component-prop values that get
  collapsed to a JS expression at IR construction time). The three
  byte-identical copies of the template-part renderer behind those paths are
  now one module. Type-only — no emitted-JS or rendered-HTML change.
- 14a85ae: A `'use client'` file where a component referenced a same-file sibling
  whose body is a multi-return JSX dispatch (`switch` / `if`-`else` chain,
  e.g. a `NavIcon` helper dispatched over an icon name) previously compiled
  with zero diagnostics, but the sibling produced no template — the compiler
  silently dropped it, and the emitted `renderChild`/`initChild`/
  `createComponent` call threw `ReferenceError: <Name> is not defined` at
  SSR/hydrate time (#2556).

  Root cause: `listComponentFunctions`'s #932 "preserve verbatim helper"
  bypass only applies to non-`'use client'` files. In a client file the
  multi-return sibling is instead asked to compile as a standalone
  component, and a top-level `switch` dispatch (unlike an `if`/`else`
  chain, which #1401 folds into a conditional template) is preserved as a
  verbatim init statement rather than yielding a template — so
  `compileMultipleComponents`'s Pass-1 loop silently skips it while the
  referencing sibling's IR still points at the dropped name.

  New diagnostic **BF048** detects this structurally, from the IR
  component-reference graph, and fails the compile instead of shipping the
  silent `ReferenceError`. Non-`'use client'` files (where #932's verbatim
  preservation applies) and siblings whose multi-return body does compile
  (`if`/`else` chains, #1401) are unaffected.

- 664cffe: Fix controlled `<select>` losing its selection when an index-keyed
  `.map()`-rendered `<option>` loop reorders (#2466).

  `lowerFormControlValueSsr` (`jsx-to-ir.ts`) already distributed
  `selected={(value) === 'opt'}` onto statically-valued `<option>`s (#2464);
  a `.map()`-rendered `<option>` with an EXPRESSION value (`value={o.id}`,
  the shape every loop row uses) was left unhandled and silently froze at
  its SSR-time `selected` state. Reversing an index-keyed loop (`key={i}`)
  never moves the physical `<option>` nodes — `applyItem` rewrites
  `option.value` and its label text in place — so the previously-selected
  DOM node kept `selected` while the item underneath it changed, and
  `select.value` drifted from the controlled signal.

  `selected` is now distributed onto a loop-row `<option>` too, compared
  against the option's own value EXPRESSION (`(value) === (o.id)`) rather
  than a `JSON.stringify`'d literal. That makes it an ordinary per-row
  reactive attribute (a boolean DOM-property write, `isBooleanAttr`), so it
  rides the loop's existing per-row reactive-attribute machinery —
  `applyItem` (row rewritten under a stationary key) and `applyOuter` (the
  controlled signal itself changes) both recompute it, alongside the eager
  `mapArray` row effect for loops outside the lazy-row gate. Keyed loops
  (`key={o.id}`) were already correct (the DOM node itself moves) and are
  unaffected.

  New coverage: a compiler unit pin (`form-control-value-ssr.test.ts`)
  asserting `selected` rides both `applyItem` and `applyOuter` for an
  index-keyed loop, and a new `select-loop-selected` adapter-conformance
  fixture (SSR `expectedHtml` generated from the Hono reference, also
  exercised by `csr-conformance.test.ts`).

- 1c38212: Template-adapter SSR seeding now honors an aliased destructured prop's caller-facing key (#2524 SSR half)

  A renaming destructure (`{ n: count }`) keys template variables by the LOCAL
  binding (`count`, correctly — the template body reads `count`) but the
  caller only ever supplies the CALLER-facing name (`n`). `extractSsrDefaults`
  already emitted that mapping as `SsrDefault.propName`
  (`{"count":{"propName":"n","value":null}}`), but nothing consumed it: every
  template-string adapter's conformance harness (and 3 shipped production
  sites) either discarded `propName` outright or keyed its seeding loop off
  the local name, so a renamed prop's caller value was silently dropped and
  the slot rendered its static default (`null`/`undefined`/`0`) instead.

  - New shared helper `deriveStashFromDefaults` (`@barefootjs/jsx`) — the TS
    twin of the runtime `derive_vars_from_defaults` /
    `_derive_stash_from_defaults` family that already ships in the Ruby,
    Python, PHP, Perl, and Rust runtime ports. For each defaults entry, prefers
    `props[propName]` when the caller supplied a non-nullish value, else the
    static fallback; `isRestProps` entries pass the caller's assembled rest bag
    through; propName-less entries (signal/memo locals) always use the static
    value.
  - All 7 template-string adapters' conformance harnesses (blade, erb, jinja,
    mojolicious, rust/minijinja, twig, xslate) now derive both root-level and
    child-component seeding through this helper (or the matching PRODUCTION
    runtime function, when the harness already drives one) instead of
    hand-flattening `SsrDefault.value`. Child-defaults seeding now carries the
    FULL `{value, propName?, isRestProps?}` shape into the generated render
    script/payload and resolves it per-call against the real caller props, the
    same way `@barefootjs/erb`'s harness already did.
  - Rest-bag "keep" sets (which caller-supplied keys are declared params vs.
    undeclared extras routed into `...rest`) now key off `sourceName ?? name`
    (the caller-facing spelling) instead of the local binding.
  - Three shipped PRODUCTION sites had the same defect class and are fixed
    too: `@barefootjs/rust`'s runtime (`register_components_from_manifest`
    used to flatten `ssrDefaults` with an EMPTY props document at
    registration time, before any caller was known — resolution now happens
    per-call, inside `render_child`, against the real caller props);
    `@barefootjs/mojolicious`'s plugin (`before_render` hook's top-level
    stash seeding); and `@barefootjs/cli`'s Text::Xslate scaffold
    (`app.psgi`'s `ssr_defaults`/`render_component` helpers). All three now
    route through the corresponding runtime's `derive_stash_from_defaults` /
    `_derive_stash_from_defaults`.
  - `Barefoot\BarefootJS::deriveStashFromDefaults` (`@barefootjs/php`) is now
    `public` (was `private`) so the blade/twig conformance harnesses — and any
    caller composing a render by hand, mirroring the Ruby port's own public
    `derive_vars_from_defaults` — can route through the real production logic
    instead of re-deriving it.

  `sourceName ?? name` is an identity for every un-aliased prop, so the rename
  visibility fix itself has no effect on the non-aliased corpus. The merge
  ORDER flip that makes `propName` resolution possible (defaults-derived
  `extra` now applies LAST, over the caller's raw props, instead of first)
  does have two deliberate, narrower behavior changes even for non-aliased
  props — both intentional alignments with the semantics every other runtime
  port (`derive_vars_from_defaults` / `_derive_stash_from_defaults` /
  `derive_stash_from_defaults`) already had, not regressions introduced here:

  - A caller prop passed as explicit `null`/`undefined` now loses to the
    static default, instead of the explicit nullish value winning. This
    matches `deriveStashFromDefaults`'s (and every runtime port's)
    "present and non-nullish" check on `props[propName]` — a flat
    `{...defaults, ...callerProps}` merge can't express that distinction (any
    own key wins, nullish or not); routing through the shared helper can.
  - A caller prop whose name collides with a `propName`-less entry (a
    signal/memo local, e.g. a prop happens to be named the same as an
    internal signal getter) now loses to the signal/memo's static value
    instead of overriding it — `propName`-less entries are, by construction,
    never sourced from `props` in any port; a flat merge accidentally let a
    same-named caller prop shadow one anyway.

  Both changes only bite an existing caller relying on one of these two
  narrow, previously-inconsistent-with-every-other-port behaviors; the common
  case (a caller prop with a concrete, non-nullish value and no name
  collision with an internal signal/memo) is unaffected. Graduates the
  `aliased-destructured-prop` / `composite-row-child-aliased-prop`
  render-divergence pins for all 7 adapters (erb graduates
  `aliased-destructured-prop` only — its child-seeding path was already
  correct). Go's `go run` exit-1 failure (#2525) is untouched by this change
  and stays pinned.

- aa32f66: Emitted templates now preserve the source module's shape: type
  declarations, module-scope constants, and module-scope functions are
  emitted at module scope, once per file, in source order — exported and
  non-exported together. Previously type declarations were re-emitted per
  component while values were localised into each component body, a
  structural mismatch behind a family of consumer type-check breaks: a type
  alias querying a localised const (`keyof typeof strokePaths`) failed
  TS2304 and silently widened to `string | number | symbol`; the same query
  in a props annotation did the same through the synthesized hydration
  alias; types shared by several components were redeclared per component
  (TS2300); an exported type no component referenced was pruned from the
  template entirely (TS2305 on the consumer's `import type`); and exported
  consts were emitted below non-exported readers (a module-load TDZ crash).
  Declarations flagged module-level by the analyzer but actually closing
  over component state are demoted back into the body by the same
  reachability fixpoint the client bundle uses. Multi-component files merge
  their module-scope blocks with top-level-statement dedup. Across the
  compiled `ui/` corpus this removes 286 of 447 consumer-visible type
  diagnostics with zero new ones, and a new corpus type-check gate
  (`corpus-typecheck.test.ts`) holds that line. Rendered HTML is unchanged.
  - @barefootjs/shared@0.31.2

## 0.31.1

### Patch Changes

- @barefootjs/shared@0.31.1

## 0.31.0

### Minor Changes

- 3a44cd2: Emit `<link rel="modulepreload">` hints for a component's transitively-shared chunks

  A compiled template registers exactly ONE script — the component's own entry:

  ```js
  registerComponentScripts([
    "/integrations/hono/static/components/assets/TodoApp.tsx-CtatJ74J.js",
  ]);
  ```

  But that entry is not a leaf. Vite's build manifest for the same component says:

  ```json
  "../shared/components/TodoApp.tsx": {
    "file": "assets/TodoApp.tsx-CtatJ74J.js",
    "imports": ["_index-xrhpkKRC.js", "../shared/components/TodoItem.tsx"]
  }
  ```

  and `TodoItem.tsx` in turn imports `_index-xrhpkKRC.js` (the shared runtime
  chunk, a leaf). So the browser's real load sequence was two sequential waves:

  1. fetch + parse `TodoApp.tsx-<hash>.js`
  2. only now discover, and fetch, `TodoItem.tsx-<hash>.js` and `index-<hash>.js`

  Nothing emitted a `modulepreload` hint anywhere in the repo, so wave 2 always
  cost a full extra round trip. On localhost that is invisible — which is
  exactly why the benchmark suite does not catch this win — but on a
  100ms-RTT connection it is 100ms of dead time before an island can hydrate.

  `AdapterGenerateOptions.preloadAssets` (a sibling of `scriptAssets`) carries
  an ordered, fully-resolved list of the entry's transitive chunk URLs,
  excluding the entry's own file. `@barefootjs/vite`'s `resolvePreloadAssets`
  resolves it from the build manifest by walking `entry.imports`
  breadth-first (deterministic order, deduped, cycle-safe) — deliberately NOT
  following `dynamicImports`, since a dynamic import is by definition not
  needed for first paint. Every adapter emits a `<link rel="modulepreload"
crossorigin href="…">` immediately before its `scriptAssets` registrations,
  in each adapter's own native form. `undefined` means "no preload
  information" (emits nothing); `[]` means "resolved, nothing to preload"
  (also emits nothing) — the same `undefined`/`[]` distinction `scriptAssets`
  already draws. `skipScriptRegistration` still wins over both unconditionally.

  In dev, Vite serves unbundled modules with its own on-demand dependency
  pre-bundling — there is no stable, hashed chunk graph to preload, so
  `preloadAssets` is always `[]` there.

  Purely additive: with `preloadAssets` unset (the default) every existing
  caller keeps byte-identical output.

  ## How the other eight get it

  They don't emit script tags inline — they call a collector
  (`bf.register_script(...)`) whose output the app's layout renders elsewhere.
  So the preloads travel the same path: a `register_preload` collector in each
  of the six native runtimes (Rust, PHP, Ruby, Perl, Python, Go), with its own
  dedup set, and the EXISTING script-render helper extended to emit the
  `<link rel="modulepreload" crossorigin>` tags ahead of the
  `<script type="module">` tags it already emits. Extending that helper is what
  keeps this non-breaking: no integration's layout changes.

  The adapters emit a no-output register statement, never a literal `<link>` —
  `{% set %}` produces nothing, while a `<link>` element renders and would
  inject a node before the component's root, breaking hydration's DOM claim
  paths.

  An app that also threads the collector into its child renderers (two lines
  mirroring the `_scripts`/`_script_seen` threading already there) gets hints
  for chunks registered inside a child too. Skipping that keeps the app
  working, just with fewer hints — verified against four integrations left
  unmodified on purpose (fastapi, sinatra, xslate, gin), all green.

- 844ce9c: Remove the externals-importmap subsystem — `renderImportMapHtml`, `BfImportMap`, `TemplateAdapter.importMapInjection`

  `BfImportMap`'s built-in default mapped `@barefootjs/client` to
  `<base>/barefoot.js`. After the Vite migration no `barefoot.js` exists in
  any build output — the runtime is a content-hashed shared ESM chunk — so
  the component's default output pointed at a URL that never existed. It had
  zero production callers, and `renderImportMapHtml` had exactly one caller
  (`BfImportMap`) besides its own contract test. Every importmap the repo
  actually emits (`site/core/renderer.tsx`, `site/ui/renderer.tsx`, the CSR
  and xyflow docs examples) is, and always was, hand-written — this subsystem
  was dead weight pointing at broken output.

  This is a **breaking** change, bumped as a MINOR, not a major: BarefootJS is
  pre-1.0 (0.31.x), where a minor is the breaking-change slot under semver's
  §4, and 1.0 is a stability commitment this release does not make.

  ## Removed

  - **`@barefootjs/jsx`**: `renderImportMapHtml`, `ImportMapManifest`,
    `ExternalsManifest`, and the `./import-map` export subpath.
    `TemplateAdapter.importMapInjection`.
  - **`@barefootjs/hono`**: `BfImportMap` and `BfImportMapProps` from
    `@barefootjs/hono/app`. `BfScripts` and `BfDevReload` are unaffected.
  - **`importMapInjection` declarations** on every adapter that had one:
    blade, erb, go-template, hono, jinja, mojolicious, rust, twig, xslate.
    None of them read the field — only the adapter-tests contract test
    (also removed) did.

  ## Corrected alongside it

  `@barefootjs/router`'s `defaultRehydrate` / `defaultDispose` keep
  `'@barefootjs/client/runtime'` in a _variable_ so bundlers cannot resolve it —
  that is what keeps the client runtime an optional peer for a static-shell
  site. The comment there said the browser resolves it "through the page's
  import map", and the error message told users to make sure the runtime was
  "mapped in the page's import map". Neither is actionable: nothing emits such
  a map, and `BfImportMap` would have mapped that specifier to
  `<base>/barefoot.js`, which does not exist. The fallback is unreachable in a
  correctly-wired app anyway — `setupStreaming()` installs the
  `__bf_hydrate_within` / `__bf_dispose_within` seams the code checks first.
  The message now names that call instead.

  ## What to do instead

  An app that deliberately externalizes a dependency
  (`build.rollupOptions.external`) and loads it from a CDN hand-writes its
  own `<script type="importmap">`, the same way every importmap this repo
  actually ships already does. See `docs/core/advanced/xyflow-browser-bundle.md`
  for a worked example, including the two correctness rules that used to live
  only in the deleted `renderImportMapHtml` (escaping `<` inside the importmap
  JSON; `crossorigin` on a cross-origin `modulepreload`) — both now documented
  there, where the hand-written pattern is actually taught.

### Patch Changes

- 09bf535: Accept a caller-resolved script URL list via `AdapterGenerateOptions.scriptAssets`

  Adapters computed their client-JS `<script>` URLs at codegen time from two
  adapter-construction options — `barefootJsPath` for the shared runtime and
  `clientJsBasePath + name + '.client.js'` for the component itself. That
  computation bakes in three assumptions a bundler-driven pipeline breaks: that
  the URLs are knowable before bundling (they are content-hashed after), that
  there are exactly two of them (a dev-server client script makes three, a
  server-only component zero), and that the runtime is a separately-registered
  script (as an ESM import of a shared chunk it is not registered at all).

  `scriptAssets` is an ordered list of fully-resolved absolute URLs, supplied
  per-generate, that each adapter emits as one module-script registration per
  entry in its own native form — `{{.Scripts.Register "…"}}` for Go templates,
  `<%- bf.register_script('…') -%>` for ERB, `@php($bf->register_script('…'))`
  for Blade, and so on. The caller owns all resolution.

  Precedence: `skipScriptRegistration` still wins unconditionally; then
  `scriptAssets` when present; then today's computed paths. `undefined` means
  "fall back to the legacy computation" and is distinct from `[]`, which means
  "this component needs no scripts at all".

  Purely additive — with `scriptAssets` unset every existing caller keeps
  byte-identical output, which the unchanged conformance-fixture corpus
  confirms.

- 8b2673f: Share one ts.Program across every compile in the Vite plugin — and unblock Reactive<T>-brand components from building through it at all

  Type-based reactivity detection (Reactive<T> brand classification, the
  BF023/BF024 nullable-loop-key check) needs a `ts.TypeChecker`. The plugin
  never passed `CompileOptions.program`, so every type-needing file paid its
  own `ts.createProgram` inside `compileJSX`'s per-file fallback — and the
  dominant cost of that call is constructing the lib.d.ts/node_modules type
  graph, not parsing the one source file (~500-800 ms per call regardless of
  file size; 36-52 s extrapolated across site/ui's 67 type-needing files).
  Worse than slow: a file importing a Reactive<T>-branded package
  (`@barefootjs/form`) got BF050 at severity `error` without a shared
  Program, and the plugin throws on error diagnostics — such a file could
  not build through the plugin at all.

  `@barefootjs/vite` now maintains a `CorpusProgramManager`: one Program
  whose roots are every discovered file that `needsTypeBasedDetection` says
  needs a checker, built once per pass and passed to every compile (both the
  cached canonical compile and the eager pass's scriptAssets recompile).
  Watch-mode rebuilds go through `ts.createProgram`'s `oldProgram`
  incremental path, and in-memory content that diverges from disk falls back
  to a virtual single-file Program rather than ever handing the analyzer a
  Program it would reject. Measured on the site/ui corpus: 11.2 s for the
  67-file type-needing subset (seed + compile) versus 36-52 s extrapolated
  per-file, with zero per-file Program creations.

  `@barefootjs/jsx` fixes two defects the same measurement surfaced:

  - **BF050 single/multi asymmetry**: the multi-component path pre-builds a
    per-file Program to amortize it across siblings and passed it down as if
    the caller had supplied it, suppressing BF050 — so the same brand import
    failed in a single-component file but silently relied on the per-file
    fallback in a multi-component one. BF050 now keys off whether the CALLER
    supplied `options.program` (`analyzeComponent`'s new `programIsShared`
    parameter), in both paths, and a multi-component file reports it once
    rather than once per sibling.
  - **Stale-Program rebuild storm**: when an upstream rewrite
    (`preprocessInlineJsxCallbacks`, #1211) makes a caller-supplied Program
    stale, the analyzer silently discarded it PER COMPONENT and rebuilt a
    per-file Program each time — 14 rebuilds ≈ 30 s on site/ui's
    `xyflow-demo.tsx` alone. The multi-component path now detects the
    staleness up front and builds ONE per-file Program for the rewritten
    source, shared by every sibling.

- ad323bd: Stop the file-scoped registry key from leaking into CSR `bf-s` scope IDs

  Under CSR a non-exported component rendered `bf-s="ToggleItem__be083511_jepihw"`
  — a doubled underscore and an 8-hex segment ahead of the usual random suffix —
  where the eighteen SSR integrations render the documented `ToggleItem_abc123`.

  The hash is deliberate and stays: `nameForRegistryRef` rewrites the registry
  key of a **non-exported** component to `Name__<8hex>` so two files each
  defining a private component of the same name can't overwrite each other in
  the one global registry. That key is an internal disambiguator. `bf-s` is a
  documented contract that `integrations/shared/e2e/toggle.spec.ts` asserts, so
  CSR was the side in the wrong.

  Root cause was one line in `hydrate()`:

  ```ts
  def.name = name; // name is the registry KEY
  ```

  `ComponentDef.name` exists for exactly this — its docstring reads "Used for
  scope ID generation" — but `hydrate()` overwrote it with the key. The line
  predates file-scoping, when the key and the display name were always the same
  string. It is now `def.name ??= name`, keeping the minification fallback while
  respecting a compiler-supplied name.

  Alongside it: the two runtime sites that built scope IDs straight from the key
  (`renderChild`, `createComponent`) now read `def.name`, and the compiler emits
  `name: '<plain>'` on the def whenever it file-scopes the key.

- d7779d0: Stop the emitted init function from eagerly reading props it never uses.
  `emitPropsExtraction` mirrored the component's destructuring for every
  prop the reference graph marked as used — including template-only
  references like `{children}` — and props arrive as getters over the
  parent's reactive state, so a stray `const children = _p.children` in a
  wrapper's init evaluated a slot-children getter that INSTANTIATES child
  components. The duplicate instance attached a second event listener next
  to the parent's own `upsertChild` wiring: a Label-wrapped Checkbox's
  toggle cancelled itself out. A final AST pass
  (`pruneUnusedPropExtractions`, mirroring `resolveFinalImports`'s shape)
  now removes extraction consts the init body never references. The legacy
  site pipeline masked this by registration order; Vite's ESM import order
  (children registered before the parent's init runs) made it bite.
- c51638e: Add `@barefootjs/vite`: a Vite plugin that takes over the client-asset half of `bf build`

  `bf build` currently owns the whole bundler job itself — esbuild invocation,
  externals/importmap, vendor chunk splitting, content hashing, tree-shaking,
  relative-import resolution, build caching (`packages/cli/src/lib/build.ts`,
  2400+ lines). `@barefootjs/vite` hands all of that to Vite/Rollup and keeps
  BarefootJS focused on its actual job: JSX → (template, client JS). The
  public surface is three options — `adapter`, `components`, `templates` —
  everything else (`minify`, `outDir`, content hashing, externals, chunk
  splitting, `base`) is stock Vite config the user already knows.

  Two engines, sharing one content-hash-keyed compile cache so no file is
  compiled more than necessary:

  - a **graph pass** (`transform`, `enforce: 'pre'`) — Rollup visits `.tsx`
    modules reachable from `build.rollupOptions.input` (every `'use client'`
    component under `components`); this plugin compiles each one and hands
    back plain client JS, which survives Vite's built-in esbuild pass
    untouched and gets bundled, hashed, tree-shaken, chunked, and minified
    like any other module. A `resolveId` shim maps the compiler's
    `./foo.client.js` sibling-import specifier (emitted only for relative
    imports of client-signal-exporting modules) back to the real `./foo.tsx`
    — alias imports need no shim, `resolve.alias` already resolves them.
  - an **eager pass** (`writeBundle`) — walks every `.tsx` under `components`
    directly, not via Rollup's module graph. Server-only components (no
    `'use client'`) never appear in that graph at all (nothing imports them
    as a script) but still need a template — this pass is the only place
    that happens, and it runs in `writeBundle` specifically because Vite's
    manifest (`build.manifest`, forced on) is only final once Rollup has
    hashed every output filename. For each `'use client'` component, its
    entry's real hashed URL is resolved from the manifest and passed as
    `AdapterGenerateOptions.scriptAssets` (see the `adapter-script-assets`
    changeset) so the emitted template registers the actual, `base`-prefixed
    built asset — never a shared-runtime script tag, since the runtime now
    arrives as an ESM import of a shared chunk the browser follows on its
    own.

  `@barefootjs/jsx`: `CompileOptions` gains `scriptAssets?: string[]`,
  threaded straight through to `adapter.generate()`. `AdapterGenerateOptions
.scriptAssets` shipped in the prior PR, but nothing between it and
  `compileJSX`'s callers existed to reach it — this closes that gap. Plain
  resolved data forwarded unchanged, not a rewrite hook.

  `@barefootjs/client` is deliberately left WITHOUT a `sideEffects: false`
  declaration. Adding one looks correct — and Rollup does tree-shake the
  runtime down to just the exports a project uses, verified against a real
  `vite build` — but it breaks the package's own build: `bun build
./src/index.ts --external '@barefootjs/client/reactive'` then drops the
  external re-export's import while keeping the `export { … }` list, so
  every name in `dist/index.js` becomes "not declared in this file" and
  every downstream consumer fails to load. Tree-shaking already works
  without the field; do not re-add it without fixing `build:js` first.

  Out of scope for this change (tracked as follow-ups): the dev server /
  HMR / full-reload story (`configureServer`), migrating the 19
  `integrations/*` example apps, and combining per-file adapter `types`
  output (e.g. Go's Props structs) into one backend-native file (Go's
  `components.go` combination — deduped `package`/import header plus a
  shared `randomID` helper — lives entirely in `@barefootjs/go-template`'s
  `barefoot.config.ts` factory today; this plugin has no equivalent hook
  yet, so it writes each component's raw `types` fragment to its own
  `.types` file next to its template instead of combining them).

  - @barefootjs/shared@0.31.0

## 0.30.6

### Patch Changes

- @barefootjs/shared@0.30.6

## 0.30.5

### Patch Changes

- f503921: Fix a signal/memo initializer shaped as a `.map(cb).join(sep)` chain (or a `+`-concatenation over one, e.g. `title + ':' + items().map(t => t.a).join(',')`) not seeding on Go SSR (#2492). The shared analyzer's `inferTypeFromValue` heuristic didn't special-case a trailing `.join(...)` suffix, so a signal ending in `.join(...)` mistyped as `array` (from the leading `[`) instead of `string`, producing a `nil` Go slice that stringifies as `[]`; it now yields `string` before the array check runs, affecting every adapter's type inference. On the Go template adapter, `computeMemoInitialValueOrNull`'s hand-matched memo-shape catalogue had no arm for a `.map().join()` chain (or the fixture's composite `+`-concatenation over one), so it fell through to the Go zero value (`""`); a signal's own `.map().join()` initializer landed in `convertInitialValue`'s new `string` branch with the same gap. Both now lower through a new `mapJoinChainToGo`/`matchMapJoinChain` pair (`value-lowering.ts`) that emits `bf.Join(bf.MapEval(...))`, reusing the existing runtime evaluator functions — no new Go runtime code. Graduates the `callback-param-shadows-prop` pin in `render-divergences.ts`.
  - @barefootjs/shared@0.30.5

## 0.30.4

### Patch Changes

- @barefootjs/shared@0.30.4

## 0.30.2

### Patch Changes

- @barefootjs/shared@0.30.2

## 0.30.1

### Patch Changes

- ea054b9: Close two loop/callback scope holes found by the #2482 name-resolution audit: `rewriteBarePropRefs` is now scope-aware (a nested callback parameter sharing a prop's name no longer produces the syntactically invalid `.map((_p.x) => …)` in the client bundle — discovery and application both carry a binding stack, so mixed expressions rewrite exactly the genuine outer references), and `tryResolveTemplateSpanFromConst` no longer folds a module/component const into a `${IDENT}` / `${IDENT[KEY]}` template span when the identifier is bound by an enclosing `.map()` callback (every row used to render from the frozen outer const).
  - @barefootjs/shared@0.30.1

## 0.30.0

### Patch Changes

- d95eb19: Fix scope id derivation for a child component nested inside a dynamic loop row

  A component nested below a loop row root (e.g. `<li><Badge/></li>` inside
  `{rows().map(row => <li>…</li>)}`) now derives its `bf-s` scope id from
  `<parentScope>_<slot>`, matching the Hono reference, instead of getting a
  freshly randomized `Name_<id>` on every other adapter and on CSR. A row-root
  component (`{rows().map(row => <Row/>)}`) is unaffected — it keeps its own
  randomized id.

  The fix is IR-driven: a new `IRComponent.loopItemRoot` flag (set once, in the
  loop-IR builder, only on a DIRECT loop-body member) backs a single shared
  predicate, `derivesScopeFromSlot()`, that every backend now consults instead
  of a mutable "am I inside a loop" flag that couldn't distinguish a row root
  from a component nested below it. Hono's own `renderComponent` branch
  selector is refactored onto the same IR flag, so the policy is expressed once
  rather than approximated per adapter.

  On the client runtime, `createComponent`/`materializeComponent` now derives a
  slotted component's own scope id from its mount slot. (A companion fix in
  `renderChild` — pushing that derived scope while its template evaluates, so a
  THIRD composition level derives its own scope instead of collapsing onto the
  second — was tried but reverted: it collided with `comment: true` wrapper
  transparency, e.g. a `renderNode`-style callback prop, whenever the wrapped
  component's own first slot id coincides with the wrapper's slot number.
  `grandchild-composition` stays a known limitation.)

  Since a slotted child was previously unreachable by the primary
  `(bf-h, bf-m)` SSR-scope lookup on every non-Hono adapter, this also fixes a
  latent SSR-hydration bug: such a child was silently never initialized on the
  client.

  Graduates the `composite-row-child-component` conformance fixture (still
  skipped on Go — that adapter's divergence is a different failure, tracked in
  #2445) and the `composite-row-child-component` CSR conformance skip.

  Fixes https://github.com/piconic-ai/barefootjs/issues/2444.

- aec34fa: Signal-conditioned early returns lower to the root-ternary branch-switch plan (#2463)

  `if (loading()) return <A/>; return <B/>` is semantically the root ternary
  `return loading() ? <A/> : <B/>`, and the `IRIfStatement` contract in
  `spec/compiler.md` says the client JS handles all branches and switches at
  runtime. Before this fix the statement form emitted no branch-switch effect —
  the setter fired and nothing subscribed, so the UI could never leave the
  SSR-rendered branch — and the CSR `template:` lambda referenced the
  init-scoped signal (a `ReferenceError` on CSR mount; the last non-#2075
  entry in the adapter-tests scope-gate ledger).

  A conditional-return chain whose conditions all CALL signal/memo getters and
  that declares no branch-local scope variables is now built as the same
  `IRConditional` chain the root ternary produces, wrapped in the synthetic
  `display:contents` scope element — so the `insert()` plan, per-branch
  templates/event bindings, and template-scope signal substitution all apply
  unchanged, and the runtime branch-swap behavior is the ternary machinery
  that existing coverage already exercises.

  Deliberately narrow: prop-conditioned or static chains, and chains with
  branch-local declarations (`#1409`/`#1414` machinery), stay on the
  IRIfStatement path byte-for-byte. The `signal-early-return` fixture
  graduates from the scope-gate ledger and its `expectedHtml` is regenerated
  to the wrapper form.

- 6d66a61: Fix three CSR-template scope leaks (#2468) — init-scoped bindings no longer reach the module-scope `template:` lambda

  The `hydrate('X', { template: (_p) => ... })` lambda runs at module scope, so
  any init-scoped identifier it references is a guaranteed `ReferenceError` on
  CSR mount. The adapter-tests client-JS scope gate inventoried three silent
  emission paths that leaked them; all are fixed:

  - **Memo bodies inlined into the template** kept bare destructured-prop refs
    (`(value * 10)` instead of `(_p.value * 10)`). `MemoInfo` now carries
    `templateComputation` — the memo twin of the signal `templateInitialValue`
    rewrite (#2265) — and `buildSignalMemoEnv` splices that form.
  - **Component props built from const-resolved template literals** collapsed
    to an `expression` AttrValue whose `templateExpr` was never populated (the
    derivation walked the original `classes` identifier, which has no prop
    refs), so `renderChild('Slot', { className: \`... ${className}\` })` leaked
the bare prop. The collapse now projects the parts' template variants
(`templateValue`/`templateCondition`/`templateKey`) into `templateExpr`,
and the `irToHtmlTemplate`renderChild site picks the template variant like
its two sibling emit sites already did.`ref`callback props are dropped
from module-scope`renderChild(...)`props the same way`on\*` handlers
    are — a function prop cannot run during string rendering, and the leaked
    closure referenced init-scope setters.
  - **Getter-elided signals** (`const [, setActive] = createSignal(0)`) were
    rejected by the analyzer's binding-pattern guard, dropping the declaration
    from init entirely while emitted handlers still called the setter. The
    analyzer now accepts the hole (synthesizing an internal getter name for
    getter-keyed consumers) and emit reproduces the source's `[, setter]` form.

  Graduates seven fixtures from the scope-gate ledger (button, tooltip, kbd,
  command, map-index-handler, reactive-props, props-reactivity-comparison);
  the remaining entries are #2075 (env-signal getter contract) and #2463
  (early-return branch lowering), tracked separately.

- 4470ec3: SSR-project controlled `value` on `<textarea>` and `<select>` (#2464, #2465)

  `value` is not an attribute on `<textarea>` (its initial value is its element
  content) or on `<select>` (the selection is `selected` on the matching
  option). Emitting it verbatim shipped invalid HTML that browsers ignore, so
  no-JS and pre-hydration users saw an empty textarea / the wrong option until
  the hydrate-time `.value` effect snapped it.

  The lowering lives in the shared IR build, so every adapter inherits it:

  - the `value` attr is marked `clientOnly` — SSR skips it, the existing
    hydrate-time `.value` property binding is unchanged;
  - `<textarea>` with no authored children gains a NON-reactive expression
    child (initial content only — updates keep flowing through the `.value`
    effect);
  - `<select>` distributes `selected={(value) === 'opt'}` onto each
    statically-valued `<option>` (including under `<optgroup>`), the exact
    per-option comparison shape the `select-option-selected` fixture already
    proves across every adapter. An authored `selected` wins; options rendered
    by a dynamic loop cannot be statically distributed and are left to the
    hydrate-time effect (the reorder interaction is #2466).

  The `select-value-ssr` / `textarea-value-ssr` fixtures graduate everywhere:
  hono `skipJsx` is now empty, the `renderDivergences` entries in all 8
  template adapters are deleted, and the generator's `SKIP_AUTO_UPDATE` set is
  empty again — both fixtures' `expectedHtml` now regenerates from the
  reference like any other fixture.

- b4f5075: Fix the Hono adapter dropping a renamed destructured prop's caller-facing key (#2460)

  `function Badge({ text, n: count }: { text: string; n: number })` — the
  caller passes `n`, the body reads the local binding `count`. The Hono
  adapter built its SSR props destructure keyed by `ParamInfo.name` (the
  LOCAL binding) instead of `sourceName ?? name` (the CALLER-facing key —
  `ParamInfo.sourceName`'s own documented rule), so the emitted function
  read a `count` property the caller never passed:

  ```tsx
  // before (wrong): reads a `count` prop that doesn't exist on the caller's object
  export function Badge({ text, count, __instanceId, ... }: BadgePropsWithHydration) { ... }
  // after: keeps the rename
  export function Badge({ text, n: count, __instanceId, ... }: BadgePropsWithHydration) { ... }
  ```

  `count` was therefore always `undefined`, with zero diagnostics. The fix
  emits the plain shorthand when the caller-facing key matches the local
  binding (byte-identical output for every existing, un-aliased component)
  and a `key: local` rename otherwise — including a destructuring default
  (`{ n: count = 7 }` → `n: count = 7`) and a non-identifier caller key
  (quoted, e.g. `"data-key": local`). This also fixes the dead `class` →
  `className` special case: the only way a `class`-named caller prop can
  reach a destructured component is via an explicit alias
  (`{ class: className }`, since `class` can never be an un-aliased
  binding identifier), which now correctly emits the rename `class:
className` instead of a bare `className`.

  `@barefootjs/jsx`'s `extractSsrDefaults` (the template-stash adapters'
  SSR-seed extractor) had the mirror-image bug: `propName` — the field the
  Perl/PHP/etc. manifest consumer reads the CALLER's props by
  (`$props->{propName}`) — was set to the local binding instead of
  `sourceName ?? name`, so a renamed prop's SSR seed silently fell back to
  `null` instead of the caller's value.

  The sibling keyings audited in the same pass (props-to-serialize
  filtering, the `__hydrateProps` hydration-blob assembly) were already
  consistent — both sides key by the LOCAL binding, matching what the
  generated client init function reads (`_p.<localName>`) — so they needed
  no change.

  Verified end-to-end through Hono (`renderHonoComponent`): aliased with no
  default, aliased with a default (both caller-omitted and
  caller-overridden), the un-aliased case (byte-identical destructure
  text), the `class` rename, and the hydration-serialization path (the
  `bf-p` blob carries the correct value under the local key that
  `initBadge`'s `const count = _p.count` extraction reads).

  Adds the composite-loop-row fixture #2457 (fixed on the Go side, #2462)
  was blocked on: an aliased destructured prop on a child component inside
  a keyed `.map()` row, with distinct per-row values. Verified passing on
  Hono and ERB; expected to pass on Go per #2462's fix (not run here per
  this change's scope — Go/CI will confirm). Skipped with a pointer back
  to #2460 on Blade, Jinja, Mojolicious, Twig, Xslate, and minijinja/Rust,
  which still key the caller-facing lookup by the local binding for a
  standalone aliased prop — verified failing on all six before adding the
  skip.

- 94d51b3: Claim a lazy row's element refs per slot, on first use

  An adopted (server-rendered) lazy row resolved its DOM refs through one
  whole-row closure: `__e.refs ?? (__e.refs = __lzc_<loop>(__e))`, which ran a
  `qsa` scan for EVERY reactive-attr slot in the row. So an `applyOuter` driving
  one attribute still scanned for every other slot, on every row, at hydration —
  a row with three attr slots ran three scans to write one attribute, 3,000 scans
  across a 1,000-row list.

  Each binding now claims its own slot on first use, the same deferral the
  content door already had (`doorAccess`). `applyOuter` on that three-slot row
  contains one `qsa`. The whole-row closure is gone, so there is one less
  emission construct and one less per-loop allocation.

  The cache test is `2 in __r`, not `??`. A slot whose scan finds nothing records
  that and is not scanned again; a `??`-guarded cache would re-scan it on every
  tick forever. `createRow` is untouched — it resolves refs from known clone
  paths and never scanned.

  **Measurement.** Counted, not timed, and the count is pinned in
  `lazy-row-eligibility.test.ts`: three scans in `applyItem` (which does write
  all three slots), one in `applyOuter`, zero in `createRow`. The existing SSR
  heap bench does not move — 1573.1KB, unchanged — and cannot: its row has a
  single reactive-attr slot, so its `applyOuter` already claimed exactly what it
  wrote. The saving needs a row with several attr slots whose outer bindings
  cover only some of them, which no current bench app has.

- b116bd2: Let a wiring-free row conditional use the lazy row graph

  A loop row containing a reactive conditional was refused the lazy row graph
  outright, because the eager emission drives it with `insert()` — one
  `createEffect` per row, plus a runtime probe of both branch templates to decide
  element-vs-fragment form, a resolved search region, and per-branch `bindEvents`
  cleanup. Calling that from a lazy row would reinstate exactly the per-row
  reactive resource the design removes.

  `analyzeLazyConditional` accepts the case where BOTH arms are static elements
  that own nothing — no events, no child components, no inner loop, no nested
  conditional, no reactive attr or text. For that shape everything `insert()` does
  collapses to one operation: replace the `[bf-c]` element when the condition
  flips. All the rest of `insert` exists for arms that own something.

  No runtime addition was needed. Both arms are compile-time constants, so each is
  parsed once per LOOP into a hoisted `<template>` and cloned on a flip; what
  remains per row is a boolean, a dedup slot and a `replaceWith`. Element-vs-
  fragment is decided by reading `addCondAttrToTemplate`'s output — the same door
  the eager path uses — rather than re-deciding it here. `createRow` writes no DOM:
  the row it just cloned already rendered the correct arm, so it records only the
  dedup boolean. `applyOuter` seeds by comparing the browser's serialization of the
  arm it would install against the live element's, so a server-rendered arm that
  already agrees costs no write.

  Still refused, each with its own reason: an arm owning wiring, an arm that
  interpolates the item, a fragment conditional (`{cond ? 'a' : 'b'}` and
  `{cond && …}` both), and a condition reading the loop index.

  **Not measured, and currently unexercised by the corpus.** No committed fixture
  or snapshot moved — every conditional in the corpus owns wiring — and the
  benchmark row has no conditional. Coverage is a dedicated conformance fixture
  (clean on all nine adapters and CSR) plus DOM tests on both row shapes,
  including an adopted server-rendered row whose outer-driven condition seeds
  against SSR. The claim is "this shape is now lazy and correct", not "a benchmark
  moved".

- 1e7469b: Let a value-only `.map()` preamble use the lazy row graph

  A loop row whose callback had a preamble was refused the lazy row graph on
  sight, so it kept the eager emission — a root, a signal and an effect per row.
  The rule was "any preamble at all", and it was over-broad by construction: what
  actually matters is whether the preamble declares row-local REACTIVITY, not
  whether it declares anything.

  `analyzeLazyPreamble` replaces it with a structural proof that re-executing the
  statements is observationally free. A preamble qualifies when it is a sequence
  of `const` declarations whose initializers contain no `new`, assignment,
  `++`/`--`, `await`, `yield`, `delete`, function/arrow/class expression — and no
  call, with one exception: a **zero-argument signal or memo read**. That
  exception is the point. `const cls = selected() === row.id ? 'danger' : ''` is
  the shape the krausest bench writes, and it is sound in all three plan bodies
  because of where they run: `mapArrayLazy` wraps `createRow` and `applyItem` in
  `untrack()`, and `applyOuter` is the loop-level effect that is supposed to
  subscribe. Everything else stays refused with a reason naming the exact node —
  `createSignal` is a call, `arr.push(x)` is a call, and `Math.random()` is a call
  whose value would differ between `createRow` and `applyItem`.

  The preamble is emitted into `createRow` ONLY, and before the clone: the
  per-row template literal interpolates the declared local, because an attribute
  reading a preamble local is not classified as reactive and therefore never
  becomes a wired binding. The apply bodies never reference one, which is why they
  do not need it.

  A binding that READS a declared local refuses the loop. That case is currently
  unreachable from either direction — a child-position read becomes a
  `preambleRegions` entry, which the gate already refuses, and an
  attribute-position read lands in the template as above — so the refusal is not
  dead weight but the fail-safe that keeps this sound if either of those facts
  changes. Modelling it instead would have meant re-running the preamble in
  `applyItem`/`applyOuter` and threading the preamble's own dependencies into
  every binding that reads a local, for a shape nothing can currently produce.

  Two `#1065` regression tests moved with the shape rather than being weakened:
  their sources are now lazy-eligible, so the assertion that the preamble goes
  through `wrapLoopParamAsAccessor` (`cell.flag` → `cell().flag`) is made against
  `createRow`, where the preamble now lands. It is the same
  `mapPreambleWrapped` computation either way.

  No SSR output change, and no change for any loop that stays ineligible.

- cdf8144: Make an attribute reading a `.map()` callback preamble local reactive (#2447 follow-up)

  ```tsx
  {
    rows().map((row) => {
      const cls = row.done ? "done" : "open";
      return (
        <li key={row.id} class={cls}>
          {row.label}
        </li>
      );
    });
  }
  ```

  `class={cls}` froze at its row-construction value. The loop runtimes reuse a
  row's DOM node on a same-key item update and re-run only the wired slots, and
  this attribute was not one: the reactivity classifier sees a bare local, not a
  signal or loop-param read, so the value was interpolated into the row template
  instead of bound. Row 1 kept `open` after its item turned `done: true` while
  the sibling `{row.label}` text updated normally. The child-position twin of
  this (`{stateLabel}`) was fixed as a preamble-patched region in #2389; the
  attribute position was left as a declared limitation on #2447.

  The fix spans two passes, because the obstacle is in two places:

  - **Phase 1 grants the element a slot id.** An attribute is only wirable if
    its element carries a `bf` marker, and that is decided when the element is
    built — before the enclosing loop's preamble exists. The client-JS pass
    cannot grant one after the fact, since the SSR template renders from the
    same IR and would not carry the marker.
  - **The client-JS pass wires it** and re-runs the preamble ahead of the write.
    In the eager row effect the preamble re-run moves to the top of the body; it
    previously sat between the attr writes and the region writes, which was
    correct only while regions were its only readers.

  **The lazy row graph keeps these rows.** `lazyRowEligibility` used to refuse
  any binding that read a preamble local, on the grounds that `applyOuter` could
  not prime a dependency the local hides — a fail-safe written while the case
  was unreachable. Making it reachable would have pushed the exact row the §9.5
  widening was built for (`const cls = selected() === row.id ? …`) back onto the
  eager path. So the substitution that refusal stood in for is now real:
  `analyzeLazyPreamble` reports the preamble's own free identifiers,
  `classifyLazyBinding` runs them through the same rules it applies to a
  binding's own names, and `applyItem` / `applyOuter` re-run the preamble only
  when a binding they own reads one. A preamble no binding reads is still
  emitted in `createRow` alone.

  Both dependency shapes are verified against the live DOM: an item-driven
  preamble updating through `applyItem`, and an outer-driven one updating
  through `applyOuter` with its signal on the prime list — the case that would
  silently never subscribe if the substitution named the wrong dependency.

  Rows that gain a binding also gain a `bf` marker in SSR output, which shifts
  slot numbering for the affected components. The `loop-preamble-attr-value` and
  `loop-preamble-chained-filter` fixtures record the new markers; no rendered
  content changed.

- 8569610: Lower a `.map()` callback preamble's value declarations to per-row template locals (#2447)

  A block-body `.map()` whose preamble computes a value used in the row —

  ```tsx
  {
    rows().map((row) => {
      const cls = row.done ? "done" : "open";
      return (
        <li key={row.id} class={cls}>
          {row.label}
        </li>
      );
    });
  }
  ```

  — carried that preamble only as JS text, which a template language cannot
  execute. Every DSL adapter emitted the row anyway, reading a name it never
  assigned: ERB read `v[:cls]` (an unseeded vars-Hash key), Go read `$.Cls` (a
  parent-struct field, the same hoisted-to-parent defect class as #2445), and
  Blade / Twig / Jinja / minijinja / Kolon / Mojo each read a bare undefined
  local. All eight rendered `class=""`, with no diagnostic. Hono and CSR were
  correct throughout, so the divergence only showed up against a real DSL
  runtime.

  Fixed by giving the preamble a second, backend-neutral carrier:
  `MapCallbackPreamble.declarations`, one `{ name, valueParsed }` per
  declaration. Each adapter emits it as a per-row local in its own syntax
  (`{% set %}`, `@php()`, `<%- … -%>`, `: my $x = …;`, `{{$x := …}}`) through the
  same `ParsedExpr` door it already uses for the loop array, the filter
  predicate, and the sort comparator — no new expression path, and no
  per-adapter interpretation of the JS text. Declarations render in source
  order, so a later initializer sees an earlier local; on a
  `.filter(p).map(cb)` chain they render inside the filter guard, matching JS
  evaluation order. The declared names are registered as loop-bound, so a
  same-named module const can't inline over the local the loop just declared.

  Lowering is all-or-nothing. A preamble is an order-dependent statement
  sequence, so carrying its declarable prefix and dropping the rest would put
  the missing statement's effect nowhere — the same silent divergence in a new
  disguise. One statement that is not a value declaration (an assignment, an
  imperative loop, a destructuring binding, an initializer outside the
  expression subset) therefore refuses on a DSL target with `BF021` and the
  `/* @client */` escape, alongside the existing filter / sort / array-builder /
  flatMap gates. A JS runtime keeps running any preamble verbatim.

  Two behaviour changes fall out of this:

  - **`map-preamble-branch-body` now renders on every adapter.** Its `BF021`
    pins are removed from all eight DSL adapters. They existed on the premise
    that a loop-local cannot be carried into a conditional branch template; that
    stopped being true once a value preamble lowers, because the if/else fold
    puts the conditional _inside_ the loop body, where the local is in scope in
    both arms. The refusal now keys off whether the preamble is declarable, not
    whether the body branches.
  - **A non-declarable preamble that used to compile is now a build error on DSL
    targets.** It previously produced a template that read unassigned names, so
    the change is from silently-wrong output to a diagnostic with a documented
    escape.

  The `loop-preamble-attr-value` fixture's render divergences are graduated
  (deleted from all eight `render-divergences.ts` files). Both fixtures now pass
  on all nine adapters and CSR conformance.

  Unchanged and tracked separately: an attribute whose value comes from a
  preamble local is still not classified as reactive on the client, so it is
  interpolated into the row template and not rewritten on a same-key item
  update. That is a client-side classification question, pinned as the current
  contract in `packages/client/__tests__/runtime/lazy-row-preamble.test.ts`.

- a7ffb8e: Resolve a one-hop const of a `Record[key]` lookup to the shared `lookup` template part, and collapse literal unions to their backing primitive in the Go adapter (#2477)

  `const cls = variantClasses[variant]` followed by `className={cls}` fell through to a bare-expression attr. JSX-runtime SSR (Hono) evaluates the const fine, but every template backend emitted a reference to a variable the template never defines, rendering `class=""` with zero diagnostics — the inline form (`className={variantClasses[variant]}`, #2300) and the template-literal hop (`const cls = \`${variantClasses[variant]}\``) both already lowered correctly. The shared `Icon`component's`d={path}` had the same shape, so SVG icons server-rendered blank on every non-Hono backend until hydration.

  Separately, an explicit literal-union type argument (`createSignal<'a' | 'b'>('a')`) had no `union` arm in the Go adapter's type or value lowering, so the field fell to `interface{}` and the seed to `nil` — failing `go run` outright when a child's `string` field received it. Literal unions now collapse to their backing primitive at both entry points, which must agree.

  - @barefootjs/shared@0.30.0

## 0.29.0

### Patch Changes

- d87c070: Connect a composite loop row before its children initialise

  A loop row whose root is user markup (`items.map(it => <li><Chip/></li>)`) is a
  template clone written inline in the emitted body, so no runtime function sits
  between "make a row" and "the element exists" and there was nothing to hand a
  destination to. `mapArray` first saw the element as `renderItem`'s return
  value — after `upsertChild` had already run the row's children's `init`
  against a detached element.

  `useContext` resolves by walking `parentElement`. A detached element has no
  ancestors to walk, so the lookup fell through to the global, last-writer-wins
  context store and returned whichever provider on the page wrote last. No error,
  no warning — a plausible wrong value. With one provider of a context on the
  page it is invisible, because the global holds the same value; put two on one
  page and rows in the first list start reading the second's.

  Measured, with providers `A` and `B` and a row in `A`'s list: the child read
  `B`. With the row connected first it reads `A`.

  The compiler now emits `mountRowRoot(clone)`, which consumes the same ambient
  mount point `createComponent` row roots already use (#2431), for the one loop
  variant that initialises anything inside the row — composite, i.e. nested
  components and/or inner loops. A plain row has no nested `init`, so it has
  nothing that could resolve wrongly and is left alone; the high-volume
  `mapArrayLazy` emission is untouched.

  Four things attaching a row earlier could have broken, all checked:

  - **The reorder.** A fresh row is mounted at the end of the loop range and the
    LIS walk moves it to its final position. Front-insert, reorder, append and
    removal all reconcile to the right order.
  - **Multi-root rows.** A Fragment row is a clone, so it takes this path, and
    `qsa-item.ts`'s lookup used to give up on an attached primary before reading
    the extras stash. That is fixed separately; here the primary mounts, the
    children init connected, and each primary still travels with its own extras
    through a reorder.
  - **Cross-row lookups.** Rows are attached while later rows are still being
    built, so a lookup that escaped its own row would now land in a real
    neighbour. Each row gets exactly its own child.
  - **A body that throws after mounting.** This one did regress, and is fixed: a
    detached row could never be left on screen, but a mounted one can, so the
    mount is recorded on the mount point and undone before the error propagates.

  Left alone deliberately: `createItemScope` still un-parks a row that turns out
  to carry extras. By then the mount has already done its job — the tail ran
  connected — and un-parking keeps the reorder from marking a row stationary
  before its extras and per-item marker exist.

  No SSR output change: the hydration branch adopts a row that came from server
  markup and is in the document by construction, so it never mounts. This is also
  why the change has no CSR-conformance fixture — that layer evaluates the
  `template:` lambda and compares HTML, and neither the template nor the HTML
  moves here. The behaviour lives in the renderItem body, so the coverage does
  too, in `packages/client/__tests__/runtime/`.

- df39298: Stop treating a class field name as a value reference

  `isValueReferenceIdentifier` excluded object-literal keys, method names and
  accessor names, but not `ts.PropertyDeclaration` — a class field. So in

  ```js
  class Widget {
    helper = 1;
  }
  ```

  the field name `helper` was classified as a read of a binding called `helper`.
  It isn't; it's a member key, exactly like the `{ helper: 1 }` case one branch
  above it.

  The two callers of this classifier are hurt very differently by an over-report,
  which is what makes this worth a patch rather than a tidy-up:

  - **`detectStrippedReferences` (cli) — a false build error.** BF053 fires when a
    relative import was stripped from a client bundle but its binding is still
    referenced. With the gap, a stripped binding whose name merely _coincided_
    with a class field name anywhere in the assembled bundle failed the build,
    pointing the developer at a reference that does not exist. Legal code, red
    build. Inlined `.ts` helper modules are arbitrary user code, so a class with a
    field named after some unrelated stripped import is not a contrived shape.
  - **`makeValueUsageTest` (jsx) — a redundant import.** The client bundle kept an
    import it didn't need. Harmless, since the binding does exist, but it defeats
    the point of the reference-based check that replaced the old text scan.

  A **computed** field name stays a reference: in `class C { [helper] = 1 }` the
  brackets make `helper` a genuine read, and the exclusion is guarded on
  `parent.name === id`, which the computed form doesn't satisfy (its `name` is a
  `ComputedPropertyName` node, not the identifier). Both directions are pinned by
  tests. `new.target` is excluded for the same reason as the field name — `target`
  sits in keyword position and is not a binding either.

  The classifier also now states its contract, since #2432 exported it as public
  API: it classifies positions in **JavaScript** source, which is what both
  callers parse (`ts.ScriptKind.JS`). Identifiers in TypeScript type positions —
  `const x: Foo`, `interface` / `type` / `enum` declaration names — are still
  reported as value references, so it must not be pointed at TypeScript source.
  Every exclusion branch is really a BF053 misfire that can't happen anymore,
  which is the lens to read that list through.

  - @barefootjs/shared@0.29.0

## 0.28.1

### Patch Changes

- 51c8720: Stop per-specifier type-only imports from leaking into the client bundle as value imports

  `import { paperColor, type Theme } from '../lib/theme'` could put `Theme` — a
  type, with no value binding anywhere — into the generated client JS as a value
  import, and from there into the relative-import inliner's IIFE return:

  ```js
  const __bf_inline_0 = (() => {
    function paperColor2(t) { … }
    return { paperColor: paperColor2, Theme };
    //                                ^^^^^ never declared — it is a type
  })();
  ```

  `Theme` has no binding in the IIFE, so the module threw
  `ReferenceError: Theme is not defined` before anything hydrated. The whole
  page's client JS was dead, and because the SSR markup stayed on screen it read
  as "hydration silently never ran" rather than as a load error.

  Two independent gaps compounded in `collectExternalImports`
  (`ir-to-client-js/imports.ts`), which decides which specifiers survive into the
  client bundle:

  - Only the **declaration-level** `imp.isTypeOnly` was consulted. The analyzer
    has recorded per-specifier `spec.isTypeOnly` since #1915, but this loop never
    read it, so `{ type Foo }` was indistinguishable from `{ Foo }`.
  - Usage was decided by a `\bname\b` text scan over the emitted code. A word
    boundary is not a reference: an object key (`{ Theme: 'テーマ' }`), a string
    literal (`'Theme'`), a property access (`obj.Theme`) all matched.

  Either alone was survivable — the first only mattered if the name happened to
  appear, the second only over-emitted imports whose bindings existed. Together,
  a type name that merely _appeared as a word_ became a value import.

  The fix closes both halves, plus adds a backstop for anything that still slips
  through:

  - **Per-specifier type-only specifiers are skipped** at every site that emits
    an import into a client bundle: `collectExternalImports`, the state-only
    module path in `compiler.ts`, and `collectUserDomImports` — where
    `import { createSignal, type Signal } from '@barefootjs/client'` would
    otherwise emit `Signal` from the `/runtime` subpath, which does not export it.
    The two sites that only _read_ the flag are guarded too, so a type-only
    specifier no longer forces a `.client.js` source rewrite or trips the
    browser-only-API diagnostic.
  - **Usage is a value-reference test, not a text scan.** The new
    `collectValueReferencedNames` (`value-references.ts`) walks the emitted code
    with the TypeScript parser and keeps only identifiers in genuine value
    positions, reusing the `isValueReferenceIdentifier` classifier that the CLI's
    stripped-import detector already had (now shared, one door, so the two
    "is this a real use" checks in the pipeline cannot drift apart). A shorthand
    property (`{ helper }`) counts — it reads the binding. When the text cannot be
    parsed cleanly the helper answers `null` and callers fall back to the old text
    scan: narrowing on a partial parse would _drop_ a needed import, which is the
    one direction this must never fail in.
  - **`BF055` — inlined module missing a requested export.** `buildTopLevelIIFE`
    now compares the names its consumers ask for against the module's export
    surface and fails the build with the name, the module, and the exact
    `ReferenceError` it would have produced. The emitted `return` is left
    unchanged on purpose: the build error is the deliverable, and the throwing
    artifact stays as the loud signal for anyone who ships past a red build. The
    check is skipped when the surface is not exhaustively enumerable (an
    `export * from './other'`), and the surface counts everything a module's
    `export` clauses legally NAME — re-exports, `export enum`,
    `export namespace` — so a legal module shape can never produce a false
    failure. That surface is deliberately wider than the set that populates the
    namespace IIFE's `return`, which stays restricted to names with a binding in
    the inlined body. The module source is parsed at most once per module, and
    not at all when neither the namespace return nor the check needs it —
    `inlineRelativeImports` is `bf build` hot path.

  Note this only ever bit projects that do **not** set `localImportPrefixes` —
  with it set, relative imports leave the loop before the usage test. It is not
  part of `createConfig`'s documented surface for a Hono project, so a stock
  config took the scanning path for every relative import.

  - @barefootjs/shared@0.28.1

## 0.28.0

### Minor Changes

- fe474a0: Connect a CSR-materialised child component before running its `init`, so
  context resolves by DOM position.

  **This changes when `init` runs relative to DOM insertion.** `createComponent`
  built the element with `parseHTML(...).firstChild` and called `initFn` on it
  while it was still detached; every caller then attached it afterwards
  (`ph.replaceWith(comp)`). So a component's own `init` observed an element with
  no parent chain.

  `useContext` resolves providers by walking `parentElement` from the current
  scope. From a detached element that walk finds nothing and falls through to
  the module-global fallback store in `runtime/context.ts` — and that store is
  **last-writer-wins across every provider of the same context on the page**.
  With one provider the fallback happens to return the right value, which is why
  this stayed hidden.

  The divergence shows up when a child is materialised _after_ a sibling provider
  has run. During a plain hydration pass the doc-order walker inits each provider
  immediately before creating its own children, so the global still holds that
  provider's value. But a child created later — by an interaction — reads whatever
  provider hydrated last:

  ```
  <Host value="ONE">   ← child added here, later
  <Host value="TWO">   ← this one wrote the global last
  ```

  the new child under `ONE` received `"TWO"`.

  `createComponent` now takes a `mountAt` argument — the placeholder it replaces —
  and performs that replacement _before_ `init`, so `useContext` resolves by
  position and layout reads (`offsetWidth`, `getBoundingClientRect`) see a
  laid-out element. `upsertChild`, `upsertChildItem`, and the branch
  child-component emission pass their placeholder through. This aligns the CSR
  path with the SSR one, where the doc-order walker only ever inits elements
  already in the document (see `runtime/hydrate.ts`, whose ordering contract
  exists for exactly this `provideContext` → `useContext` visibility reason).

  `mountAt` is an unconditional obligation, since callers previously ran
  `replaceWith` on every outcome: paths that don't consume it — a missing or empty
  template, and the root-deferred-placeholder shape that must stay detached so its
  self-replacement stays recoverable — still get the replacement performed on the
  way out.

  Both construction modes honour it. `ComponentDef` mode initially did not: that
  branch returned early and ran `def.init` detached, so `createComponent(def, …,
mountAt)` kept the very bug this fixes. `mountAt` is threaded through it too, so
  the lifecycle does not depend on whether a caller passes a name or a def.

  **Still open:** `mapArray` rows are unaffected and continue to init detached —
  `renderItem` returns the element to `mapArray`, so there is no placeholder to
  hand over, and the batched `insertBefore` happens later. This is the xyflow
  shape (`<Flow>` provides `FlowContext`; nodes render through `mapArray` and read
  `useFlow()` in their init), and the reason
  `packages/xyflow/src/flow-subsystems.ts` carries a `__bfFlowStore` +
  `closest('.bf-flow')` workaround. Reproduced by the skipped tests in
  `packages/client/__tests__/runtime/csr-loop-row-init-connected.test.ts`; closing
  it reorders the emitted `renderItem` tail or pre-inserts the row, both on the
  runtime's hottest path, so it is deliberately not bundled here.

### Patch Changes

- 799fe59: Accept opaque outer reads in lazy loop rows (spec §9.5c(2)).

  An outer name the emitter cannot prime — a local whose CALL is the reactive
  read (`const isSelected = createSelector(selected)`), a prop accessor, or an
  unclassifiable name — used to refuse the loop, because the loop-level effect
  had to subscribe on its first run and an empty entry list left it subscribed
  to nothing. The runtime's unconditional re-subscribe seam takes that
  obligation over, so such loops are simply eligible — there is no flag or
  second emission shape, and loops whose outer reads are all primed getters are
  unchanged.

  One case still refuses, and it is a different kind: when free-identifier
  analysis produces NOTHING (`free === null`), the classifier knows neither the
  outer reads nor whether the binding reads the loop index — which it reports
  as `false` by assumption. The seam can keep a subscription alive; it cannot
  conjure an index parameter `applyItem`/`applyOuter` do not have. That case
  keeps its refusal under a distinct reason.

  Effect: the krausest benchmark row (`className={isSelected(row.id) ? …}`) is
  lazy for the first time — DOM-suite memory for 1,000 rows drops from 1768.8KB
  to ~1052KB, 29% below solid, with update10th unchanged.

- e4dd98b: Build a lazy loop row's content door on first use instead of at claim time,
  so an `applyOuter` that only drives attributes stops allocating one closure
  per row of the list.

  A lazy-eligible loop's adopted-row claim (`__lzc_<mid>`) resolved the element
  refs _and_ constructed the content door — `lazySlots(__el, __lzs_<mid>)` — in
  one tuple. That tuple is built for every entry the first time either apply
  path touches the row, and `applyOuter`'s seed pass touches **all** of them.
  So a loop whose only outer-involving binding is an attribute (the common
  `className={selected() === row.id ? … : …}` shape) built a door per row at
  hydration and used none of them: nothing writes content until that row's item
  actually changes.

  The claim now leaves the door's slot `null` and `applyItem`/`applyOuter`
  materialize it on demand, once per apply body and only when that body has
  content bindings to write:

  ```js
  const __d = __r[1] ?? (__r[1] = lazySlots(__e.primaryEl, __lzs_l0));
  ```

  `createRow` is deliberately unchanged: it writes every text on the tick it
  clones the row, so its door is used immediately and deferring it would only
  add a branch. The deferral is therefore confined to server-rendered rows,
  which is where the allocation was wasted.

  With the door gone from the claim, the element refs are the only parts left
  that read the row root — so a row with no reactive ATTRIBUTE now claims to a
  bare `[null]` and no longer binds `__e.primaryEl` at all.

  **§2's claim-once rule is preserved.** That rule is about one door resolving
  the whole plan on first access, and each door already enforces it internally —
  `lazySlots`/`lazyClaimSlots` call `claimRefs` once and cache the result.
  Deferring _construction_ moves when that single resolution happens; it does not
  add a second resolution path. A loop with an outer-involving TEXT still claims
  every row at seed, because read-compare-write cannot compare what it has not
  resolved, so the deferral is a no-op there by design.

  Measured on the SSR post-hydration heap bench
  (`benchmarks/ssr/bench-ssr-memory.ts` — 1,000 rows, item texts plus an
  outer-signal class): **1630.6KB → 1573.2KB / 1572.9KB** over two after-runs,
  **-57.4KB (-3.5%)**, against a per-run stdev of 0.1-0.6KB with the react and
  solid columns unmoved as controls. Two things about that number are worth
  recording, because the follow-up entry in `spec/slot-unification.md` §8 had
  both wrong. The estimate there (~230KB/1k rows) was too high: it predated the
  per-row claim-plan hoist, and `lazySlots` never scanned eagerly to begin with,
  so what remained was a closure per row rather than a resolved slot map. And the
  DOM suite's memory column — where the previous hoist was measured — cannot
  show this at all, since it creates its rows client-side through `createRow`,
  the path left eager here.

  Behavioural coverage is
  `packages/client/__tests__/runtime/lazy-row-adopted-door.test.ts`: real Hono
  SSR markup, hydrated, then an item changed. That sequence is the only one that
  executes the deferred branch — emission tests read the generated text, the
  `createComponent` tests take the eager path, and the conformance suites never
  run a post-hydration update — and it was verified to fail when the door is
  built against the wrong root.

- a1db218: Hoist the lazy row graph's per-loop claim-plan literal (slot unification §9)

  `mapArrayLazy`'s emitted `createRow`/`__lzc_<mid>` claim built a fresh
  `ClaimPlan` array (one `{ id, kind, path }` object per text slot, plus a
  fresh inner `path: []` array in the adopted-row form) on EVERY row, even
  though the plan's contents never vary across rows of the same loop. A
  `ClaimPlan` is `readonly SlotSpec[]` and `claimRefs` only ever reads it —
  `claimSlots`/`claimRefs` build a fresh `Map` per call — so one shared plan
  object is safe for every row.

  The stringifier now hoists this as a loop-level const: `__lzs_<mid>` for
  the adopted (SSR) row context, and `__lzsc_<mid>` for the fresh-CSR-clone
  context (only emitted when it differs, i.e. when the loop has a hoisted
  skeleton with compile-time text paths). For a loop with N rows and one
  text slot this removes ~2N object/array allocations; SSR output and
  everything else about the emission (door choice, ref ordering,
  `applyItem`/`applyOuter`/`createRow` bodies) is unchanged.

  Measured on `benchmarks/apps/barefoot` with
  `bench-dom.ts --quick --framework=barefoot`: heap for 1k rows
  1053.8KB -> 971.9KB / 970.5KB over two after-runs, ~-82KB (-7.8%).
  `create1k` time stayed inside run-to-run overlap. Emitted JS grows
  +29 bytes per lazy loop (+0.1KB gzip on that app) — two const lines per
  loop in exchange for two fewer allocations per row.

- 27b0648: Keep a live DOM node intact when it lands on a lazy loop row's content slot

  A child-position interpolation can evaluate to a real element rather than a
  string:

  ```tsx
  {
    _p.renderCell(row.id);
  }
  ```

  when the caller passes an inline-JSX arrow — the compiler lifts that into a
  component whose call returns a live Node. In a lazy loop row the value was
  stringified before it ever reached the claim door (`String(__x)` in
  `stringify/lazy-row.ts`), and the row's content slot is claimed as
  `kind: 'text'`, whose writer sets `nodeValue`. A Text node cannot host an
  element, so the element was destroyed: the user saw its serialized markup as
  visible characters, or `[object HTMLDivElement]`, depending on the DOM
  implementation's `toString`.

  Two properties made it silent. Nothing overwrote the row afterwards — the
  other Node-bearing shapes are self-healing by accident, since a conditional's
  `insert()` re-renders through `__bfSlot` and a non-loop reactive text
  re-applies through `escapeTextOrNode`, so the wrong value is transient there
  and only the lazy row keeps it. And the eligibility gate ACCEPTS the shape: a
  prop accessor is an opaque outer read, which the re-subscribe seam
  (`spec/slot-unification.md` §9.3a) made eligible, so the row takes the lazy
  path and the destructive write is what ships.

  The fix keeps the cheap door and decides on the VALUE, in two halves:

  - `textOrNode` (new export, `runtime/claim-slots.ts`) passes a Node through and
    coerces anything else with `String`, exactly as the previous inline emission
    did. It is the 'text' door's counterpart to `escapeTextOrNode` — a 'text'
    write goes through `nodeValue` and must NOT be escaped, but it does need the
    Node case separated out. `stringify/lazy-row.ts` emits it in place of
    `String(__x)`.
  - The claim **promotes** a slot from 'text' to 'markup' on its first Node
    write, reusing the anchor comment the original claim already resolved (so
    §2's claim-once rule still holds — no second position resolution) and its
    matching `<!--/-->` as the end boundary. `writeMarkup` already splices Nodes
    by identity, so every later write on that id — Node or string — is correct.
    A slot that cannot host a Node (markerless, or missing its end marker) warns
    and skips the write instead of stringifying an element.

  Whether such a call yields a string or a Node is not decidable from the
  expression's syntax — `renderChild(...)` and `_p.renderCell(...)` are both
  `CallExpression` — so this has to be a runtime decision on the value, not a
  compile-time classification. Strings keep the Text-node fast path; the added
  cost is one `instanceof Node` per content write.

  The seed comparison fails safe on its own: `read(id)` answers with a string or
  `null`, neither of which is ever `===` a Node, so an outer-involving Node
  binding always writes on its first run. That is the right direction — a Node
  is freshly built on this run and is never the SSR-rendered content by
  identity.

- 194b42c: Accept outer-involving TEXT bindings in lazy rows (slot unification §9.5c(1))

  The §9.4 eligibility gate refused any lazy-row loop with a text binding that
  read component-scope state: `lazySlots`' writer is write-only, so §9.3(1)'s
  read-compare-write seeding had no DOM read-back for a content slot. The
  runtime now ships `lazyClaimSlots`, the read-capable twin over the SAME claim,
  so that refusal is gone — a loop whose row renders e.g. `{row.label}` next to
  a cell derived from an outer signal is now lazy instead of falling back to the
  eager per-row root + signal + effect emission.

  The door is chosen ONCE PER LOOP, never per binding: a loop with at least one
  outer-involving text claims through `lazyClaimSlots(...)` and every text write
  becomes `__r[w].write('sN', v)`; every other loop keeps the single-closure
  `lazySlots(...)` writer and the bare `__r[w]('sN', v)` call form, byte for
  byte. That matters because the door is allocated per ROW — a reader on every
  row of a 1k-row list is measurable, so only loops that need reads pay for one.

  The seed guard mirrors the attribute one:
  `__seed ? (__r[w].read('sN') !== String(__x)) : (<entry.last dedup>)`. `read`
  returns `null` when it cannot answer and `null !== String(__x)` is always
  true, so the comparison already fails safe into "write it".

  Honest cost: reading a content slot claims that row's plan, so a loop with an
  outer-involving text pays one claim per row at hydration rather than the
  row-pristine zero — inherent to read-compare-write for content, and still far
  cheaper than the eager path it replaces. Attribute-only loops are unaffected.

- 462b3b0: Emit lazy row plans for eligible plain loops (slot unification §9, L3)

  A plain loop row whose shape passes the §9.4 eligibility gate now compiles to
  `mapArrayLazy(...)` with a compiler-built row plan instead of `mapArray(...)`
  plus a renderItem: no `createRoot`, no per-item signal, no per-row effect, and
  no hydration-time query/claim/DOM write per row. Item-driven bindings are
  applied by the reconciler through `applyItem` (refs claimed lazily on a row's
  first update, per-binding dedup on `entry.last`); outer-involving bindings are
  applied by ONE loop-level effect (`applyOuter`) with read-compare-write seeding
  on its first run, so there is no trust-first-run regression.

  Eligibility is an explicit, unit-tested decision function
  (`lazyRowEligibility`): keyed single-root conditional-free plain rows, no refs
  / nested components / inner loops / map-callback preamble, every reactive outer
  dependency a primable signal or memo getter, a loop source provably derived
  from props and literals, and never in profile mode. Every other loop keeps
  today's eager emission byte-for-byte — sound-or-loud, no silent third path.

  SSR templates are unchanged; this is a client-JS-only change.

- 4e02436: Fix a keyed `.map()` row whose reactive conditional branch is a bare
  expression (e.g. `row.done ? row.label : 'pending'`) never updating the
  branch text when the item's value changes without its condition flipping.

  Two gates used to conspire to freeze the value forever: `insert()`
  (`@barefootjs/client` runtime, unchanged by this fix) correctly no-ops when
  its condition is unchanged — branch-internal updates are the effect
  system's job, not DOM replacement's — but `summarizeLoopChildBranch`
  (`packages/jsx/src/ir-to-client-js/collect-elements.ts`) collected NO
  `reactiveTexts` for ANY bare-expression branch, so the effect `insert()`
  was relying on was never emitted. The value was baked into the branch's
  initial template string once, at row-creation time, and never touched
  again.

  The skip existed to protect a different, still-real shape: a branch that is
  a `CallExpression` which may return a live DOM Node (a hoisted
  `renderNode={(n) => <Pill/>}` callback lowered to a component call,
  #1211/#1213). Re-invoking such a call inside an _additional_ nested effect
  calls it again on every unrelated tick, discarding the previous element's
  listeners/state. That risk is real, but the skip's own rationale comment
  attributed the failure mode to "the loop-child arm's `$t()`-based anchor
  lookup" — `$t()` no longer exists; it was one of four content mechanisms
  removed by the slot-unification work. The current claim door
  (`stringifyLoopChildArm` → `lazySlots(..., kind: 'markup')` → `writeMarkup`,
  `packages/client/src/runtime/claim-slots.ts`) clears the claimed range and
  splices a Node in by identity, so "a second instance lands beside the
  first" cannot happen through it — only the call's non-idempotence still
  applies, which is why the skip is narrowed rather than removed.

  The fix narrows the skip to `node.hasFunctionCalls` — an AST-computed flag
  (`exprHasFunctionCalls`, `packages/jsx/src/jsx-to-ir.ts`) that recursively
  walks the whole expression, catching a call nested inside a template
  literal or a sub-ternary, not just a top-level one. A property access, an
  identifier, a literal, a template literal, string concatenation, or a
  nested ternary of those cannot themselves construct a DOM node — only a
  JSX literal or a call can, and a JSX-literal branch is never `type:
'expression'` in the first place — so those shapes are now collected.

  A companion fix in `transformConditionalBranch` gives a bare
  loop-item-reading branch (`row.label`) a `slotId` at all: its `needsSlot`
  decision previously considered only `reactive`/`callsReactive`, and a
  loop-item read is neither (`render-item` is deliberately excluded from
  `REACTIVE_BINDING_KINDS` — per-item reactivity flows through the loop's own
  per-item signal accessor). Without a `slotId` there is nothing for the new
  effect, or the `<!--bf:sN-->` marker `irToHtmlTemplate` emits for it, to
  attach to. The check reads the branch's already-computed `freeRefs` for a
  `render-item`-kind reference — no new parse, and no regex re-scan of the
  expression text (unlike the sibling `transformConditional`/
  `transformLogicalAnd` condition-side `referencesLoopParam` helper, which
  token-matches against expression TEXT and can false-match inside an
  unrelated string-literal branch).

  Because `irToHtmlTemplate` renders both the marked-template SSR output
  (Go/ERB/Blade/Jinja/Mojolicious/Rust-minijinja/Twig) and the CSR/hydration
  template from the same node, the new marker appears identically in both —
  verified by a new adapter conformance fixture
  (`loop-item-ternary-bare-branch`) and by running the ERB/Jinja/Mojolicious/
  Rust adapters' conformance suites locally. The Hono (JSX-runtime) adapter
  renders conditional branches via a separate code path
  (`renderNodeRawCtx`/`wrapWithCondMarker` in `hono-adapter.ts`) that does not
  emit a per-branch slotId marker at all — this is a pre-existing
  characteristic (already true before this fix for a call-bearing branch
  like `_p.renderCell(id)`), not something this change introduces or
  worsens, and Hono is intentionally excluded from the marker-based
  `runAdapterConformanceTests` suite. A Hono-server-rendered (not
  client-created) row hitting this exact shape stays stale until its first
  condition flip, at which point `insert()`'s branch swap replaces the DOM
  with the correctly-marked template fragment and self-heals. Fixing Hono's
  conditional-branch marker emission to match is tracked as a separate,
  adapter-scoped follow-up.

  - @barefootjs/shared@0.28.0

## 0.27.0

### Minor Changes

- 76f0dea: Elide `<!--bf:sN-->…<!--/-->` markers for `/* @client */` text slots
  outside loops/conditionals (slot unification Step B, spec/
  slot-unification.md §3(b)) — the one 'text'-kind slot whose rendered
  width is deterministically zero on every request, which is what makes a
  real compile-time claim path sound without a marker to fall back on.
  `client-only-elision.ts` decides this once, before either
  `adapter.generate` or `generateClientJs` run, so all nine SSR adapters
  and the CSR template emitter drop the same marker consistently.

  Extends the claim-plan interpreter (`@barefootjs/client/runtime/
claim-slots.ts`) with a `markerless` `SlotSpec` flag: a markerless 'text'
  slot's path resolves directly to its position (adopting an existing Text
  node, or creating one at that exact index when SSR rendered nothing
  there) instead of scanning for an anchor comment.

  Adds claim-plan conformance (`packages/adapter-tests`): for every fixture
  and every adapter, resolves the emitted claim plan's statically-known
  paths against real SSR-rendered DOM and asserts each lands on the
  expected anchor/position kind.

  Ordinary reactive text slots (loop rows, conditional branches) are NOT
  elided by this change — their rendered width is data-dependent per
  request, which needs a different, not-yet-implemented safety argument
  (see `client-only-elision.ts`'s module docstring and
  spec/slot-unification.md §5a's "Step B measured" note).

### Patch Changes

- 807b1a5: Remove dead runtime surface left by the slot unification: `getComponentProps`, `getPropsUpdateFn`, and `registerPropsUpdate` (consumer-less since `reconcileList`'s removal) are deleted from `@barefootjs/client/runtime`, and `tAfter` is dropped from the compiler's runtime-import candidates (no emission site remains). Documentation for the `/* @client */` directive is rewritten to describe the claimed-slot behavior that actually ships.
- e71e19d: Fix a CSR memory/update regression introduced by the slot-unification
  migration (slot unification A3 → A3b, spec/slot-unification.md §3(c)/§8):
  loop-row emission was still wiring one `createEffect` per reactive attr,
  per reactive text, and per preamble region — 3 separate effect closures and
  subscription-list entries for even the simple two-text-and-one-attr row in
  the DOM benchmark's `Bench` table, up from the pre-migration baseline's
  same 3 effects but with the new claim-plan writer/`Map`/refs stacked on
  top of them.

  For the plain-loop-row shape (top-level `mapArray` rows and their
  branch-scoped equivalent) the compiler now emits ONE `createEffect` per
  row that writes every reactive attr, outer text, and preamble region for
  that row through a single claimed-slot writer — outer texts and preamble
  regions share one `lazySlots` call (mixed `'text'`/`'markup'` claim
  kinds), removing the N-1 extra effect objects and their subscription
  entries per row. Composite loops, component loops, the anchored
  (whole-item-conditional) loop shape, and static (`forEach`) loops are
  unchanged — their `reactiveEffects` never carry preamble regions, and this
  pass only touched the shape it could mechanically verify.

  Profile mode (`bf debug profile`, #1690) keeps the previous per-slot/
  per-attr effect emission so the profiler's `<Component>#binding:<slotId>`
  ids still attribute a re-run to its own binding; only normal (non-profile)
  builds get the consolidated row effect.

  Measured on `benchmarks/apps/barefoot` (CI quick-mode DOM suite,
  `benchmarks/runner/bench-dom.ts`): 1k-row memory 2046.4KB → ~1767KB
  (-13.6%, within ~0.6% of the pre-migration same-hardware baseline of
  1756.9KB); update10th settled back into the ~1.0-1.17x-vanilla band
  observed pre-migration. Shipped JS size is materially unchanged (the win
  is runtime object count, not source bytes).

- 17af2ae: Unify content-slot updates onto a single claim-based mechanism (slot
  unification Step A, spec/slot-unification.md). The compiler now emits
  claim plans for every content slot (loop-row text, preamble regions,
  dynamic text/JSX slots, `@client` expressions) instead of the four
  per-mechanism paths this replaces — `$t`-effect text slots, `__bfText`,
  `patchSlotRange`, and `updateClientMarker` — all of which are deleted
  along with the `bf-client:` marker grammar they depended on.

  This cleanup step (A4) additionally removes the dead
  `reconcileElements`/`reconcileList` runtime exports: no compiler emission
  path has called them since element/list reconciliation moved to
  `mapArray`/`mapArrayAnchored`, so they were unreachable dead code kept
  alive only by their own unit tests. `getLoopChildren`/`getLoopNodes` (real
  consumers remain in `mapArray`'s clearing path) move to a new
  `runtime/loop-markers.ts` module with the same public export names — no
  consumer-facing change.

  - @barefootjs/shared@0.27.0

## 0.26.4

### Patch Changes

- bb3c8b1: Fix delegated event handlers for keyed `.map()` loops whose body has an array-builder preamble (`const cells = []; cells.push(<span>...)`) plus a row-level event handler — every delegated action used to throw `t is not a function`. The delegation-context preamble's JSX leaf was rendered with the same loopParams accessor-wrap used for the mapArray row-render context, where the item genuinely is a signal accessor; in the delegated handler the item is the plain object `.find()`/index lookup returns, so the rewrite produced invalid `t().name` calls. The preamble leaf now renders in plain-object form, is only spliced into a given event's handler when that handler actually references one of the preamble's declared names (an unused array builder like `cells` above is no longer spliced at all), and — when spliced — always runs inside the item-null guard so a stale-DOM `.find()`/index miss short-circuits before a preamble that dereferences the item can run. Also fixes a latent ASI hazard in the same dispatcher: a delegated handler call (which always starts with `(`) immediately following a statement without a trailing semicolon could get glued onto it (e.g. `const { id, name } = __bfLoopItem` + `(() => …)(__bfEvt)` parsing as `__bfLoopItem(() => …)(__bfEvt)`), throwing at click time for destructured loop params.
- 6114df8: Rewire the client side of JSX-returning `.flatMap()` loops onto flattened leaf descriptors. Previously the emitted `mapArray` reconciled the UN-flattened source items against the flattened SSR leaves with a null keyFn and an EMPTY item template — leaves vanished at hydration with zero interaction, adding an item crashed on `cloneNode(null)`, and the list never reacted to data changes. The accessor now flattens through the callback body producing `({ k, h })` descriptors per leaf (keyed by the leaf's own `key`, index fallback), renderItem builds new leaves from the descriptor HTML and patches existing ones in place via the new `patchLeaf` runtime helper, and leaf `data-key` moved off the string templates onto `mapArray`'s `setAttribute` path (closing the CSR/SSR data-key asymmetry, escaping included). A flatMap leaf carrying an event handler, component, nested loop, or spread now refuses loudly instead of rendering silently-dead DOM.
- 3b11c45: Make JSX-returning `.flatMap()` expression bodies sound on every tier. The canonical PROJECTION (`items.flatMap(it => it.tags.map(tag => <li key={...}/>))`, expression or single-`return` block) lowers to neutral nested-loop IR per the fidelity table in `spec/callback-fidelity.md`: every SSR adapter — DSL backends included — templatizes it natively (nested `{{range}}` on Go etc.), and the client reconciles the flattened leaves through the descriptor `mapArray` path synthesized from the same neutral IR. Non-projection expression bodies ride the structured-segments carrier like block bodies (previously they fell through to the scalar path and spliced raw JSX verbatim into the client bundle — an invalid-JS module that silently killed the whole component's hydration). Also fixes `data-key`/`data-key-N` interpolations in client string templates to be `escapeAttr`-wrapped like every other dynamic attribute — an adversarial `"` in a key corrupted the client-assembled HTML and diverged from the SSR bytes.
- b0817cc: Fix a keyed `.map()` loop whose row body has a preamble-built leaf child (`const cells = []; cells.push(<td>{stateLabel}</td>); return <tr key={t.id}>{cells}<td>{t.name}</td></tr>`) going stale on same-key item updates. `mapArray` reuses the same row DOM node via per-item `setItem`, re-running only the row's wired text/attr slots — a preamble-derived child like `{cells}` had neither, so it froze at its mount-time content forever while sibling wired slots (`{t.name}`) updated normally. A loop-body expression child whose free identifiers reference a preamble-declared local is now classified as a preamble-patched region: it renders with the same `<!--bf:sN-->...<!--/-->` slot marker a reactive text uses (so SSR/CSR row templates stay byte-identical), but the client wires it via a dedicated region-patch effect — `patchSlotRange` (new `@barefootjs/client` runtime helper) replaces the marker-delimited DOM range in place whenever the re-run preamble produces different content, instead of a `.textContent` assignment that would corrupt markup.
  - @barefootjs/shared@0.26.4

## 0.26.3

### Patch Changes

- 87d5508: Adapter-gate the Phase-1 `BF021` refusal for off-subset `filter` predicates and `sort` comparators (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  An off-catalogue `filter` predicate or `sort` comparator (`typeof`, a function call, a nested higher-order method, …) previously raised `BF021` in Phase 1 — before any adapter was consulted — rejecting the code for every target, including JS runtimes whose template engine could run the callback verbatim. The refusal is now adapter-conditional via a new `acceptsCallbackBody` capability on `TemplateAdapter`:

  - JS-runtime adapters (`JsxAdapter` — Hono, CSR) accept any `filter`/`sort` callback body and run it as written.
  - DSL adapters keep the `BF021` refusal and the explicit `/* @client */` escape to defer the shape to client-only rendering.

  SSR/CSR parity is unchanged: per-backend fidelity means per-backend SSR coverage, with the browser as the common fully-faithful floor. Each DSL adapter declares the expected diagnostic for the new `filter-typeof-predicate` conformance fixture via its `conformancePins`.

- 8b8e2f6: Unify flatMap callbacks onto the structured-segments carrier — the `__BF_JSX_N__` sentinel ceases to exist.

  `FlatMapCallback` was the last user of the sentinel-string mechanism (body text with `__BF_JSX_N__` placeholders, substitution duplicated per emitter). It now carries the same structure as `.map()` preambles — js-text / compiled-JSX-leaf segments rendered through the single `renderPreamble()` door, plus `TsxSourceText`-branded raw TSX for JSX-runtime SSR — so the placeholder concept (and its user-string collision hazard and per-emitter `String.replace` fragility) is gone from the compiler entirely. Riding the shared machinery brings three behavior fixes to flatMap block bodies: leaf text interpolations now escape like the SSR JSX runtime, TypeScript type annotations in the body are now stripped from the client bundle (previously spliced raw), and a JSX leaf inside a template literal is refused explicitly. These are pinned at the compiler-unit level (`flatmap-segments.test.ts`); a byte-parity conformance fixture is deliberately deferred — the flatMap CSR string render has pre-existing structural asymmetries against the Hono rawBody SSR path (client-only leaf `data-key` with an unescaped attribute value, client-only slot markers) tracked as a known limitation in #2384. Analysis walkers (`attachParsedExpressions`, loop-bound names, rich-type refusal) now also visit `.map()`-preamble leaf IR, closing an analysis-coverage gap. A test-gated `getJS` trust-boundary assertion (armed by the trichotomy harness) makes any future "raw JSX spliced into output on an error-free compile" throw at the source instead of leaking.

- 158b485: Fold if/else-if chain and `switch` `.map()` callback bodies to neutral IR (callback-body fidelity, Stage 2 of `spec/callback-fidelity.md`).

  A `.map()` whose callback body is a block with an if/else-if chain (or a `switch` with a `default`) returning a different element per branch now folds into a nested `IRConditional` — the same neutral IR a ternary map body already produces — instead of silently leaking: previously the leading `if (...) return <A/>` was emitted uncompiled into the map callback (a `ReferenceError` at hydration) while only the trailing `return <fallback/>` was templatized. All backends gain SSR fidelity for these shapes; no `/* @client */` is needed. The branch-fold core is shared with the multi-return JSX helper-function inliner. Preamble-const, switch-fallthrough, and statement-level nested-loop bodies are not yet folded and remain unchanged (follow-up).

- 30a5cfb: Fold `.map()` bodies with a leading `const`/`let` preamble, adapter-gated (callback-body fidelity, Stage 2 of `spec/callback-fidelity.md`).

  A `.map()` callback body with a leading `const` before an if/else-if chain or `switch` (`{ const label = fmt(it); if (it.on) return <b/>; return <span/> }`) now folds into a nested `IRConditional` with the declarations emitted once per iteration, so the local is in scope in every branch. Because a DSL backend can't carry a loop-local into a conditional branch template, the fold is adapter-gated like the off-subset filter/sort predicates: a JS-runtime adapter (Hono, CSR) folds and runs it, while a DSL adapter refuses with `BF021` + the `/* @client */` escape rather than rendering the local `undefined` (a silent divergence). Covered by the `map-preamble-branch-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the `map-multi-return-body` compiler-unit test (fold / refuse / `@client`-escape). A branch-local `const` (inside a branch block or case) and statement-level imperative nested loops remain unfolded — the latter is Stage 3's verbatim-JS territory.

- f508bb0: Fold `switch` fallthrough in `.map()` bodies and harden the multi-return fold against silent drops (callback-body fidelity, Stage 2 of `spec/callback-fidelity.md`; follow-up to #2377).

  - **Switch fallthrough:** an empty `case` label that falls through to the next clause's body (`case 'a': case 'b': return <b/>`) now folds — `extractMultiReturnJsxBranches` accumulates the fallthrough labels and the fold OR-joins them into `disc === 'a' || disc === 'b'`, so both `a` and `b` render the same element. Previously the empty fallthrough clause made extraction bail and the whole `switch` map body leaked verbatim.
  - **No silent drops (fix, #2377 review):** a branch-local `const`/`let` (`if (c) { const x = …; return <A>{x}</A> }`, or a `switch` case with an extra statement) was accepted by the extractor but dropped by the fold, rendering the local `undefined` (ReferenceError at SSR/hydration). `isDirectReturnBlock` and the switch case validation now reject any non-return statement, so these shapes bail conservatively instead of folding-and-dropping.
  - **Switch precedence (fix, #2377 review):** the generated `disc === case` condition now parenthesizes both operands (`(disc) === (case)`) so a low-precedence case (`case a ?? b:`, a ternary) keeps strict-equality semantics.

- 06dc399: Close the latent `.fill()` gap and correct stale `reduce` documentation (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  `Array.prototype.fill(value)` had no template lowering on any DSL adapter but was reported "supported" by `isSupported`, so the DSL adapters emitted a raw `.fill(...)` method call with no build diagnostic — a silent footgun that only surfaced as a crash at template-render time. `fill` is now in the `UNSUPPORTED_METHODS` gate, so a DSL build fails loudly with BF101 and points at the `/* @client */` escape; a JS-runtime adapter (Hono, CSR) still runs it verbatim, since those skip `isSupported`. Covered by the `fill-unsupported` conformance fixture (JS-runtime faithful / DSL-diagnostic, pinned BF101 on every DSL adapter).

  Also corrects two stale comments in `expression-parser.ts` (the claim that `find`/`some`/`every`/… are "intercepted as `higher-order` IR", and that `reduce` folds into a structured `ReduceOp` before the gate — neither is true; both flow through the runtime evaluator as a generic `call`) and removes the dead, never-referenced `ReduceMethod` type from `parsed-expr-emitter.ts`.

- dd098fa: Render arbitrary array-builder `.map()` bodies verbatim on JS-runtime adapters (callback-body fidelity, Stage 3 / D4 + D5 of `spec/callback-fidelity.md`).

  A `.map()` callback that constructs JSX in a statement before its `return` — the imperative array-builder `{ const out = []; for (const c of r.cells) out.push(<td>{c}</td>); return <tr key={r.id}>{out}</tr> }` — previously refused on every backend (it would otherwise leak raw JSX into the plain-JS bundle). On a JS-runtime adapter it now renders verbatim: each JSX leaf lowers to a template-literal HTML string (reusing the flatMap-callback fragment mechanism), the imperative control flow runs as-is, and the `{out}` element-array child is joined into the row so SSR, hydration, and CSR all render identical markup. The loop key is hoisted (D5): it is derived from the raw item and evaluated before the body runs, so a key that reads a preamble-computed local is refused rather than compiled to an unbound `keyFn`. A leaf that carries an event handler, a component, a nested loop, a reactive expression, or a spread is refused loudly (no silent divergence). A DSL adapter refuses the whole shape with `BF021` + the `/* @client */` escape (which renders the loop client-only, where the browser runs the same verbatim body). Covered by the `map-array-builder-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the rewritten `map-arbitrary-body` compiler-unit test (verbatim lowering, `{out}` join, keyFn hoist, key-derivability and leaf-scope refusals). Also fixes a latent bug where `TestAdapter.renderLoop` dropped the `.map()` preamble entirely.

- eb6ee78: Refuse (instead of silently leaking) a `.map()` callback body that constructs JSX in a statement before its `return` (callback-body fidelity, Stage 3 of `spec/callback-fidelity.md`).

  An imperative array-builder body — `const out = []; for (const c of it.cells) out.push(<td>{c}</td>); return <tr>{out}</tr>` — cannot be lowered to a template. The single-return path collected every pre-`return` statement into the loop preamble verbatim via the type-stripper, which strips _types_ but not JSX, so the raw `<td>{c}</td>` spliced into the emitted client bundle as invalid JS — a silent syntax-error leak with **no diagnostic** on any backend. The compiler now detects inline JSX in a pre-`return` statement and raises `BF021` with an actionable suggestion (return the JSX directly, e.g. via a nested `.map()` inside the returned element) instead of emitting the leak. Value-only preambles (`const label = it.name; return <li>{label}</li>`) are unaffected. A later Stage-3 PR renders these arbitrary bodies verbatim on JS-runtime adapters; until then the refusal is uniform across backends.

- bbc5b69: Fix delegated event handlers silently dropping events when a `bf` slot id collides with a same-id element in an ancestor component (#2367).

  Delegated handlers resolved their child slot with an unscoped `target.closest('[bf="sN"]')`. Because `bf` ids are assigned per component, that lookup could climb across component boundaries and match a foreign element in an ancestor scope, taking the wrong branch and dropping the real handler with no error. The match is now gated on `<container>.contains(sNEl)` — the delegating container holds every slot it delegates on, so a same-id ancestor is never a descendant of it and is rejected. Native DOM only; no client-runtime growth.

- 9aae7b1: Root-cure the `.map()` callback-preamble pipeline (Stage 3 of `spec/callback-fidelity.md`).

  The preamble was carried as sentinel-bearing strings (`mapPreamble` + `__BF_JSX_N__` placeholders) whose substitution obligations were spread across every loop emitter — each unwired emitter silently leaked raw JSX or sentinels into the client bundle. Probing found five such silent holes (bare-identifier return, multi-root fragment return, ternary return after a builder preamble, nested inner map, conditional-branch loop). The carrier is now a structured type: `MapCallbackPreamble` segments (JS text / compiled JSX-leaf IR) plus `TsxSourceText`-branded raw TSX for JSX-runtime SSR, rendered exclusively through `renderPreamble()` — a consumer that can't call it cannot splice the preamble, so a missing wire-up is a type error, not a runtime leak.

  All five holes are closed: the migration itself healed multi-root, nested-inner-map, and branch-loop (nested verified to full parity — array-builder bodies now render inside nested maps and conditional branches); a Phase-1 acceptance guard refuses the return shapes that have no element root (`return out`, ternaries) with restructuring guidance; a builder feeding a component root is refused (the component would receive HTML strings client-side but JSX elements at SSR); and every loop plan variant now declares its row-construction capability (`rowConstruction`), with a dispatcher backstop so a future variant cannot silently drop a preamble. Leaf text interpolations now escape like the SSR JSX runtime (`escapeText` applied once at the `renderPreamble` door; `map-array-builder-escaping` fixture pins byte parity). The `{out}` array-join is scoped precisely to leaf-accumulating locals, fixing a spurious join on value-only locals. The no-silent-divergence invariant is executable (`map-body-no-silent-divergence.test.ts`): every `.map()` body shape must compile sound or refuse loudly, and the known-hole set is empty and shrink-only. A JSX leaf inside a template literal in a preamble is refused explicitly.

  - @barefootjs/shared@0.26.3

## 0.26.2

### Patch Changes

- @barefootjs/shared@0.26.2

## 0.26.1

### Patch Changes

- @barefootjs/shared@0.26.1

## 0.26.0

### Minor Changes

- cc54226: Dynamic `dangerouslySetInnerHTML={{ __html: expr }}` now lowers on every template adapter (#2319, successor to #2215). A prop-/signal-derived `__html` value is serialized by the adapter and emitted through that language's runtime raw-output sink — Blade `{!! !!}`, ERB unescaped `<%= %>`, Go `template.HTML` via the new `bf_raw_html` helper, Jinja/MiniJinja `| safe`, Twig `| raw`, Mojolicious `<%== %>`, Xslate `mark_raw` — instead of refusing with BF101. The value is evaluated at request time and never spliced into template source, so no template-metacharacter guard applies, matching React's "dangerously = the caller owns the value's safety" contract and the existing Hono/CSR behavior. The compile-time string-literal case (#2207) is unchanged; a value that is not a `{ __html: … }` object literal still refuses with BF101.
- 050513c: `formatDate` / `format_date` timeZone widens to canonical IANA zone IDs (#2344): `'Asia/Tokyo'`-style zones resolve through each backend's tzdata at the instant being formatted (DST-aware, seconds-precision LMT included), and the literal-locale `toLocaleDateString` sugar admits a named-zone literal the build machine's Intl probe verifies. Breaking contract change: an unresolvable timeZone (unknown zone, non-canonical spelling, malformed or out-of-range offset) now raises the backend's native error instead of silently normalizing to UTC. New runtime dependencies: tzinfo (Ruby), DateTime + DateTime::TimeZone (Perl — the generated zone modules load OlsonDB, which needs DateTime::Duration), chrono-tz (Rust), tzdata (Python, fallback only).
- b4b37aa: Cross-file reactive-factory inlining now re-provisions type-only references too (#2350): a factory body that references an imported type only in type position (a return-type annotation, a generic type argument, a variable's type annotation) previously had that reference silently dropped — never captured as a BF112 module-capture hit, never re-provisioned as an import — so `tsc` on the compiled output could fail to resolve the name with zero diagnostic pointing at the cause, even though `bf build` itself stayed green. The component file now gets a separate `import type { ... }` line alongside the existing re-provisioned value imports, deduped against any import already present at the call site.

### Patch Changes

- 244fe37: Fix an element inside a (possibly nested) per-item conditional in a `mapArray` loop being bound twice when it also carried a dynamic attribute and/or event handler (#2347). Previously such bindings were duplicated between the loop item's own initial template query and the conditional's `insert()` bindEvents, causing event handlers to fire twice and attribute effects (e.g. `class`) to go stale after a branch swap. Both are now bound exactly once, scoped to the innermost conditional arm that actually owns the element.
  - @barefootjs/shared@0.26.0

## 0.25.0

### Minor Changes

- 5f863b1: Fix three reactive-factory inlining bugs that produced silently corrupted or
  broken output with zero compile diagnostics (#2341):

  - Identifier renames during factory inlining now operate on precise AST
    positions instead of a whole-body regex, so string/template-literal
    contents, property keys, and JSX intrinsic tags that happen to share a
    renamed name are no longer corrupted. A factory parameter shadowed by a
    nested declaration inside the body can no longer be silently substituted
    with an invalid expression — it now declines with a new diagnostic,
    **BF114**.
  - Cross-file factory resolution now follows one `export ... from` hop
    through a barrel `index.ts` file, so `export { useToggle } from
'./useToggle'` re-exports resolve to the real factory instead of silently
    falling through to a dangling reference at runtime.
  - `detectReactiveFactory` now counts `return` statements anywhere in the
    body (not just at the top level), so a guard-clause `return` nested
    inside `if`/`try`/a loop correctly declines the factory instead of being
    spliced into the component's init function as an inert early return.

### Patch Changes

- @barefootjs/shared@0.25.0

## 0.24.1

### Patch Changes

- 5bb384d: Internal cleanup of the `toLocaleDateString` client-JS rewrite serializer: rename `patternArgToClientJs` to `foldedArgToClientJs` (it serializes both the pattern and the #2334 names-table arguments), drop an unreachable duplicate kind check, and hoist the right-fold leaf validation ahead of the recursive descent. No behavior change; the function is module-internal to the compiler (not re-exported from the package index).
  - @barefootjs/shared@0.24.1

## 0.24.0

### Minor Changes

- f7f955a: Month/weekday name tokens for date formatting (#2334). `formatDate` gains an explicit `names` table argument (flat 38-slot layout; the `format_date` helper's canonical arity is now 4) and the `MMMM`/`MMM`/`dddd`/`ddd` tokens. The `toLocaleDateString` sugar now admits ANY literal options bag — `{ dateStyle: 'long', timeZone: 'UTC' }`, `{ weekday: 'short', … }` — probing it at build time and shipping the derived pattern plus the name table into the compiled output as an ordinary array argument, so backends stay locale-data-free (type-only) and no runtime ICU/CLDR exists anywhere. Unreproducible forms (era, dayPeriod, 2-digit year, narrow names, non-latn digits) keep refusing loudly per the fidelity rule: reproduce the user's TSX exactly or decline, never approximate.
- 6347304: Cross-file reactive-factory imports (#2332): BF112 now declines inlining only
  for bindings genuinely local to the helper file (top-level const/let/var,
  function/class/enum names, default/namespace imports). A helper-file named
  value import that an inlined factory body references is instead re-imported
  into the component file, using a component-relative specifier (bare/npm
  specifiers pass through unchanged) and deduped across every factory inlined
  into that file. New diagnostic BF113: a re-provisioned import whose local
  name collides with an existing binding in the component file declines that
  specific call site instead of risking a silent shadow.

  Known limitation: the CLI's build-cache dependency scanner does not track the
  existence of a factory's helper-file imports, only its own resolved path, so
  deleting/renaming that third module can leave a stale build until a
  content change to a tracked file triggers a rebuild. Left as a follow-up.

- 98c9acd: Union-typed runtime locale for the `toLocaleDateString` sugar (#2324's union stage): when the locale argument is a REQUIRED prop typed as a closed string-literal union (`locale: 'en-US' | 'ja-JP'`), every member's default date pattern resolves at build time and the pattern argument lowers to a ternary over the runtime value — runtime locale switching with zero runtime CLDR on any backend, on both the SSR and client-JS paths. Optional unions (undefined would read the host locale), open `string` locales, and unions with an unrepresentable member keep refusing with BF021.

### Patch Changes

- @barefootjs/shared@0.24.0

## 0.23.0

### Minor Changes

- 3047ab8: Reactive-factory helpers (#931 round 2, #2325): factories may now return a
  shorthand object literal (`return { count, setCount }`) destructured as
  `const { count } = factory(...)`, and may be imported from a relative path.
  New diagnostics: BF111 (property renames in factory object returns/destructures),
  BF112 (imported factory capturing helper-module bindings); BF110 now also covers
  reactive-looking object-destructure call sites that previously failed silently.
  CLI: dependency scanner tracks `.jsx`/`.js` relative imports for cache invalidation.

### Patch Changes

- @barefootjs/shared@0.23.0

## 0.22.0

### Minor Changes

- fdc5b3e: Add `formatDate(date, pattern, timeZone)` (#2324): a pure-function date formatter with explicit inputs — pattern tokens `YYYY`/`MM`/`M`/`DD`/`D`, timezone `'UTC'` or a fixed `±HH:MM` offset — exported from `@barefootjs/client` and catalogued as the backend-neutral `format_date` template helper. SSR adapters lower the call through the builtin lowering-plugin registry and render it natively on every backend (Go, Ruby, Perl, PHP, Python, Rust) with byte-identical, golden-vector-pinned output; no locale, timezone database, or ICU data is consulted anywhere.
- 094d08e: Literal-locale `toLocaleDateString` sugar (#2324 slice 2): `date.toLocaleDateString('ja-JP', { timeZone: 'UTC' })` on a `Date`-typed prop — with a compile-time-literal locale and an explicit `'UTC'`/`±HH:MM` timeZone — now compiles. The compiler resolves the locale's default date pattern once at build time and lowers to the existing `format_date` helper on the SSR path and to `formatDate(...)` on the client-JS path, so output is byte-identical across all backends and the browser with no runtime ICU anywhere. Implicit-environment shapes (zero-arg, locale-only, runtime locale, IANA zone names) keep refusing with BF021, whose message now points at the explicit-input forms.

### Patch Changes

- @barefootjs/shared@0.22.0

## 0.21.4

### Patch Changes

- @barefootjs/shared@0.21.4

## 0.21.3

### Patch Changes

- @barefootjs/shared@0.21.3

## 0.21.2

### Patch Changes

- 29d2813: Fix #2300: a bare `class={record[key]}` attribute — a local const `Record`
  indexed by a prop, written directly as the attribute value rather than inside
  a template literal — now renders on every backend. The JSX→IR transform
  (`jsx-to-ir.ts`) lifts it into the same `lookup` IR part the `${record[key]}`
  template-literal form already produces, so it flows through the shared,
  already-working lookup path instead
  of a raw index access that the typed / strict backends (Go, minijinja, ERB,
  Jinja) mishandled for a function-local const — it is not a prop field, so
  those emitted an unpopulated `.Record` / nil lookup and the class rendered
  empty (or, on ERB, raised). `record-index-lookup` (the template-literal form)
  already proved every adapter renders the `lookup` part correctly. Covered by
  the new `local-record-union-index` conformance fixture.
  - @barefootjs/shared@0.21.2

## 0.21.1

### Patch Changes

- fbd5000: Add #2276: the change-time coupling rule (a subset extension merges only with
  fixtures in the same PR) is now written into `CLAUDE.md`, and its
  catalogue-half mechanical backstop lands for `array-method`. `@barefootjs/jsx`
  exports `ARRAY_METHOD_NAMES` — the positive registry of catalogued
  `array-method` names, exhaustiveness-pinned against the `array-method` union
  (adding a method without listing it fails to compile, mirroring
  `PARSED_EXPR_KINDS`). The coverage-ledger floor test then requires every
  listed method to have a covering fixture (or a documented allowlist entry),
  so a new catalogued array-method can't ship without conformance coverage.
  - @barefootjs/shared@0.21.1

## 0.21.0

### Minor Changes

- 10fa0df: Close #2292: apply the catalogued `Date` lowering (#2274) on the client-JS
  (CSR) path, not just SSR. A `Date`-typed prop's zero-arg accessor call
  (`createdAt.toISOString()`, `createdAt.getUTCFullYear()`, …) now works after
  hydration instead of throwing.

  - `@barefootjs/client` gains a `date(recv, op)` runtime helper (importable
    from `@barefootjs/client/runtime`), the client counterpart to every SSR
    adapter's `date` helper. `recv` tolerates a real `Date` OR the ISO-8601
    string a Date-typed prop arrives as post-hydration (props are JSON
    round-tripped with no type-aware revival); a nil/unparseable receiver
    degrades to the documented zero value (`''` for `toISOString`, else `0`)
    rather than throwing. Semantics match the SSR runtimes byte-for-byte
    (0-based `getUTCMonth`, UTC millisecond `toISOString`).
  - `@barefootjs/jsx`: the client emitter now lowers the same calls
    `datePlugin` lowers on the SSR side — reusing the exact `datePlugin`
    matcher (not a re-implementation), so SSR and CSR stay in parity — on both
    the static template path (`jsx-to-ir.ts`) and the reactive
    `createEffect` path (`ir-to-client-js/emit-reactive.ts`), emitting
    `date(<recv>, "<op>")` and auto-importing the runtime helper. A call
    lowers on the client iff it lowers on the server.

- 495a18f: Add #2274: a `date` catalogue entry lowering a zero-arg `Date.prototype` method call on a `Date`-typed prop (`createdAt.toISOString()`, `updatedAt.getUTCFullYear()`, …) to a backend-neutral `helper-call` LoweringNode instead of refusing it as an uncatalogued rich-type method call (#2273's `checkRichTypeMethodCalls` now exempts it).

  - `@barefootjs/jsx`: `date-lowering.ts` registers the `date` builtin lowering plugin recognizing `getUTCFullYear` / `getUTCMonth` / `getUTCDate` / `getUTCHours` / `getUTCMinutes` / `getUTCSeconds` / `getTime` / `toISOString`; the analyzer widens a destructured `Date`-typed prop's rich-type evidence so the plugin (and the #2273 refusal) can see through the destructure.
  - `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/php`, `@barefootjs/perl`, `@barefootjs/rust`: each runtime gains a `date(recv, op)` helper (`bf_date` / `bf.date` / `BarefootJS::Date` / `barefootjs.date`) accepting either the backend's own native date/time value or an ISO-8601 string, normalizing both to the same instant before dispatching `op` — pinned against the JS-normative golden vectors (epoch 0, a pre-1970 instant, a leap day, and the four-digit-year boundary). `getUTCMonth` is 0-based, matching JS; every accessor and `getTime` render as an integer; `toISOString` always renders millisecond precision, UTC.

  The Rust runtime additionally gains a hand-rolled proleptic-Gregorian calendar (`date.rs`, Hinnant's `civil_from_days`/`days_from_civil`) and a `JsValue::Date`/`minijinja::Value` native receiver shape — no new crate dependency.

### Patch Changes

- Updated dependencies [ea50cdc]
  - @barefootjs/shared@0.21.0

## 0.20.0

### Minor Changes

- 35945c6: Fix #2273: refuse a method call on a prop typed as a built-in host rich type (`Date`, `Map`, `Set`, `URL`, …) with no catalogued lowering, instead of silently transliterating it into template syntax that dies at request time.

  `Date` props (and the other host rich types) previously lowered as an opaque passthrough: `createdAt.toISOString()` compiled cleanly and rendered correctly on Hono/CSR, but on the SSR text-template adapters transliterated verbatim into the target syntax (a Go template method-value panic, a Jinja `AttributeError`, …) — a failure only visible once someone actually rendered the page. `checkRichTypeMethodCalls` (`packages/jsx/src/rich-type-refusal.ts`) closes that gap at compile time: it walks every expression position the compiler already lowers into a template and refuses with BF021 as soon as a call's receiver is provably a host rich type (`Date`, `Map`, `Set`, `WeakMap`, `WeakSet`, `URL`, `URLSearchParams`, `RegExp`, `Promise`, `Error`, `Symbol`, `BigInt`, `Function`) with no catalogued lowering. Verified against the full 2500+-unit `packages/jsx` suite and the `ui/components` corpus with zero false positives — the refusal only fires when `rich-type-evidence.ts`'s type resolution can _prove_ the receiver's type from `propsType`/`typeDefinitions`; any receiver it can't prove a type for (signal getter results, untyped/generic receivers, computed access, …) is silently allowed through, matching the existing BF021 filter/sort-comparator refusal's conservative-by-construction design.

  Two exemptions keep the escape hatches intact:

  - `/* @client */` opts the expression out of SSR lowering, same as every other BF021 shape.
  - A call a registered lowering plugin claims (`lowering-registry.ts`, #2057) is exempt — cataloguing an individual rich-type API (e.g. `Date.prototype.toISOString`) is a plugin's job, not a change to this refusal. That catalogue is tracked separately as #2274.

  All nine adapters' `conformance-pins.ts` now pin the new `date-method-uncatalogued` fixture to `{ code: 'BF021', severity: 'error' }` — including Hono, since the refusal runs ahead of `adapter.generate()` and applies even to adapters whose own runtime could otherwise evaluate the call.

### Patch Changes

- cba057d: Fix #2283: trace imports referenced only from module-level helper functions in the client-JS inliner.

  The final import-usage scan ran before module-level constant/function bodies were substituted into the generated code, so an import used only inside a module-level helper (e.g. a pure helper extracted to module scope that calls a relative-import function) was invisible to the scan and silently dropped — producing a runtime `ReferenceError` in the browser even though `bf build`, `tsc`, and vitest all stayed green. Imports referenced from component-body closures were unaffected, since their code was already part of the scanned text.

  Module-level declarations are now substituted first, so the usage scan sees the full generated code (including module-level helper bodies) before deciding which imports to keep.

  The placeholder substitutions also now use the `String.replace` replacer-function form, so a helper body or import path containing a literal `$&`/`$1`/`$$` sequence is spliced in verbatim instead of being reinterpreted as a replacement pattern.

- 92fea37: Fix #2282: loop-child reactive text now falls back to the Solid-style AST-flag classification, matching the loop-child reactive attribute path (#1673) and the top-level text path. Previously, a loop-item text expression read through a helper the string-level `classifyReactivity` heuristic couldn't see through (e.g. `labelAt(i)` where `const labelAt = (i) => labels()[i]`) silently kept its SSR value forever — no `createEffect` update, no console error — while a sibling reactive `className`/`style` on the same element kept updating correctly.
  - @barefootjs/shared@0.20.0

## 0.19.1

### Patch Changes

- 5b184a8: Fix #2260: the "controlled component" idiom (an internal signal, a controlled signal seeded bare from a prop, an `isControlled` presence memo, and a derived ternary memo — the shape `ui/components/ui/toggle`, `switch`, and `checkbox` all share) now honours a caller-supplied value in SSR output on every adapter, instead of only the uncontrolled default.

  - **`packages/jsx`**: `freeIdentifiers()` no longer reports the JS value-keyword `undefined` as a free variable (it parses as an `identifier` node, unlike `null`, which is a `literal`). This let `computeSsrSeedPlan`'s `classify()` correctly classify `props.X !== undefined` (the `isControlled` memo) as `derived` instead of `opaque` — the actual root cause on ERB, Jinja, and Rust (minijinja), which all consume the shared SSR-seed-plan machinery. Fixes the `toggle:gen:pressed:true` / `switch:gen:checked:true` / `checkbox:gen:checked:true` data points on those three adapters (their `defaultPressed`/`defaultChecked` sub-case already passed).
  - **`@barefootjs/go-template`**: Go bakes these values into the constructor rather than seeding in-template, and needed three coupled fixes: (1) a new `collectPresenceCheckedPropNames` collector recognizes `props.X !== undefined` as a nillability-requiring consumption, flipping the prop to the existing nillable `interface{}` representation (#2248) — presence is otherwise inexpressible on a concrete `bool` field; (2) `memoInitialFromParsedBody` gained a presence-check branch (`props.X !== undefined` → `in.X != nil`) and a ternary-over-getter-calls branch (`cond() ? a() : b()` where all three are signal/memo getters, not just the pre-existing string-literal-branch case) for the derived `isPressed`/`isChecked` memo; (3) `convertInitialValue`/`getSignalInitialValueAsGo` now type-assert a nillable-flipped prop reference against the consuming signal's own concrete type (unwrapping a `T | undefined` signal type annotation to `T`) instead of a bare reference — needed because the flip in (1) otherwise breaks a sibling signal's own initializer (`createSignal<boolean | undefined>(props.pressed)`) with a Go compile error (`interface{}` value into a `bool` field).

  Removes `toggle`/`switch`/`checkbox`'s `gen:pressed:true`/`gen:checked:true` `skipDataPoints` pins on ERB/Jinja/Rust, and those plus `gen:defaultPressed:true`/`gen:defaultChecked:true` on Go.

- 1c2b116: Fix #2265: a stateful destructured component whose signal seed references a destructured prop (`const [count] = createSignal(size ?? 1)` with `{ size }: { size?: number }`) no longer throws `ReferenceError: size is not defined` when the generated `hydrate(..., { template: (_p) => ... })` CSR fallback arrow evaluates.

  That module-scope arrow isn't a closure over `initXxx`'s `const size = _p.size` extraction, so a signal's initial value referencing a bare destructured prop needs the reference rewritten to `_p.size` ahead of time — the same treatment `templateExpr`/`templateArray`/`templateCondition` already give other IR positions (#2222 fixed the loop-source case; this is the signal-initial-value case, pre-existing independent of that fix). Adds `SignalInfo.templateInitialValue`, computed by the analyzer at signal-collection time via the existing `rewriteBarePropRefs` AST walk, and consumed by the CSR template's `normalizeSignalInitial`.

  Removes the `nullish-coalescing-destructured` CSR-conformance skip.

- d2fd918: Fix #2264: a reactive text child of the innermost element in a **depth-2 nested `.map()`** (three loop levels) now gets a `createEffect` update effect on the client, instead of being silently folded into the static clone template only.

  `collectInnerLoops` (`ir-to-client-js/collect-elements.ts`) gated reactive-text collection on whether the loop's array expression referenced `outerLoopParam` — but that variable is fixed at the OUTERMOST loop's param for the whole descent and never updated per nesting level. At depth 2, the innermost loop's array (`band.panels`) only references its immediate parent (`band`), not the top-level param (`page`), so the gate was always false and the text effect was dropped. The sibling `className`/`style` attribute effects on the same element were ungated and worked fine, and depth-1 nesting happened to pass the gate (its array does reference the top-level param), which is why the bug only showed at depth 2+.

  Reactive texts are now collected on the same unconditional terms as attrs/refs — `classifyReactivity` (used internally by `collectLoopChildReactiveTexts`) already filters out genuinely non-reactive reads against the loop's own param, so this doesn't introduce spurious effects for a fully-static inner array.

  - @barefootjs/shared@0.19.1

## 0.19.0

### Minor Changes

- 2246d40: Destructured optional props keep their TypeInfo and optional flag (#2259). `{ size }: { size?: number }` now resolves in `propsParams` exactly like the props-object style: primitive members carry their concrete type, every member carries `optional` derived from the type's `?` (or a destructure default), and generated export signatures render the `?` again. The client JS no longer synthesizes a zero default when extracting a defaultless optional prop — the binding stays `undefined` when absent, matching JS destructuring semantics and the SSR seed.

  The Go adapter additionally recognises the destructured `x ?? <literal>` signal seed (matched structurally on the signal's `ParsedExpr`), so the #2248/#2252 hoisted-fallback/nillable machinery now fires for destructured components instead of seeding the signal with a literal zero, and an optional no-default scalar consumed as a bare omittable attribute (`rows={rows}`) takes the same `interface{}` flip so the `{{if ne .X nil}}` omission guard keeps firing now that the field would otherwise resolve concrete.

  The dynamic-template adapters (ERB / Jinja / Mojolicious / Rust / Twig / Blade / Xslate) widen `collectNullableOptionalProps` to declared-optional primitives, keeping Hono-style attribute omission for optional props that previously arrived untyped — this also extends the omission guard to props-object-style optional primitives, matching the reference render.

  Known output change on Go: a destructured optional scalar consumed as a bare TEXT expression now renders its zero value when absent (the pre-existing props-object behavior) instead of empty — tracked as #2267.

- 1d50425: Export `PARSED_EXPR_KINDS` — a runtime registry of every `ParsedExpr` kind, exhaustiveness-pinned against the type union (adding a kind without listing it fails to compile). It is the denominator for the conformance coverage ledger (`spec/subset-conformance.md`): fixture coverage maps and the ledger-floor meta-test compute against this list.

### Patch Changes

- @barefootjs/shared@0.19.0

## 0.18.7

### Patch Changes

- fd73cf0: Perf: new `createSelector(source, fn?)` primitive (SolidJS-compatible, #2143 gap 5) — an O(changed) selection accessor for `class={isSelected(row.id) ? ... : ...}` patterns. Each row's effect subscribes to its own key instead of the raw signal, so a selection change re-runs two effects (deselected + selected row) regardless of list size. The returned accessor is `Reactive<>`-branded, so the existing type-based reactivity analysis recognises `isSelected(row.id)` with no analyzer changes beyond registering the export and a `needsTypeBasedDetection` trigger for bare selector usage outside `.map()`. `@barefootjs/hono` gains the matching SSR client-shim stub.
- 52e9b47: Fix #2222: fixes two bugs in the generated `hydrate(...)` `template:` lambda (a module-scope arrow, not a closure over `init`'s destructured locals).

  1. A `.map()` loop whose array source is a destructured prop threw `ReferenceError: <name> is not defined` in the CSR template — both the plain-`.map()` fallback and the simple-`filter().map()` path built `IRLoop.templateArray` from a bare `array =` assignment instead of going through `setArray`, so the `_p.`-rewritten form the chained paths already produce never made it into the template lambda.

  2. Inside a loop callback body, prop/const substitution was scope-blind: an outer destructured prop or an inlinable const's literal could get substituted at an occurrence that is actually the loop's own shadowing parameter (`values.map((label) => <li key={label}>{1 + label}</li>)` where `label` also names an outer prop or const). Fixed in three places, each scope-accurate rather than a coarse whole-component exclusion:
     - `rewriteBarePropRefs` now filters prop names out of `ctx.loopParams` (the transform position's live loop-param set, including destructured binding names and the index param) before rewriting bare identifiers to `_p.<name>`.
     - `generateCsrTemplateWithOpts`'s `loop` case now accumulates `loopBoundNames` per nesting level and filters them out of the child recursion's `csrEnv`, so an inlinable const / signal / memo never substitutes at a loop-shadowed occurrence.
     - `tryResolveIdentifierAsTemplateLiteral` (the IR-level const-literal fold used for e.g. `key={label}`) now guards on `ctx.loopParams`, so a loop-shadowed identifier is never baked to the outer const's literal — this fold runs at IR build time, so the fix applies to every adapter, not just CSR.

  Adds the cross-adapter conformance fixture `loop-param-shadows-outer-name` (`packages/adapter-tests/fixtures/`), which #2212/#2222 previously could not add because CSR threw on this shape before either fix landed. It passes on every adapter except Go, which has its own, unrelated shadowing bug in `convertExpressionToGo`'s `+`-operator type resolution (tracked as #2236 and declared as a `renderDivergences` skip, not fixed here).

  Scope note: this is the loop-shadow slice of #2235 (whole-component const-shadowing on SSR adapters is #2221, already fixed) and does not touch #2236 (Go operator-type shadowing) or #2237 (record-literal shadowing), both still open.

- 638b774: Fix #2219: an inner reactive `.map()` whose item root is an SVG element (`<line>`, `<circle>`, ...) no longer renders invisibly. `template.innerHTML` always parses in the HTML namespace, so a bare SVG-rooted item cloned as an `HTMLUnknownElement` — present in the DOM, but never drawn by the SVG renderer, with no error.

  The fix wraps SVG-rooted item templates in a synthetic `<svg>` and descends one extra level (`.firstElementChild.firstElementChild`) before cloning — the same `templateRootIsSvg` idiom the top-level (#135/#1088) and branch-arm paths already used, now applied to the inner-loop reactive clone (`stringify/inner-loop.ts`, the issue's root cause). While auditing sibling clone sites for the same bug class, the static-loop CSR-materialize single-root and multi-root clones (`stringify/loop.ts`, the #1247 path) turned out to have the identical gap and are fixed alongside it.

  HTML-rooted templates keep byte-for-byte identical output; only SVG-rooted item templates — previously broken and invisible — change.

- f2faa2a: Fix #2218: a nested (inner) `.map()` callback that declares a positional index parameter and references it — as `key={i}`, in a reactive text/attribute expression, in a template interpolation, in a `.map()` block-body preamble local, or in an event handler / ref callback / child-component prop — no longer throws `ReferenceError: i is not defined` in the generated client JS (which previously left the inner loop rendering nothing on the client).

  `NestedLoop` now carries the IR loop's `index` param (mirroring `TopLevelLoop` / `BranchLoop`), `loopKeyFn` threads it into the `mapArray` keyFn signature (`(item, i) => String(i)`), and the renderItem / `forEach` body binds the user's index name to the synthetic positional index (`const i = __innerIdx<uid>`) as the first prelude statement — on both the composite inner-loop path and the conditional-branch-arm path (`loop → conditional → inner loop`). Sibling of the #2189 fix, which covered the same class of bug for delegated event handlers only.

  The alias is gated by an AST-based free-identifier scan across every surface the body can read the index from (key, reactive texts/attrs, map preamble, item template interpolations, events, refs, component props), so a declared-but-unreferenced index emits no alias binding. Note that the keyFn signature itself now includes the index param whenever the callback declares one — matching how top-level and branch loops have always emitted it — so nested loops that declare an index see that (behavior-neutral) signature change even when the key doesn't reference it; loops without an index param keep byte-for-byte identical output.

- 1cab45b: Fix #2209: the conformance test harness (`test-render.ts`, not any build/compile path) can now seed a signal initializer or prop default whose source is a compound expression over `props` — e.g. `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))` — instead of only recognizing a small fixed catalogue of regex-matched shapes (`props.x`, `props.x ?? default`, a bare literal).

  `@barefootjs/jsx` adds `evaluateSignalInit`/`tryEvaluateSignalInit` (`signal-init-eval.ts`), a test-harness-only sandboxed real-JS evaluator (`new Function`, with a blocked-globals allowlist and a JSON-shaped-value transport check) that replaces 7 near-duplicate regex-based evaluators previously copy-pasted across each template-string adapter's `test-render.ts`. Every prior recognized shape still works identically; the compound `.map()`/spread shape (and any future shape over `props` + literals) now resolves correctly instead of silently seeding `null`/unset.

  Go template additionally replicates, in its generated test-harness render program, the documented "the route handler populates a signal-backed loop-body child-component slice at request time" contract (`buildDynamicChildLoopSeeding`) — the constructor already seeded the loop's datum slice correctly; only the child-component Props slice the template ranges over had no harness-side population path.

  `todo-app` / `todo-app-ssr` graduate out of `render-divergences.ts` on all 8 adapters and now render byte-correct against the Hono reference.

- ecf3f14: Fix #2231: a FULLY-STATIC (module-const array, not a signal or a prop) nested loop's inner `.map((sub, i) => ...)` index param, referenced in a child-component prop, no longer throws `ReferenceError: i is not defined` at hydration.

  Follow-up to #2218 (PR #2230), which fixed the reactive (`mapArray`) and branch-arm paths via `loopKeyFn` + the renderItem alias — this family never goes through either, so it needed its own fix. The `inner-loop-nested` shape (`build-static-array-child-init.ts`) hardcoded the synthetic `__innerIdx` as the inner `forEach`'s second param, so a declared-and-referenced index name like `i` compiled to `get label() { return i }` with `i` unbound — `initChild`'s first read of that prop getter threw at hydration. `component-rooted-inner-loop` (#1725) declared no index params at all, leaving both outer and inner index names unbound the same way.

  The fix emits the user's declared index name directly as the `forEach`'s second param — the same idiom the outer loop has always used (`elem.index || '__idx'`) — instead of a synthetic placeholder. No alias binding is needed: `forEach` supplies the real array index positionally.

  Byte stability: loops that declare no index param keep byte-for-byte identical output (`__innerIdx` fallback for `inner-loop-nested`, bare single-param `forEach` heads for `component-rooted-inner-loop`). `inner-loop-nested` loops that DO declare an index see the `forEach` param renamed from `__innerIdx` to the user's name, and the child-offset expression (`__ic.children[...]`) follows it — a behavior-neutral rename, not a semantic change.

- 752ee52: Fix #2208: a `.map()` loop source that is a fully-static array/object literal — either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a function-scope local `const` with no prop/signal/function-call dependency in its initializer — no longer refuses with BF101 on any of the 8 non-Hono template adapters.

  `@barefootjs/jsx` adds `evaluateStaticLiteral`/`resolveStaticLoopSource` (`static-literal.ts`), a shared compile-time evaluator for a `ParsedExpr` that resolves to a fully compile-time-known JS value. The 7 template-string adapters (Jinja, minijinja/Rust, Twig, Blade, ERB, Mojolicious, Xslate) each serialize the resolved value into their own native array/object literal syntax and inline it directly in the loop header, the same way a module-scope const's value is already seeded. A runtime-computed local (`Object.entries(props.tags).filter(...)`, #2069) is unaffected and still refuses.

  Go template additionally bakes each item's child-component props and `data-key` directly into the generated `New<Name>Props` constructor when the loop body is a single child component with a plain-value prop set (`analyzeBakeableStaticChildLoop`), since Go's `{{range .ListItems}}` template already exists for that shape and only needed the constructor data. A plain-element loop body (no child component) is out of scope for this fix on Go — see the follow-up issue for that narrower gap.

- 42e9066: Perf: new `runtimeBundle: 'treeshake-exact'` build mode (#2143 gap 4) drops the always-kept public mount API (`render`, `hydrate`, `flushHydration`, `rehydrateAll`, `rehydrateScope`, `disposeScope`, `setupStreaming`, `createSearchParams`) that `'treeshake'` (the default) unconditionally keeps in `barefoot.js` regardless of whether the project actually uses them. Under `'treeshake-exact'` these names ship only if the compiled output, `bundleEntries`, `externals`, or an explicit `runtimeKeep` entry actually reaches them — a hand-written page script the CLI never compiles (e.g. an inline `<script type="module">` calling `hydrate()` directly) must list any such name in `runtimeKeep` or it's silently dropped. Fully opt-in; `'treeshake'` stays the default with unchanged behavior. Also fixes a real crash-to-full-copy bug the new mode could hit: a project with zero reachable runtime exports now skips `barefoot.js` generation (and removes any stale copy from a prior build) instead of failing into shipping the entire uncompressed runtime.
  - @barefootjs/shared@0.18.7

## 0.18.6

### Patch Changes

- 4144cb2: Lower `dangerouslySetInnerHTML={{ __html: '...' }}` on the 8 non-Hono template adapters (blade, erb, go-template, jinja, minijinja, mojolicious, twig, xslate) when `__html` is a compile-time string literal — previously this refused with `BF101` on every template adapter (Hono/CSR already rendered it correctly). The literal is spliced directly into the adapter's own template source as trusted text, guarded per-adapter against that language's own template metacharacters (`{{`/`{%`/`{#` for Go/Jinja/minijinja/Twig, `<%` for ERB/Mojolicious, `{{`/`{!!`/`<?`/`@directive` for Blade, `<:` for Xslate) so a literal containing one of those sequences refuses loudly instead of being silently reinterpreted as a live template construct. A dynamic (non-literal — signal, prop, template literal with substitutions, local `const`) `__html` value still refuses with a purpose-built `BF101` on all 8 template adapters; Hono/CSR continue to support it. Recognition, static-literal extraction, and the per-adapter metachar guards all live in one shared module (`packages/jsx/src/adapters/dangerous-inner-html.ts`) so the injection-safety-relevant policy is defined in exactly one place. Dynamic-value support on template adapters is tracked separately: https://github.com/piconic-ai/barefootjs/issues/2215.
- 20a3d27: Resolve a bare-identifier callback passed to a value-position higher-order array method (`tags.map(format).join(' ')`, where `format` is a same-file `const`/`function` declaration rather than an inline arrow) to its declaration, one hop, reusing the same scope-resolution machinery #2090 established for `.sort(fnref)` comparators. Previously this refused with `BF101` on every non-Hono template adapter since there was no arrow body to serialize into the runtime evaluator. Generalizes to every method in the higher-order callback set (`map`, `filter`, `sort`, `toSorted`, `reduce`, `reduceRight`, `every`, `some`, `find`, `findIndex`, `findLast`, `findLastIndex`, `flatMap`), not just `.map`. Resolution respects lexical scoping — a bare identifier bound by an enclosing callback arrow's own parameter, or by an enclosing loop's item/index variable, is left unresolved rather than mis-resolved against a same-named module-scope const/function. Also fixes all 7 non-go-template adapters (Blade, Twig, Jinja, minijinja, ERB, Mojolicious, Xslate) whose text-position expression rendering wasn't threading the IR-carried pre-parsed expression tree through, silently discarding the resolution (and any other future `.parsed`-carried optimization) for that position.
- 09e8eb9: Perf: hoisted single-root `mapArray` loop bodies (#2143 gap 1) now resolve reactive attr/text/ref slots on a fresh clone via compile-time child-index paths (`.firstChild.nextSibling...`, Solid-style) instead of a per-row `qsa()`/`$t()` runtime lookup, computed from the loop's existing skeleton IR and bailing to the runtime lookup for any loop shape the HTML parser could restructure (tables, `<select>`, `<p>` auto-close, `<pre>`/`<template>`, cross-tag auto-close groups, or content a bare `<tr>` would foster-parent out of the row) or for hydration. `@barefootjs/client` exports the existing text-marker helper as `tAfter` for this codegen to call.
- 60a0919: Fix #2212: `a + b` where BOTH operands are bare identifiers (destructured string props, or same-file string `const`s) — not a string literal, template literal, zero-arg getter, or `props.x` member — now correctly lowers to Twig's `~`, Blade's `.`, Mojolicious's `.`, or Xslate's `~` concat operator instead of falling through to native numeric `+`, which fatals at PHP render time and silently coerces to `0` at Perl render time. Residual of #2163/#2176: `isStringTypedOperand` (`@barefootjs/jsx`) had no `identifier` arm, so a component's own destructured string props (`{ first, last }: { first: string; last: string }`) and same-file string consts were never recognized even though `isStringConcatBinary` already existed to route them correctly. Jinja/minijinja and ERB are unaffected — their native `+`/string interpolation already concatenates strings correctly without any static compile-time decision, so this issue's original "Twig, Blade only" scope is corrected to include Mojolicious and Xslate (Perl's `+`, like PHP's, is numeric-only).
  - @barefootjs/shared@0.18.6

## 0.18.5

### Patch Changes

- 7bd1762: Decode JSX character references in Phase 1 and escape static content on emit. JSX defines `&copy;` in literal text (and in quoted attribute values) as the character `©` — Babel, esbuild, and TypeScript's JSX emit all decode at parse time — but the compiler carried the RAW source text through the IR, so every template adapter re-emitted the undecoded entity (`html-entity-text` divergence) and none escaped HTML metacharacters in static attribute values (`static-attr-escape`: `title="Fish & Chips"` reached the output unescaped). Phase 1 now decodes via the new `decodeEntities` (`@barefootjs/shared`; numeric references fully, named references from a curated table — unknown names degrade consistently on every backend), so `IRText.value` and static attribute values carry the semantics. Emission escapes per context: the eight template adapters and the client-JS `innerHTML` template builders route static text and attribute values through the shared `escapeHtml` (`& < > "`), and the Hono adapter re-encodes for JSX source (adding `{`/`}`). Both fixtures graduate from all eight adapters' `renderDivergences` declarations and from the CSR conformance skip list.
- 69bfd35: Thread the `.map()` index param through the list-item event-delegation dispatcher. When a delegated handler closed over the callback's index (`items().map((item, i) => <button onClick={() => handle(i)} />)`), `bf build` lowered the per-item handler into a single delegated listener that re-derived the _item_ from `data-key`/DOM position but dropped the _index_ — so `i` was a dangling reference and the handler threw `ReferenceError: i is not defined` the first time it fired (item-property access like `item.id` worked because that was re-derived). The dispatcher now re-derives the index from the same runtime source the item comes from — `arr.findIndex(...)` for keyed lookups, the already-computed DOM position for the index-based lookups — and binds it under the user's param name. Output is unchanged for handlers that don't reference the index.
- 9a9f7ce: Fix nested-loop `data-key` attributes to carry the depth suffix (`data-key-1`, `data-key-2`, ...) that the Hono/JS reference already emits for a `.map()` nested inside another `.map()`. Both the CSR client-JS path (`ir-to-client-js`'s `loopDepth` recursion counter) and the Hono SSR adapter (a `loopKeyStack`) already derived this independently at render time; the eight template (non-JS) adapters had no such mechanism at all and always emitted plain `data-key` regardless of nesting, so an inner loop's items were indistinguishable from the outer loop's for client-side reconciliation.

  `IRLoop` gains a `depth` field (0 = outermost), computed once in Phase 1 (`jsx-to-ir.ts`, a `ctx.loopDepth` counter incremented/decremented in lockstep with `ctx.loopParams` around each `.map()` callback) — the single IR-computed source of truth every adapter now reads instead of re-deriving nesting depth on its own. Each of the eight adapters threads the loop's own `depth` through its `renderLoop`/`renderAttributes` call (a per-adapter save/restore field mirroring the existing `inLoop` boolean), so `key` → `data-key`/`data-key-N` matches `keyAttrName()` in `ir-to-client-js/utils.ts` exactly.

  Also fixes a related, previously-undiscovered Jinja bug this fixture exposed: the adapter's member-access emitter lowered `obj.field` through Jinja's `.` (attribute-then-item) resolution, so a dict-shaped JS object with a field literally named `items`/`keys`/`values`/`get`/... resolved to Python's _built-in dict method_ of the same name instead of the field's value (`group.items` → `TypeError: 'builtin_function_or_method' object is not iterable`). Both Jinja member-access emitters now lower to bracket/item access (`obj['field']`, Jinja's `getitem`, key-first), which cannot collide with a dict method name.

  `nested-loop-outer-binding` graduates from a render divergence to a passing render on all eight template adapters.

- 3779c8d: Fix `Object.entries(prop).map(([k, v]) => …)` (and `.keys()`/`.values()`) over an object-shaped prop — previously broken on all 8 template adapters (empty output, wrong keys, or a Go runtime crash).

  The compiler only recognized the array instance-method form (`arr.entries()`/`.keys()`/`.values()`, zero-arg property access) as an iteration-shape loop source — never the static method form `Object.entries(x)`/`.keys(x)`/`.values(x)` on a plain object (one argument, callee `Object.<method>`). Unrecognized, it silently parsed as a generic call and fell through every adapter's expression lowering treating the literal `Object` identifier as a bogus prop reference.

  - Added `IRLoop.objectIteration?: 'entries' | 'keys' | 'values'`, a shared IR field distinct from the existing array-only `iterationShape` (the object case's "index" is a string key, and the collection is a map/dict/hash, not an array/slice — a genuinely different lowering shape, not a variant of the array one). A new `isObjectIteratorCall` recognizer (mirroring the existing `isIteratorShapeCall`) strips the `Object.<method>(...)` wrapper in `transformMapCall`.
  - **Jinja / Twig / minijinja(Rust) / Blade**: lower straight to native map/dict iteration (Python `dict.items()`, PHP `foreach`, minijinja's `|items` filter) — these four preserve JS `Object.entries()`'s insertion-order semantics natively, verified per-language.
  - **Text::Xslate**: `.kv()`/`.keys()`/`.values()` Kolon methods — verified to give deterministic alphabetically-sorted order.
  - **Go**: needed no adapter code changes — the existing generic `{{range $k, $v := .Field}}` lowering already works, since Go's `range` is polymorphic over maps (sorted-by-key via the stdlib's own `fmtsort`).
  - **Mojolicious**: `sort keys %{$hash}`, mirroring the existing `sort keys` convention already used elsewhere in the shared Perl runtime for the same reason (hashes have no native order).
  - **Blade / Twig (PHP)**: added `entries()`/`keys()`/`values()` helper methods to the shared `@barefootjs/php` runtime (`BarefootJS.php`) — Twig's `{% for %}` can't iterate a plain `stdClass` (not `Traversable`); these do a defensive `(array)` cast, which preserves PHP's own insertion order.
  - Go, Rust, and Mojolicious/Xslate lower to a **deterministic sorted-by-key** iteration rather than true JS insertion order, which is physically unrecoverable from those languages' native map types once constructed — documented as a permanent known limitation on `IRLoop.objectIteration`'s docstring, not a follow-up.
  - Fixed a related client-JS regression this surfaced: an object-shaped loop source that happens to be a static module-scope const (e.g. `const chartConfig = {...}`) was previously miscategorized as a "static array" (which assumes a real array, calling `.forEach()`/`.map()` on it) — `isStaticArray` now excludes any `objectIteration`-shaped loop, routing it through the dynamic `mapArray()` reconciliation path instead, whose array-expression reconstruction (`applyObjectIterationWrap`) already handles it correctly.

  `object-entries-map` graduates from a render divergence to a passing render on all 8 adapters; `ui/compat.lock.json` and the divergence declarations are updated accordingly.

  Also fixed the SAME gap in `@barefootjs/hono` (the JSX/JS reference renderer used for `expectedHtml` generation and real Hono apps) — it re-emits real JS for SSR, so it needed the identical `Object.entries/keys/values(x)` reconstruction as the client-JS emitter, caught by its own conformance suite in CI.

- 7e12b55: Fix `user?.name ?? '…'` (optional chaining into an object-shaped prop) failing at render time on the Go and Ruby ERB adapters.

  The shared `ParsedExpr` `member` variant gains an `optional: boolean` field, set from the source `?.` token (`ts.isPropertyAccessExpression`/`ts.isElementAccessExpression`'s `questionDotToken`) and threaded through every rewrite/copy site so it survives destructure and callback-body rewrites. `ParsedExprEmitter.member()` now receives this flag; six of the eight adapters (Jinja, Twig, minijinja, Text::Xslate, Blade, Mojolicious) ignore it outright because their existing member-access lowering is already null-safe by construction — Jinja/Twig/minijinja/Xslate's `[]`/`.` accessor swallows a `None`/`undef` receiver, and Blade already routes every access through the null-safe `data_get()` helper.

  Go and ERB act on the flag:

  - **Go**: an `optional` access routes through the runtime's existing nil-safe reflection getter (`bf_get`/`getFieldValue`, `bf.go`) instead of a literal `.Field` dot-chain, which panics evaluating a field on a nil interface/pointer (`nil pointer evaluating interface {}.Name`).
  - **ERB**: an `optional` access emits Ruby's native safe-navigation form (`obj&.[](:key)`) instead of plain `obj[:key]`, which raises `NoMethodError` on a `nil` receiver.

  Both routes only guard the single hop actually written with `?.` — a following plain `.c` after an optional `a?.b` is not (yet) short-circuited, so this does not yet match JS's whole-chain short-circuit semantics; see the `member` variant's docstring.

  `optional-chaining-prop` graduates from a render divergence to a passing render on both adapters.

- be2b48d: Support `String.prototype.replaceAll(pattern, replacement)` with a string pattern. Previously refused at compile time with BF101 (no lowering existed); the string-pattern form now lowers through a new `replaceAll` `ArrayMethod` IR member — parsed with the same arity/regex/object-literal gates as `.replace` (a regex-literal pattern stays refused, matching `.replace`'s deferred-form treatment) — to a dedicated all-occurrences helper on every backend: Go `bf_replace_all` (`strings.ReplaceAll`), the shared Perl runtime's `replace_all` (Mojolicious + Text::Xslate, index/substr loop keeping the replacement literal), Python's `bf.replace_all` (native `str.replace`, already global by default), Ruby's `bf.replace_all` (an index/splice loop — deliberately not `String#gsub`, which interprets `\1`/`\&` backreferences in the replacement even for a literal pattern), the shared PHP runtime's `replace_all` (`str_replace`, with the empty-pattern case hand-rolled since PHP's `str_replace("")` is a no-op unlike JS), and Rust's `bf.replace_all` (native `str::replace`, already global by default).

  A dedicated helper, not the existing `.replace` lowering with a flag — reusing the first-occurrence helper would have silently truncated the replacement to one match. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) mirror `.replace`'s cases with a multi-occurrence receiver as the flagship, catching that exact swapped-lowering bug on every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP) plus a matching Rust vector. The `string-replaceall` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- 9b3707a: Support `String.prototype.trimStart()` / `.trimEnd()`. Previously refused at compile time with BF101 (no lowering existed); each now lowers through a dedicated `trimStart` / `trimEnd` `ArrayMethod` IR member — separate members, not a shared `trim` member with a `side` flag, matching the existing `padStart`/`padEnd` and `startsWith`/`endsWith` precedent — to a dedicated one-sided helper on every backend: Go `bf_trim_start` / `bf_trim_end` (`strings.TrimLeftFunc` / `TrimRightFunc` with `unicode.IsSpace`), the shared Perl runtime's `trim_start` / `trim_end` (Mojolicious + Text::Xslate, one-sided `\s` regex), Python's `bf.trim_start` / `bf.trim_end` (native `str.lstrip()` / `rstrip()`), Ruby's `bf.trim_start` / `bf.trim_end` (one-sided `\p{Space}` regex), the shared PHP runtime's `trim_start` / `trim_end` (one-sided `preg_replace`), and Rust's `bf.trim_start` / `bf.trim_end` (native `str::trim_start()` / `trim_end()`).

  Neither has an array equivalent, so unlike `.slice()` there's no receiver-type ambiguity to resolve — each is a plain new method with runtime-type dispatch shared with `.trim()`. Dedicated one-sided helpers, not the existing `.trim()` lowering with a flag — reusing the both-sides helper would have silently stripped whitespace from the wrong side. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) and hand-written runtime unit tests mirror `.trim()`'s cases with a both-sided-whitespace receiver as the flagship, catching that exact swapped-lowering bug on every runtime. The `string-trim-sided` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- Updated dependencies [7bd1762]
  - @barefootjs/shared@0.18.5

## 0.18.4

### Patch Changes

- a9383fd: Lower JS string-concatenation `+` to the target language's concat operator on backends whose `+` is numeric-only. `'Hello, ' + name + '!'` reached Perl `+` (renders `0` — both strings numeric-coerce) and PHP `+` (fatals with "Unsupported operand types: string + string"). The string-typed-operand classification lives in the shared layer (`isStringTypedOperand` / `isStringConcatBinary`, exported from `@barefootjs/jsx` — promoted from the Mojo/Xslate adapters' local copies and extended with template-literal and nested-`+` arms); each emitter only maps the shared decision to its own operator: Perl EP `.`, Kolon `~`, Twig `~`, Blade `.`. The `string-concat-plus` fixture graduates from those four adapters' `renderDivergences` declarations (Jinja, minijinja, and ERB already concatenate natively; the Go adapter has the same symptom but lowers expressions through its own pipeline, so its entry stays for a follow-up).
- 23cc4dc: Normalize intrinsic-element attribute names ONCE in Phase 1: `IRAttribute.name` now carries the HTML/SVG attribute name, so every adapter emits it verbatim. The shared `dom-prop` classifier grows an `HTML_CAMEL_ALIASES` table (React-style camelCase → HTML: `tabIndex` → `tabindex`, `maxLength` → `maxlength`, `autoComplete` → `autocomplete`, `readOnly` → the boolean `readonly`, `spellCheck` → the enumerated `spellcheck`, …) consulted by both `toHTMLAttrName` (now applied in `jsx-to-ir`'s `processAttributes`) and `toHTMLAttrNameRuntime` (spread paths). Previously each adapter mapped at most `className` → `class` itself and every other alias leaked into the emitted HTML as an unknown attribute the browser ignores — `htmlFor` never became `for` (broken label association on template backends), `readOnly` rendered as `readOnly="true"` vs bare presence depending on backend, and SVG `strokeWidth`/`strokeLinecap` passed through unmapped. Component props (`IRProp`) keep the user's API names; unknown names (`data-*`, custom-element attributes, `viewBox`-style case-sensitive SVG XML names) pass through unchanged. The `camelcase-attributes`, `svg-icon`, and `boolean-attr-literals` fixtures graduate from every adapter's `renderDivergences` declaration and the CSR skip list.
- 438f2fe: Preserve source grouping when re-emitting binary expressions as infix template text. `(count() + 2) * 3` parses into an unambiguous `ParsedExpr` tree, but the EP/Jinja-family emitters joined operands textually (`l op r`), re-exposing the text to the target language's precedence — the SSR output silently computed `count + 2 * 3` (10 instead of 18) on Mojolicious, Text::Xslate, Twig, Jinja, Blade, and minijinja (ERB and Go already parenthesized). The grouping decision now lives in the shared layer as `groupBinaryOperand` (exported from `@barefootjs/jsx`): a compound operand (binary/logical/conditional) is parenthesized, leaf operands stay unwrapped so existing simple emissions are byte-identical. The `arithmetic-text` fixture graduates from those six adapters' `renderDivergences` declarations.
- Updated dependencies [23cc4dc]
  - @barefootjs/shared@0.18.4

## 0.18.3

### Patch Changes

- a46d4a5: Fold the JSX render-nothing literals in Phase 1: `{null}`, `{undefined}`, `{true}`, and `{false}` in child position now produce NO IR node, matching JSX semantics (`{0}` still renders "0"). Previously the literal fell through to the scalar-expression fallback and each backend stringified it its own way — the Hono reference rendered the text "null" for `{null}` while template adapters rendered "false" for `{false}` (the `falsy-text-values` divergence from the Priority-12 sweep). With the fold living in the IR producer, every adapter — including CSR client JS — agrees by construction; the fixture graduates from every adapter's `renderDivergences` declaration and the CSR skip list.
  - @barefootjs/shared@0.18.3

## 0.18.2

### Patch Changes

- 4c722c8: Publish each template adapter's render-level conformance divergences as a machine-readable `renderDivergences` export (new `RenderDivergences` type in `@barefootjs/jsx`) — the render-level sibling of `conformancePins`. The Priority-12 edge-case sweep (#2168) skipped fixtures that render differently from the Hono reference via per-test-file `skipJsx` literals, which made the docs compatibility matrix look all-green while divergences were only visible in test-file comments. Each adapter now declares those fixtures (with a one-line rationale) in `src/render-divergences.ts`; its conformance suite derives `skipJsx` from the same object so the published declaration and the test skips cannot drift, and `packages/compat` publishes both pins and render divergences in a new `fixtureDivergences` section of `ui/compat.lock.json`, rendered honestly on the docs compatibility-matrix page. No adapter runtime or codegen behavior changes.
  - @barefootjs/shared@0.18.2

## 0.18.1

### Patch Changes

- @barefootjs/shared@0.18.1

## 0.18.0

### Minor Changes

- 99cfd04: Support `x ?? {}` (an empty object-literal `??` fallback) on every SSR template adapter (#2087), fixing the `chart` UI component's `<ChartConfigContext.Provider value={{ config: props.config ?? {} }}>`, the last remaining `ui/compat.lock.json` failures (erb, jinja, minijinja, mojolicious, twig, xslate all now `ok: true` — 496/496).

  The shared `isSupported` gate (`packages/jsx/src/expression-parser.ts`) previously refused any expression containing a standalone object literal, including one used only as `??`'s fallback operand. `logical` now narrowly admits an EMPTY object-literal right operand of `??` specifically — not `&&`/`||`, and not a non-empty object literal, both of which still refuse. Every template adapter's `??` lowering already had a correct definedness test; only the right-operand VALUE emit needed to change: erb/jinja/minijinja/twig/xslate/mojolicious's `objectLiteral` dispatcher now emits the language's real empty dict/hashref literal (`{}`) for the zero-property case, matching the `'{}'` convention their spread-codegen (`objectLiteralToXxx`) already used, instead of the filter-context truthy sentinel leaking into value position.

  Go templates have no object/map literal syntax at all, so `GoTemplateAdapter.objectLiteral` now self-reports BF101 for a bare value-position `x ?? {}` (the shared gate no longer does, since it now considers the expression supported) and falls back to the safe `""` string sentinel, so the emitted action stays valid Go template syntax instead of splicing an `[UNSUPPORTED: …]` marker into an `or`/`and` operand.

  Go's own object-shaped context PROVIDER value now actually lowers, closing the gap the first draft of this change left open: `ContextConsumer` (`packages/jsx/src/augment-inherited-props.ts`) gained a `defaultKind: 'object'` marker so the Go adapter can tell an object-shaped `createContext` default apart from "no default" (previously both collapsed to `defaultValue: null`); the other six SSR adapters don't consult it; their consumer seed's default only matters with no enclosing Provider, which none of this fixture's shapes exercise. `GoTemplateAdapter.contextConsumerGoType`/`contextConsumerGoDefault` now type such a consumer field `map[string]interface{}` (default the nil-safe empty map) instead of the scalar `string` fallback that crashed real `go run` execution (`can't evaluate field Config in type string`). `extendProviderContext` now also lowers an OBJECT-LITERAL provider value via the new `providerObjectValueToGoMap` / `lowerProviderMapMemberValue` (reusing `objectLiteralToGoMap` / `parsedLiteralToGo` for literal members, plus a dedicated `props.X ?? {}` type-assert-and-fallback shape for #2087's exact chart pattern) into a `map[string]interface{}` Go expression baked into the descendant's constructor call; any member outside that narrow surface (a getter, a callback, an unresolvable expression) still bails the whole value, leaving the consumer on its `createContext` default — unchanged from before this fix. The consumer's own `ctx.config.label` read now lowers through the runtime's case-tolerant `bf_get` (`getFieldValue`, `runtime/bf.go` — already used by the sort/project helpers, now also registered as a template func) instead of a plain `.Ctx.Config.Label` dot-chain, which would require an exact-cased struct/map field that never exists.

  New conformance fixture `context-provider-nullish-object-fallback` pins the exact chart shape (a context-provider value member falling back to `?? {}`, consumed by a child reading a missing key off it) across all seven template adapters, including go-template — no adapter skips it; `go run` executes the generated component for real.

- 477406d: Dynamic `.flat(depth)` and a widened `ParsedExpr` runtime evaluator, across all six runtime implementations (#2094, refs #2069).

  - **Dynamic `.flat(depth)`**: a non-literal depth expression (a numeric prop, signal read, arithmetic, …) that itself resolves to a supported `ParsedExpr` is now accepted instead of refusing with BF101 — the depth is coerced at render time per JS `ToIntegerOrInfinity` (truncate toward zero; NaN / negative → `0`; `Infinity` / a huge finite value → flatten fully). The `array-method`/`flat` IR node gains an optional `depthExpr`; the shared `flatMethod` emitter interface widens to `FlatDepth | { expr: ParsedExpr }`. Every runtime routes a dynamic depth through a NEW `flat_dynamic`-family helper (Go `bf_flat_dynamic`/`FlatDynamicDepth`, Perl `bf->flat_dynamic`, Ruby/Python/PHP `flat_dynamic`, Rust `bf.flat_dynamic`) — deliberately separate from the existing `flat` helper (whose `-1` argument is a compile-time sentinel meaning "flatten fully", the opposite of what a genuinely dynamic `-1` means per JS). Coercion parity is pinned by new `flat_dynamic` golden helper vectors run by every backend.
  - **Evaluator nested-callback widening**: the higher-order-callback runtime evaluator (`serializeParsedExpr`/`toEvalNode`) now serializes `.map(cb)` / `.filter(cb)` (1- or 2-param arrows, recursively — nesting is unbounded) and `.join(sep?)` instead of refusing them, so a predicate/projection body like `x => x.tags.filter(t => t.active).length > 0` or `posts.flatMap(p => p.tags.map(t => '#' + t)).join(' ')` now lowers on every template adapter instead of surfacing BF101. `.map`/`.filter` reuse the ordinary `call`/`member`/`arrow` node shape (not a bespoke wrapper), matching the shape the `eval-vectors.json` golden corpus already carries. A nested `.some`/`.find`/`.every`/`.sort`/`.reduce`/`.flat`/`.flatMap` inside a callback body is still refused. All six runtime evaluators implement the new node shapes (Go `eval.go` as the reference, ported to Perl `BarefootJS::Evaluator` — shared by Mojolicious and Xslate — plus Ruby, Python, PHP, and Rust), with 11 new golden eval-vector cases pinning cross-backend parity (join semantics incl. null→`''`, 2-param arrows, the `.length` composition, and a doubly-nested map+join).
  - **`.flatMap(fn, thisArg)`**: the already-correct 2-arg form (the parser has always kept `thisArg`, and every adapter has always ignored it — arrows ignore `this`) is now pinned by a conformance fixture.

  New conformance fixtures (`array-flat-dynamic-depth`, `array-flatmap-nested-map`, `array-flatmap-nested-filter-join`, `array-flatmap-thisarg`) run on every adapter.

- 36fec0e: Lower array-index / nested / rest destructure `.map()` callback params on all template adapters (#2087, refs #2069).

  `LoopParamBinding` gains a structured `segments` path (field/index steps with `isIdent` classification) and the shared gate — renamed `isLowerableLoopDestructure`, old name kept as a deprecated alias — now admits fixed bindings at any path depth (`([k, v])`, `{ cells: [head] }`, `{ user: { name } }`), array-rest (`[first, ...tail]`, lowered as the exact slice), and object-rest used as member access or as a `{...rest}` spread onto an intrinsic element (lowered as a true residual bag via a new per-adapter `omit` runtime helper feeding the existing `spread_attrs` pipeline; ERB uses native `Hash#except`).

  The `rest-destructure-{object-spread,array,nested}-in-map` conformance fixtures graduate from BF104 pins to real-engine HTML comparison on all seven template adapters, alongside the new `destructure-array-index-in-map` / `destructure-nested-object-in-map` fixtures. Still refused (BF104): bare value uses of an object-rest name, spreads onto components/providers, `.filter().map(destructure)` chains, and `__bf_`-prefixed binding names.

  Collateral hardening: `static-array-from-props(-with-component)`'s destructure no longer trips BF104, which exposed an orthogonal gap — a loop array bound to a computed function-scope const would silently render empty. Template adapters now raise a narrow BF101 for that shape instead.

- fa03384: Fix multi-component registry modules (Toast/Dialog/Tabs/DropdownMenu) 500ing on the Perl (mojo) adapter (#2132). A registry module exporting several components from one file compiles to one EP template per component, but the build manifest carried a single `markedTemplate` per entry, so `register_components_from_manifest` never registered the sub-components and every `render_child('toast_provider')` died with "No renderer registered".

  - **`@barefootjs/cli`**: for `templatesPerComponent` adapters, each manifest entry now carries a `components` map — one row per exported component with its own `markedTemplate` and `ssrDefaults`, keyed by the component name. The key comes from the compiler's new structural `componentName` stamp, not the template basename (a single-component file's template is named after the source file, e.g. `index.html.ep`). Additive: every runtime parses manifest entries key-by-key, so older runtimes ignore the new field.
  - **`@barefootjs/jsx`**: `FileOutput` gains an optional `componentName`, set on `markedTemplate` / `ssrDefaults` outputs so the build pipeline can pair them per component without basename guessing.
  - **`@barefootjs/perl`**: `register_components_from_manifest` registers one child renderer per `components` row under the snake_cased component name the compiled templates call (`toast_provider`, `toast_title`, …), seeding each child from its own per-component `ssrDefaults`. Per-component registrations win over the directory-name key — for `ui/toast/index` the key `toast` now resolves to Toast's own template instead of the module's first template (ToastProvider). Manifests from older builds (no `components` map) keep the directory-name behaviour.
  - **`@barefootjs/mojolicious`** (`BarefootJS::Backend::Mojo`): `render_named` now dies when `render_to_string` returns undef (missing template) instead of letting the calling template's `<%==` silently render the child subtree as an empty string, and the active `bf.instance` swap is `local`ized so it's restored when a nested render dies.

- cb93420: `.sort(byPrice)` / `.toSorted(byPrice)` now resolve a bare-identifier comparator one hop through same-file scope (module- or component-scope `const byPrice = (a, b) => …` or `function byPrice(a, b) {…}`) and feed the resolved arrow through the unchanged comparator catalogue, so a function reference compiles exactly like the inlined comparator on every adapter (#2090). Unresolvable references (imports, props, alias chains) and resolved-but-off-catalogue bodies keep BF021, with distinct messages naming the comparator.
- 5ba3ccc: A tagged-template classname callee (`className={cn\`base ${tone()}\`}`) now resolves the tag identifier one hop through same-file scope (reusing #2090's `findLocalConst`/`findLocalFunction`) and, when the resolved function structurally matches the "interleave tag" catalogue (`function cn(parts, ...args) { return parts.reduce((acc, p, i) => acc + p + (args[i] ?? ''), '') }`, `String(...)`-wrapped span accepted), desugars the whole tagged template to the equivalent untagged template literal before the rest of the compiler ever sees it (#2092). The rewritten node flows through the existing template-literal / dependency-analysis / client-JS-binding pipeline unchanged, so the reactive signal dependency inside the placeholder is now analysed and every adapter — not just Hono/CSR — renders and hydrates it, no adapter changes required. An unresolved tag (imported, computed, non-rest signature) or an off-catalogue resolved body is left untouched, preserving today's BF101 refusal (with the `/_ @client _/` workaround) byte-for-byte.
- fa393c0: Template-primitive registry V2: user-imported helpers via the lowering-plugin registry (#2069, catalog entry for #1187).

  - **`RelocateEnv.loweringMatchers`**: `isCallAcceptedByAdapter` (`packages/jsx/src/relocate.ts`) now consults a component's bound `LoweringPlugin` matchers (`prepareLoweringMatchers`, #2057) as a third acceptance path alongside `templatePrimitives` / `acceptsTemplateCall`. A bespoke user-imported helper (`const serialized = customSerialize(props.config)`) that was never — and can never be — added to any adapter's string-keyed `templatePrimitives` map now inlines into the generated client template instead of falling back to `(undefined)`, provided a `LoweringPlugin` recognises the call (import-aware via `prepare(metadata)`, same seam the built-in `queryHref` plugin uses). The shadow guard applies identically: a local binding that shadows the plugin's expected import name is not accepted.
  - **One-hop alias resolution (`RelocateEnv.aliasTargets`)**: `const fmt = customSerialize; fmt(x)` now resolves `fmt` to `customSerialize` for both the `templatePrimitives` key lookup and the matcher dispatch — exactly one hop (an alias-of-an-alias, or an alias to a still-component-scoped name, stays refused; there is no transitive chain resolution).
  - **Fixed a `_p._p` double-rewrite latent bug** in the props-object bare-lift path (`relocate.ts`'s `decideAction`) that the `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` conformance case pins against, for the case where an accepted call's object-literal argument mixes bare-props-object and per-key member access.
  - **Generic `helper-call` rendering**: all 7 template adapters (Go, Mojolicious, Xslate, ERB, Jinja, Rust/MiniJinja, Twig) render the neutral `LoweringNode` `helper-call` variant (previously unused) alongside the existing `guard-list` — a plugin's `helper` id maps to the adapter's own runtime-helper naming convention (Go `bf_<helper>`, Perl `bf-><helper>`, Kolon `$bf.<helper>`, everyone else `bf.<helper>`), mirroring exactly how the built-in `query` helper (`queryHref`) already renders. The framework renders the invocation; the plugin author is responsible for registering the backend function (e.g. into Go's `FuncMap`). Client-side, the call is left untouched — the browser executes the real imported function, same as `queryHref`.
  - Conformance: `USER_IMPORT_VIA_CONST` and `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` (`packages/adapter-tests/src/cases/template-primitives.ts`) now register a small test-only `customSerialize` `LoweringPlugin` around each compile (restored via `try`/`finally` so a failure can't leak the plugin into unrelated suites) and are unskipped on all 7 template adapters — Hono, whose broad `acceptsTemplateCall` already covered this shape, stays green with the same case setup.

  `TemplatePrimitiveRegistry` / `TemplateCallAcceptor` remain V1 (identifier-path, fixed at adapter-construction time) — see the updated doc comments on `packages/jsx/src/adapters/interface.ts` and the `spec/compiler.md` capability-flags section for the full V1/V2 split.

### Patch Changes

- 1beeaa2: `augmentInheritedPropAccesses` (the shared pass every template-stash adapter runs) now sees `props.X` reads carried by dynamic text children (`<p>{props.label}</p>`), conditional / if-statement conditions (`{props.show && …}`), loop array expressions (`(props.items ?? []).map(…)`), and child-component prop values (`<Child value={props.foo} />`). Previously these reads were invisible for an untyped `props` parameter, so the emitted SSR template referenced a variable the generated props type / manifest `ssrDefaults` never declared — a strict-mode 500 on the Perl-family adapters and a missing struct field on Go (#2126 follow-up). A read of the form `props.X ?? <literal>` now also pins the synthetic param to the literal's primitive type (previously the string default made Go's prop-derived signal seeding emit `Count: in.Initial` with mismatched types); other text reads keep the `string` default, condition / loop-array / component-prop reads land in the nillable bucket, and boolean-HTML-attr name inference does not apply to component props. A new cross-adapter conformance fixture (`untyped-props-reads`) renders the text / condition / loop carriers with no props on every adapter against the Hono reference; the component-prop carrier and type-pinning rules are pinned by unit tests.
- 6c13ce7: `@barefootjs/jsx` exports `ConformancePin` / `ConformancePins` types, and each adapter package now exports its conformance `expectedDiagnostics` pin set as a structured `conformancePins` module (with `issue:` URLs) consumed by its own conformance test. These structured pins also feed a repo-internal component × adapter compile-compatibility matrix (`ui/compat.lock.json`, regenerated with `bun run compat:lock` and drift-checked in CI) that is not part of the published CLI or any published package's runtime surface.
- 0636582: `bf build` now tree-shakes the client runtime bundle (`barefoot.js`) down to only the `@barefootjs/client*` exports a project's compiled client JS (components, `bundleEntries`, rebundled `externals` chunks) actually imports, plus a small always-kept public mount API (`render`, `hydrate`, `flushHydration`, `rehydrateAll`, `rehydrateScope`, `disposeScope`, `setupStreaming`, `createSearchParams`) for hand-written page scripts the compiler never sees. Previously `barefoot.js` was always a byte-for-byte copy of the entire prebuilt runtime regardless of what the project used — on the CSR benchmark app this shipped ~72KB raw / ~19.4KB gzip; the same app now ships ~24KB raw / ~8.8KB gzip.

  New config surface (`createConfig()` in `@barefootjs/client/build`, or any `barefoot.config.ts`):

  - `runtimeBundle?: 'treeshake' | 'full'` — defaults to `'treeshake'`. Set to `'full'` to restore the previous verbatim-copy behavior.
  - `runtimeKeep?: string[]` — extra runtime export names to force-keep, for names only ever referenced from hand-written page scripts beyond the always-kept set.

  Safety: if the collector sees an import shape it can't safely narrow (a namespace import, a default import, or a dynamic `import()` of the runtime — reachable only through `bundleEntries`/rebundled `externals`, since the compiler's own component codegen never emits these shapes), the build falls back to a full runtime copy for that build and logs why, rather than risk shipping a `barefoot.js` missing something that's actually used.

- a475666: Resolve declared types for required primitive destructured props. `{ value }: { value: number }` now carries its `number` type through the IR instead of degrading to `unknown`, so typed adapters (Go) emit a concrete field (`Value int`) rather than `interface{}` plus an unchecked scalar assertion (`in.Value.(int)`) that could panic on a non-int caller. Scope is deliberately narrow — only required primitive members resolve; optional members and arrays/objects stay `unknown` to preserve existing attribute-omission and interface{}-based lowering. Fixes #2150.
- 17f5a17: Fix a CSR template `ReferenceError` regression from the templatePrimitives V2 widening (#2069): a const whose initializer calls a method on a module-scope literal receiver (e.g. `(moduleArray).includes(prop)`) could pass the compiler's raw-form inline-safety check (an adapter with a broad `acceptsTemplateCall`, like Hono's SSR runtime, accepts any identifier-path callee) while the _actual_ CSR-substituted form — where the module-scope array has been literal-inlined (`['a','b'].includes(prop)`) — was correctly refused by the same check re-run downstream. The two verdicts disagreeing left the const's name absent from both the CSR substitution map and the unsafe-name set, so the compiler emitted the bare, module-scope-invisible identifier straight into the generated `hydrate()` template instead of degrading to the spec'd `undefined` fallback — throwing at template evaluation.

  `generateCsrTemplate` now folds the CSR-substitution layer's own null verdicts into its unsafe-name set, so a name refused there is always treated as unsafe at the CSR template layer, regardless of what the (looser, pre-substitution) classification concluded elsewhere.

- 5de765a: Performance: compiled `.map()` loops now hoist a shared static `<template>` per loop and clone it per item, instead of building and parsing an HTML string per row. Dynamic text/attribute slots are filled by each binding's existing eager first effect run (eliminating the previous double write of initial values), and the clone path no longer routes values through HTML escaping (`textContent`/`setAttribute` are used directly). Applies only to statically-provable single-root loop bodies — conditional, multi-root, spread-attr, component, and nested-loop bodies keep the previous per-row emission; SVG loop bodies get the same namespace wrap as before. SSR marked-template output and the hydration path are byte-identical to before.
- e76405d: Fix the Mojo scaffold's stock `/` route 500ing with `Global symbol "$initial" requires explicit package name` (#2126):

  - `Mojolicious::Plugin::BarefootJS` now resolves the build manifest lazily per render (cached on the file's mtime/size) instead of once at plugin-register time. The scaffold's dev script starts `bf build --watch` and morbo concurrently, so the app routinely boots before the first build writes `dist/templates/manifest.json` — previously that startup race disabled ssrDefaults stash seeding for the server's lifetime and every top-level render died under strict. Rebuilt manifests (`bf build --watch`, `bf add`) are now also picked up without a server restart.
  - `extractSsrDefaults` seeds every prop declared on a bare-props parameter's type (`function Foo(props: Props)`), not just the ones a signal/memo initializer references. Template-stash adapters flatten `props.X` to a bare scalar (`$X`), so a direct template read of an unseeded, unpassed prop was a strict-mode compile error rather than a soft `undef`.
  - The mojo scaffold's `/` route now passes `initial => 0` explicitly, keeping the starter page self-sufficient and doubling as the worked example of how props reach a component (they're stash values).
  - @barefootjs/shared@0.18.0

## 0.17.1

### Patch Changes

- 6b3bba3: Lower value-producing `.map(cb)` on the template-string adapters via the #2018 runtime evaluator (#2073). A `.map()` whose callback returns a value (the blog-showcase shape `` p.tags.map((t) => `#${t}`).join(' ') ``) previously refused with BF101 on Go / Mojo / Xslate; `map` now joins `CALLBACK_METHODS`, the projection body serializes per element through the new `map_eval` helpers (`bf->map_eval` / `$bf.map_eval` / `bf_map_eval` + `BarefootJS::Evaluator::map_json` / Go `MapEval`), one result per element with no flatten, composing through the existing `.join` lowering. The JSX-returning `.map` is an IRLoop upstream and unaffected; the fall-throughs (a bare `arr.map` reference or a function-reference callback) still refuse loudly.
- 882847c: SSR-compute memos derived from the `createSearchParams()` env signal (#2075), building on the #1922 per-request readers — including LIST-valued filter memos on Go. Env-signal handling is now open-closed: a new `ENV_SIGNAL_READERS` registry in `@barefootjs/jsx` (`envSignalReaderFor` / `envSignalLocalNames`) supplies the canonical reader name and method set, so a future env signal registers once instead of growing per-adapter branches. Mojo/Xslate seed derived memos in-template from the registry-resolved canonical reader (aliased getters canonicalise), with the seed-availability check allowing lowering-internal bindings (arrow/lambda params, Perl's `$_`, Kolon's `$bf`). Go lowers scalar derived memos (`get('k')` bare and `?? '<lit>'` defaulted) and list-filter memos (`props.items.filter(p => …tag()…)` → `bf.FilterEval` with the predicate's getter calls materialized into the env) in the generated constructor, typing filter memos `[]any`. The runtime evaluator gains its first `array-method` — `.includes` (array SameValueZero membership / string substring) — implemented isomorphically in Go and Perl and pinned by new golden vectors; `.every`/`.some` predicates using `.includes` now route through the evaluator on the Perl adapters too. The pre-existing template-position helpers (`bf_includes`, `$bf->includes`) now share the same SameValueZero equality — previously Go used `reflect.DeepEqual` (int/float64 never matched, `[NaN].includes(NaN)` was false) and Perl used stringy `eq` (`[2].includes("2")` was wrongly true) — so `.includes` returns the JS answer regardless of position.
  - @barefootjs/shared@0.17.1

## 0.17.0

### Minor Changes

- 63afac4: Normalize value-producing block-bodied callbacks into a single expression (#2040, carved from #2018 stage 5). A higher-order callback (`.sort` / `.reduce` / `.find` / `.some` / `.every` / `.flatMap` …) written with a `{ … }` block body now folds to an expression when its body is purely-functionally expressible, instead of being refused with "only single-`return` block-body functions are supported":

  - **let-inline** — pure `const` bindings inline into the expression that uses them.
  - **early-return / value `if`** — `if (c) return A; return B` (and `if/else`, `else if` chains) become a ternary in value position.

  The folded expression flows through the existing `ParsedExpr` surface (the #2018 callback evaluator / template-native lowering), so no new IR statement shapes are carried.

  Genuinely **imperative** block bodies — raw `for` / `while` loops, `break`, local re-assignment / mutable state, side-effecting or I/O calls — have no value-position lowering and stay `unsupported`, surfacing the adapter's BF101 with an actionable message (rewrite an accumulation loop as `.reduce(...)`, or move the body to a `/* @client */` value that runs natively on the client).

  New public helper `foldBlockToExpr(ParsedStatement[])` performs the normalization; `convertNode`'s arrow path uses it. The single-`return` fast path is unchanged, so existing output is byte-identical.

- 96696bd: Normalize block-bodied `.filter()` predicates to a single boolean expression at IR-build time (#2040), retiring the per-adapter block-condition renderers.

  A `filter(t => { … })` predicate is now folded with `foldBlockToExpr` (let-inline + early-return/`if` → ternary) and the boolean-context ternary is rewritten to `&&`/`||` via the new `predicateTernaryToLogical`, so it flows through the same expression-predicate path as `filter(t => !t.done)`. The IR's `filterPredicate.blockBody` field is removed — adapters only ever see `filterPredicate.predicate`.

  `foldBlockToExpr` gains an optional `pureCallNames` oracle: an idempotent reactive getter read (`const f = filter()`) counts as pure, so a signal read on several branches still folds (the canonical TodoApp `active`/`completed`/`all` filter). `jsx-to-ir` supplies the analyzer's signal/memo names.

  The Go / Mojolicious / Xslate adapters drop their now-dead `renderBlockBodyCondition` / `collectReturnPaths` / `buildSinglePathCondition` / `buildOrCondition` / `renderConditionsAnd` helpers; the shared expression-predicate renderer subsumes them. Render parity is unchanged (adapter conformance — Go + Perl — green; the boolean condition is truth-table-equivalent to the old OR-of-ANDs). Genuinely imperative filter blocks (loops, `break`, mutation) now refuse with BF021/BF101 instead of falling through.

- 25a9c0f: Introduce a backend-neutral call-lowering plugin registry (#2057, part 2).

  The compiler core no longer hardcodes how a pure builder call like `queryHref(base, { … })` is recognized and lowered. A lowering plugin _matches_ a call to a backend-neutral `LoweringNode`; each adapter _renders_ that node in its own template syntax (`bf_query` / `bf->query` / `$bf.query`). This is a two-layer split — recognition is adapter-agnostic, rendering is plugin-agnostic — so SSR/CSR parity is enforced once, not per plugin.

  New `@barefootjs/jsx` exports: `registerLoweringPlugin`, `prepareLoweringMatchers`, `matchLoweringCall`, `getLoweringPlugins`, and the `LoweringPlugin` / `LoweringNode` / `LoweringMatcher` types. `queryHref` is still registered by core for now; a later change relocates that registration to the router layer so core carries no runtime-API names.

  Output is byte-identical: the Go / Mojolicious / Xslate adapters now obtain their query lowering through the registry instead of a hardcoded `queryHref` recognizer, producing the same templates as before.

- ce5d511: Lower the guard-and-return-const block memo (#1897 / #1945) through the folded expression instead of a bespoke statement walk (#2040, PR-B of the memo follow-up stack).

  The analyzer now folds a complete, value-producing block-bodied memo into a single `MemoInfo.parsed` expression (`foldBlockToExpr`), runs after all signals/memos are collected so idempotent reactive getter reads (`const k = getter()`) count as pure and a guard read across several branches still folds. An incomplete or unfoldable block leaves `parsed` undefined and consumers keep their `parsedBlock` fallback.

  The Go adapter's `resolveBlockBodyMemoModuleConst` is rewritten to read the folded `MemoInfo.parsed` conditional (`!getter() ? MODULE_CONST : <derived>`) rather than walking `var-decl`/`if`/`return` statements with a local-var→signal map — the per-idiom statement matcher is gone, the recognition rides the general fold. The guard-falsy-init → module-const baking is unchanged.

  Render parity verified: Go + Perl adapter conformance green; Go/Mojo/Xslate adapter unit suites green; the jsx suite carries only the pre-existing checker-alias failures.

- c8c7d50: Recognize the `searchParams` env signal structurally via `createSearchParams()` (#2057, part 1).

  The request-scoped query env signal is now a `createSignal`-shaped factory the compiler recognizes by structure, removing the `searchParams` name allow-list from the compiler core:

  ```tsx
  // before
  import { searchParams } from "@barefootjs/client";
  searchParams().get("sort");

  // after
  import { createSearchParams } from "@barefootjs/client";
  const [searchParams, setSearchParams] = createSearchParams();
  searchParams().get("sort"); // reactive read
  setSearchParams({ sort: "price" }); // single imperative navigation path
  ```

  Because `searchParams` is now a real signal getter, it lands in the fold purity oracle and reactive-getter set structurally — the clean fix for the fold-oracle special-casing (superseding the reverted #2055) with no name allow-list.

  - `@barefootjs/client`: **breaking** — the bare `searchParams` export is replaced by `createSearchParams()`, which returns a `[getter, setter]` tuple. The getter is the request-scoped query reader (unchanged SSR + client resolution); `setSearchParams(next)` is the single imperative navigation path (soft same-route nav via the router seam, hard-nav fallback otherwise), replacing the confusing mutable-`URLSearchParams` write path. `SearchParamsInit` accepts a query string, `URLSearchParams`, or a record.
  - `@barefootjs/jsx`: `createSearchParams` is a recognized signal primitive tagged with an `envReader` key on `SignalInfo`; `CLIENT_EXPORTS` swaps `searchParams` for `createSearchParams`; env-signal recognition flows from IR structure, not import names. Codegen keeps env signals out of normal value/field emission while leaving them in the reactivity graph.
  - `@barefootjs/shared`: new `BF_SEAM_NAV_SEARCH` seam for imperative query navigation.
  - Adapters (`go-template`, `hono`, `mojolicious`, `xslate`): env-signal reader lowering keys off signal structure instead of the import name; the per-request reader binding (`bf.SearchParams` / `$searchParams`) is unchanged.

  Migration: replace `import { searchParams } from '@barefootjs/client'` + `searchParams()` with `import { createSearchParams } from '@barefootjs/client'` + `const [searchParams] = createSearchParams()`, and use `setSearchParams(...)` for imperative query navigation.

### Patch Changes

- f4e715b: Carry a module-scope constant's parsed value on the IR (`ConstantInfo.parsed`,
  Roadmap A-2). The analyzer structures each module const's value once — parsed
  from the parenthesised form so a bare object literal resolves to an
  `object-literal` rather than being read as a block. The Go adapter's
  static-record index lookup (`resolveStaticRecordLiteralIndex`, e.g. an icon
  registry's `strokePaths['chevron-down']`) now reads the carried `object-literal`
  structure for the common string/number value case instead of re-parsing the
  const's value string, keeping `ts.createSourceFile` only as the fallback for
  records the parser doesn't structure (spread / computed-key / template-key).
  Byte-identical — verified by the Go adapter unit + conformance suites.
- 38bdc63: Add `serializeParsedExpr` and `freeVarsInBody` — the compiler-side seam for the
  runtime callback-body evaluator (#2018). `serializeParsedExpr` lowers a pure
  higher-order callback body (`ParsedExpr`) to the minimal JSON the Go/Perl
  evaluators consume, emitting only the evaluator-read fields per kind and
  returning `null` for any shape outside the evaluator's pure-expression surface
  (folded `higher-order`/`array-method`, `arrow-fn`, unsupported nodes, or an
  operator the evaluator doesn't implement) — the compile-time purity gate.
  `freeVarsInBody` reports the captured free variables a body references (for the
  evaluator's `base_env`). Additive and not yet wired into any adapter, so output
  is unchanged; these are consumed in the follow-on phases that route sort /
  reduce / filter / map callbacks through the evaluator.
- e0a8ec6: Collapse the two expression models into a single generic `ParsedExpr` (#2018 P5).

  The compiler carried two parallel expression trees — the folded `ParsedExpr`
  (which pre-extracted higher-order callbacks into specialized `higher-order` /
  structured `array-method` kinds at parse time) and the generic `ParsedExpr2`
  (call + member + multi-param arrow + regex, no folding). Now that the runtime
  evaluator drives every higher-order callback body on both SSR backends (Go
  `eval.go`, Perl `Evaluator.pm`), the folding workaround is retired and the two
  models are unified on the single generic `ParsedExpr`.

  - Higher-order callbacks (`.filter`/`.find`/`.findIndex`/`.findLast`/
    `.findLastIndex`/`.every`/`.some`/`.sort`/`.toSorted`/`.reduce`/`.reduceRight`/
    `.flatMap`) now parse to a generic `call` whose argument is a generic `arrow`;
    the adapter serializes the arrow body to the runtime evaluator (eval-first)
    and recovers a structured comparator (`sortComparatorFromArrow`) only for the
    `localeCompare` sort fallback the evaluator can't model.
  - Deleted the folded kinds (`higher-order`, `arrow-fn`, the structured sort /
    reduce / flatMap `array-method` variants), their `extract*FromTS` extractors,
    the `ParsedExpr2` tree, and the `parseExpression2` / bridge functions. The Go
    constructor lowering now reads the single generic `parsed` tree.

  Behavior-neutral: emitted SSR template text changes (`bf_sort …` →
  `bf_sort_eval … "<json>"`), but rendered HTML is identical across Go, Mojo, and
  Xslate (CSR conformance, real Go/Perl render parity, and `eval-vectors`
  Go==Perl==JS gate it).

- 1c364fb: Fix inline object-literal attribute / prop / provider values being parsed as
  `unsupported` when they should be `object-literal`. `attachParsedExpressions`
  parsed a bare `{ … }` value directly, but an unparenthesized object literal is a
  block statement, so `opts={{ align: 'start' }}` / `style={{ … }}` landed as
  `unsupported`. After the adapters switched to reading the IR-carried tree
  (#2018), the Mojolicious / Xslate inline-object lowerings then refused these
  with BF101 (regressing the carousel SSR conformance). Parenthesize a
  `{`-leading value before parsing so it becomes the `object-literal` the
  adapters' `objectLiteralExprToPerlHashref` / `objectLiteralToGoMap` lowerings
  expect; every other expression is unaffected (redundant parens are stripped on
  parse). Restores byte-identical carousel render across Go / Mojo / Xslate.
- c5c3eb0: `freeVarsInBody` no longer captures builtin call callees (`Math.<fn>`,
  `String` / `Number` / `Boolean`) as free variables. The evaluator resolves
  those syntactically, so emitting them into a callback's `base_env` produced an
  undefined template reference (`$Math` / `.Math`) for any comparator / reducer /
  predicate body that called a builtin — e.g. `(a, b) => Math.abs(a) - Math.abs(b)`
  (Copilot review #2031). The arguments of such a call are still real references
  and remain captured. Latent until now because no shipped fixture used a builtin
  inside a serialized callback body; the fix covers both the Go and Perl
  evaluator-emit paths.
- 1d5da4d: Go constructor lowering now reads `ConstantInfo.parsed2` / `ParsedExpr2` instead of re-parsing const values with `ts.createSourceFile`. The four `parseLiteralExpression` call sites in `ctor-lowering.ts` (and the derived-const caller in `go-template-adapter.ts`) are removed; `lowerCtorExpr` / `lowerCtorCond` / `lowerCtorStringArray` take the IR-carried `ParsedExpr2` tree, and a new `tsNodeToParsedExpr2` bridge converts the return-object initializers in `memo-value.ts`. Go-only (mojo/xslate untouched); output is byte-identical (786/556 conformance + Go suites).
- 7a2a061: Inline component-scope arrow helpers structurally, removing the Go helper-inliner's `ts.createSourceFile` re-parses (#2006).

  The Go adapter's `inlineLocalHelperCall` no longer parses the call expression or the helper arrow body with `parseLiteralExpression`. It substitutes the call args (carried as the call's `ParsedExpr` `preParsed` tree) into the helper body recovered structurally from `ConstantInfo.parsed2`, then lowers the substituted tree directly — so a compound arg (`props.a ?? props.b`) keeps its precedence by structure instead of the former text-splice parenthesisation. A new `parsedExpr2ToParsedExpr` bridge (the reverse of the `ParsedExpr2` ctor tree) is added to `@barefootjs/jsx` for this.

  Output is byte-identical across the affected fixtures (`sortClass` / `tagClass` inliner). The block-bodied `URLSearchParams` URL-builder helpers (`hrefFor` / `sortHref` / `tagHref`) keep their text path — `ParsedExpr2` can't model a statement block, so there's no structured body tree to substitute in.

- 1e6635a: Carry the parsed expression tree for intrinsic-element attribute expressions in the IR (continuing the "IR carries semantics, adapters emit from it" direction). Output byte-identical; the only public-API change is additive.

  - `@barefootjs/jsx`: `ExpressionAttr` gains an optional `parsed` (`parseExpression(expr.trim())`), attached by the `jsxToIR` walk for each element attribute. Optional/best-effort like `IRExpression.parsed`.
  - `@barefootjs/go-template`: the element attribute emitter reuses `value.parsed` for its condition/classification/value lowerings (`convertConditionToGo`, the conditional/template-literal classification parse, and `convertExpressionToGo`), instead of re-parsing the same attribute string up to several times per attribute.

- a231927: Carry the parsed condition tree in the IR (continuing the "IR carries semantics, adapters emit from it" direction). Output byte-identical; the only public-API change is additive.

  - `@barefootjs/jsx`: `IRConditional` and `IRIfStatement` gain an optional `parsedCondition` (`parseExpression(condition.trim())`), attached by the `jsxToIR` walk. Optional/best-effort like `IRExpression.parsed`.
  - `@barefootjs/go-template`: `convertConditionToGo` takes an optional pre-parsed tree; `renderConditional` and `renderIfStatement` (incl. else-if chains) pass `parsedCondition`, so a rendered condition reuses the IR's parse instead of calling `parseExpression` again.

- 22e0101: Carry the parsed expression tree in the IR for text-interpolation nodes, so SSR adapters emit from it instead of each re-parsing the string at emit time (and a multi-adapter build parses it once, not per adapter). Output byte-identical; the only public-API change is additive (`IRExpression` gains an optional `parsed` field).

  - `@barefootjs/jsx`: `jsxToIR` now walks the produced tree and attaches `IRExpression.parsed` (`parseExpression(expr.trim())`) to every text-interpolation node. Best-effort — a node left without `parsed` (or an empty expr) just falls back to adapter-side parsing, so it is never a behavioural change.
  - `@barefootjs/go-template`: `convertExpressionToGo` takes an optional pre-parsed tree and `renderExpression` passes `expr.parsed`, so a rendered interpolation reuses the IR's parse instead of calling `parseExpression` again. The string-based early returns (null/undefined, static record index, inlined consts, helper/url lowering) are unchanged and still run first.

- 290b904: Carry parsed memo structure in the IR so adapters emit from it instead of re-parsing. Output byte-identical (adapter unit + conformance suites); no behavioural change. The only public-API change is additive and non-breaking: `MemoInfo` is now exported and gains an optional `parsed` field.

  - `@barefootjs/jsx`: the analyzer now attaches `MemoInfo.parsed` — a structured `ParsedExpr` of the memo arrow's body (expression-bodied arrows only) — so adapters can shape-match a memo on the tree instead of re-parsing `computation`. `MemoInfo` is now exported.
  - `@barefootjs/go-template`: replace the nine `computation.match(/…/)` regex shape-matches in `computeMemoInitialValueOrNull` with structural matching over `MemoInfo.parsed` (`getter() === 'lit'`, `props.X ?? false`, `cond() ? A : B`, `<ref> * N`, bare `getter()` / `props.X` / `var`). Block-bodied / unparsable memos fall back to the existing comparison-ternary / block-body / object-memo handling.

- 28db2cb: Carry a block-bodied memo's statements on the IR (`MemoInfo.parsedBlock`) so the
  Go adapter can pattern-match block shapes without re-parsing `computation` with
  `ts.createSourceFile`. The analyzer attaches them via a new
  `parseBlockBodyTolerant` (best-effort: a statement the parser can't represent —
  e.g. a trailing `return /* @client */ …` — is omitted rather than failing the
  whole block, matching the adapter's former tolerant walk). The Go
  `resolveBlockBodyMemoModuleConst` (the `const k = getter(); if (!k) return CONST`
  guard memo, #1897) now reads `parsedBlock`. Additive and optional — other
  adapters ignore the field, and `parseBlockBody` (strict) is unchanged.
  Byte-identical, verified by go unit (556) + conformance (786). Removes the
  `memo-value.ts` `ts.createSourceFile`.
- 9815330: Infer `createMemo` field types via the type checker (#1968).

  When the syntactic `inferTypeFromValue` heuristic can't resolve a memo's type (`object`/`unknown` — e.g. a local-function call like `generateCalendarDays()` or a ternary of typed arrays) and a type checker is available, the analyzer now asks it for the memo body's return type and converts it to `TypeInfo`. Adapters then generate precise types (`[][]CalendarDay`, `[]string`, `bool`, `string`) instead of `map[string]interface{}` / `bool` placeholders, so a typed backend (e.g. Go) can populate the SSR data. Only imprecise syntactic results are upgraded; already-precise types are untouched.

- aefe7a0: Make `memo/memo-type.ts` parse-free by classifying memo bodies from the IR
  instead of re-parsing `computation` with `ts.createSourceFile`:

  - `MemoInfo.bodyIsTemplateLiteral` — the analyzer sets this from the real arrow
    AST node; `inferMemoType` reads it instead of the removed `isTemplateLiteralMemo`
    helper. A no-substitution `` `plain` `` template folds to a plain string
    `ParsedExpr` literal, so a dedicated boolean (not a `parsed.kind` check)
    preserves the backtick distinction.
  - `isStringTernaryMemo` now reads the analyzer-carried `MemoInfo.parsed`
    conditional tree (the `moduleStringConsts` membership check stays a plain Set
    lookup in the adapter). A block-bodied memo has no `parsed`, so it returns
    false — matching the former predicate, which never descended a block.

  Byte-identical (the analyzer logic mirrors the former adapter predicates over
  the same source); verified by go unit (556) + conformance (786). Drops the
  adapter's package-wide `ts.createSourceFile` count from 8 to 6 and advances the
  constitution's "no expression parsing in adapters" rule by moving the
  classification to Phase 1.

- 8b19546: Read carried `ParsedExpr` trees in two more Go-adapter lowerings instead of
  re-parsing source strings with `ts.createSourceFile` (Roadmap A terminal
  sweep). Object-literal child-prop maps — an inline object passed to a child's
  optional object prop (`<Carousel opts={{ align: 'start' }}>` →
  `map[string]interface{}`) — now lower from the `ExpressionAttr.parsed`
  `object-literal` tree via `objectLiteralToGoMap`. Scalar-literal loop typing —
  `[1,2,3,4,5].map(...)` style loops whose `BfLoopItem` field types as
  `interface{}` — now read a new `IRLoop.arrayParsed` (attached in `jsx-to-ir.ts`
  as the parse of the same `array` string the adapter consumes, threaded through
  `NestedComponentInfo.loopArrayParsed`) instead of re-parsing the loop's array
  string in `scalarLiteralLoopGoType`. Both reproduce the previous output
  byte-for-byte (string via `JSON.stringify`, numbers via the carried `raw`
  token, unary-minus numbers preserved) and fall back / defer identically when
  the tree is absent or unsupported — verified by the adapter conformance and Go
  adapter suites (786 / 556).
- 07649cb: Lower the object-returning `searchParams()` memo from the analyzer-carried `parsedBlock` instead of re-parsing `computation` with `ts.createSourceFile` (terminal sweep, #2006).

  - `@barefootjs/jsx` — add `parsedExprToParsedExpr2`, a pure structural `ParsedExpr` → `ParsedExpr2` converter for the object-memo value surface; the block-body tolerant parser (`parseStatement`) now also carries `object-literal` var-decl inits and returns (an object-literal return is parenthesised to force expression context), completing the Roadmap A-1 deferral.
  - `@barefootjs/go-template` — `computeObjectMemoInitialValue` walks `MemoInfo.parsedBlock` / `parsedBlockComplete` and lowers each return-object property via `parsedExprToParsedExpr2` + `lowerCtorExpr`, dropping the adapter's last `parseLiteralExpression` (`ts.createSourceFile`) call.

  Byte-identical Go output (786 adapter-conformance / 553+3-skip go-template tests stay green); no public-API or behavioural change.

- fd4655c: Add an `object-literal` kind to `ParsedExpr` (Roadmap A-1). The expression
  parser now structures plain object literals (`{ a: 1, b: x }` / shorthand
  `{ a }`) into `{ kind: 'object-literal', properties, raw }` instead of falling
  through to `unsupported`; spread, computed-key, method, and getter/setter
  literals still fall through unchanged. A matching `objectLiteral` method was
  added to the shared `ParsedExprEmitter` dispatcher, so every adapter
  (`go-template`, `mojolicious`, `xslate`) handles the new kind explicitly — the
  same drift defence used for `array-literal` / `array-method`.

  This is the foundational, byte-identical step that unblocks carrying signal
  and local-`const` object/array values structurally on the IR (so the Go
  adapter can drop its remaining `ts.createSourceFile` / value-regex lowering).
  Adapters currently emit the new kind exactly as they emitted an object literal
  before — through their `unsupported` path — and the IR-carry gates still treat
  it like `unsupported`, so no emitted output changes.

- ab6b65f: Add `parseExpression2` / `ParsedExpr2` — a focused, self-contained expression tree for the Go adapter's constructor-context lowering (terminal sweep, #2006). It adds the two shapes the Go ctor/helper/spread lowerers need that `ParsedExpr` cannot model — multi-parameter arrow functions and a regex literal — without touching the shared `ParsedExpr` / `ParsedExprEmitter`, so the other adapters (mojolicious, xslate) are not forced to handle new kinds before their own refactor. Method calls are modelled uniformly as `call` + `member`. Additive and unused for now (no consumer), so output is unchanged; it's the structured replacement that will let the Go adapter drop its last `ts.createSourceFile` (`parseLiteralExpression`).
- 59b4efc: `queryHref` SSR parity for the Mojolicious and Xslate adapters (#2042).

  `queryHref(base, { … })` now lowers to a `query` runtime helper on the Perl adapters, matching the go-template `bf_query` lowering shipped in #2044:

  - **Mojolicious** lowers it to `bf->query(base, …)`, **Xslate** to `$bf.query(base, …)`. Each object property becomes a `(guard, key, value)` triple; the helper includes a pair iff its guard is truthy AND its value is a non-empty string — so a plain `key: v` passes guard `1`, and a conditional `key: cond ? v : undefined` passes the lowered condition (mirroring the client's `if (value)`).
  - A new `query` helper in the shared Perl runtime (`BarefootJS.pm`) builds the URL with `URLSearchParams.set` overwrite semantics and `application/x-www-form-urlencoded` encoding (space → `+`, UTF-8 byte-wise), so the rendered query string equals the browser / Hono render byte-for-byte.
  - `@barefootjs/jsx` gains a backend-neutral `matchQueryHrefCall` / `queryHrefArgs` helper shared by the SSR adapters' lowering.

  Recognition handles aliased imports and both the `@barefootjs/client` and `@barefootjs/client/runtime` entry points. A non-literal params object falls back to the generic lowering.

- e9ed338: Add `queryHref` — a pure, functional URL-query builder (#2042).

  `queryHref(base, { … })` is the build counterpart to `searchParams()` (the reactive reader): instead of imperatively mutating a `URLSearchParams`, pass a params object of **string** values. Each entry is included iff its value is a non-empty string (so a conditional include folds into the value as `cond ? value : undefined`); values are encoded with `URLSearchParams`. It runs natively on the client and is a pure function (no reactivity). (Number/boolean values are intentionally not accepted — JS truthiness omits `0`/`false`, which the SSR string guard can't model without per-value type info; stringify at the call site.)

  The go-template adapter lowers a `queryHref(base, { … })` call to `bf_query` directly — because the call and its object literal are already structured IR, there is no block-body recognizer and no emit-time re-parse. This is the functional alternative to the imperative `URLSearchParams` builder idiom: write the query inline (`href={queryHref(base, { … })}`) rather than a multi-statement helper.

  Notes / scope:

  - go-template SSR lowering only in this cut; Mojolicious / Xslate parity (their query helpers) is a follow-up. They keep the generic lowering until then.
  - Helper wrappers whose params-object references the helper's params aren't inlined yet (a pre-existing inliner limitation, since object literals lower opaquely from source) — the direct call is the supported idiom.

- d330fe1: Lower `queryHref` through a default-applied built-in `LoweringPlugin` instead of a per-adapter recognition branch (#2057). Its runtime stays in `@barefootjs/client`; the compiler registers `queryHrefPlugin` by default, so each adapter (go-template / mojolicious / xslate) recognises `queryHref(base, { … })` through the same registry matcher loop as any userland plugin and renders it to its query helper (`bf_query` / `bf->query` / `$bf.query`). Adapters no longer carry a queryHref-specific branch. Output is unchanged — `queryHref` still lowers identically.
- 5b3b134: Retire the imperative `URLSearchParams` href-builder recognizer (#2042).

  With `queryHref` shipped on every SSR adapter and the last usage migrated, the ad-hoc recognizer for the `(…) => { const u = new URLSearchParams(); … }` idiom is removed:

  - `@barefootjs/jsx`: deleted `url-builder-shape.ts` (`recognizeUrlBuilder`), the `ConstantInfo.urlBuilder` field, and the `UrlBuilderInfo` / `UrlBuilderSet` types (compiler-internal surface added in #2039).
  - `@barefootjs/go-template`: removed `lowerUrlBuilderHelperCall` and the builder emitter; `expr/url-builder.ts` now only lowers the structured `queryHref(base, { … })` call to `bf_query`.

  No user-facing behavior change: components use `queryHref` (lowered structurally, no recognizer / re-parse). The trailing-slash `String.replace(/\/+$/, '')` → `strings.TrimRight` ctor lowering is independent and unchanged.

- 758f4db: Lower the searchParams-derived object memo (#2015) through the general fold instead of a bespoke statement walk (#2040, PR-C of the memo follow-up stack).

  `computeObjectMemoInitialValue` previously walked `parsedBlock` for `const sp = searchParams()` bindings + a terminal `return { … }`. It now folds the block with `foldBlockToExpr`, adding `searchParams` to the purity oracle (an idempotent request-query read, safe to inline at each `sp.get('k')` site), and lowers the resulting object-literal. `sp` is inlined to `searchParams()`, so `lowerCtorExpr` now recognises a `searchParams().get('k')` receiver in addition to the `const sp` env form. `foldBlockToExpr` is exported from `@barefootjs/jsx`.

  This drops the statement-shape matching (var-decl scan + last-return check) for the object memo, and as a side benefit lowers an object memo that calls `searchParams().get('k')` directly without a `const` binding. A block that doesn't fold to an object literal returns null → the same nil fallback as before. Render parity verified by the Go adapter conformance + unit suites.

- 837ae95: Carry a signal's parsed initial value on the IR (`SignalInfo.parsed`, Roadmap
  A-3) and lower literal signal inits from it. The analyzer structures each
  signal's `initialValue` once (best-effort, from the same type-stripped string
  the adapter consumes). A new `ParsedExpr.literal.raw` field carries the numeric
  literal's `ts.NumericLiteral.text` (TS's normalised token) so a structured
  lowering matches the existing `ts.createSourceFile` path byte-for-byte instead
  of the lossy `parseFloat` value. The Go adapter's scalar-array signal bake
  (`convertInitialValue` → `jsLiteralToGo`) now reads the carried tree via a new
  `parsedLiteralToGo` helper, which reproduces the scalar / scalar-array shapes
  exactly and defers (returns null) everything else — object/struct-array baking,
  empty arrays, `as const` — to the unchanged `ts.createSourceFile` fallback. So
  only the reproduced shapes skip the re-parse; behaviour is byte-identical,
  verified by the Go adapter unit + conformance suites.
- 5d89c86: Carry a `SpreadAttr.parsed` tree on the IR so the Go adapter's conditional inline-object spread codegen lowers from the parsed tree instead of re-parsing the spread source with `ts.createSourceFile` (`parseLiteralExpression`). Additive and best-effort (mirrors `ExpressionAttr.parsed`); the generated Go is byte-identical (786/556 conformance + go-template tests unchanged).
- d779e7b: Lower a spread bag's signal object-literal initial value (`{...attrs()}` where
  `attrs` is `createSignal({ ... })`) from the carried IR tree instead of
  re-parsing with `ts.createSourceFile`. The analyzer now parenthesises a signal's
  `initialValue` before parsing (`(${initialValue})`), so a bare object-literal
  init resolves to an `object-literal` `ParsedExpr` rather than being read as a
  block — `parseExpression` unwraps the parens, so array / scalar / prop-ref inits
  (the existing consumers) are unchanged. The Go spread codegen reads
  `signal.parsed` via a new `parsedObjectLiteralToGoMap`; a non-object / spread /
  computed init leaves `parsed` absent or non-object, returning null exactly as
  the former string parser did. Byte-identical — verified by go unit (556),
  conformance (786), and jsx unit (2216). Drops the adapter's package-wide
  `ts.createSourceFile` count by one.

  Also adds an optional `ObjectLiteralProperty.keyKind` (`identifier` / `string` /
  `numeric`) to the shared `ParsedExpr` so the spread lowering can keep rejecting
  numeric object keys (`{ 1: 'a' }`) exactly as the former parser did — `key`
  normalises numeric and string keys to the same text. Additive and optional;
  other consumers ignore it.

- 3938a6f: Carry the regex-`replace` shape as pure IR, retiring an emit-time `ts.createSourceFile` / `parseLiteralExpression` re-parse in the go-template adapter (#2039).

  - The regex form of `String.replace` is now carried structurally (an `array-method` `replace` whose first arg is a `regex` node) rather than collapsing to `unsupported`, so the derived-memo constructor lowering recovers the `/\/+$/` trailing-slash strip → `strings.TrimRight` off the IR, with no `ts.createSourceFile` on the `bf build` hot path. Template use of a regex `.replace` stays refused with the same deferred-form diagnostic via `isSupported`.

  No change to rendered HTML across the go-template, Mojolicious, and Xslate SSR adapters.

- Updated dependencies [c8c7d50]
  - @barefootjs/shared@0.17.0

## 0.16.0

### Minor Changes

- c921865: Add agent-oriented gates and a machine-readable contract to `bf debug profile` (#1841).

  A dynamic run (`--scenario`) now carries an agent contract in its JSON: a normalized top-level `status` (`ok`/`warning`/`error`), a flattened `findings` array (each with `severity`, an explicit `actionable` flag, and ready-to-run `nextCommands` like `bf debug trace <comp> <signal> --json`), a `coverage.ratio`, and — when handlers were under-exercised — `guidance` pointing at a story/scenario file. The structured per-analysis tables are unchanged; this is an additive agent view alongside them.

  New opt-in CI gates make the command fail with intent: `--fail-on unresolved|hot|coverage` (with `--scenario`) and `--fail-on regression` (with `--diff`), plus the numeric thresholds `--min-coverage`, `--max-runs-per-turn`, and `--max-unresolved`. A tripped gate exits non-zero, escalates `status` to `error`, and emits a `gates` block (`{passed, failed, checks}`). By default no gate is active, so an ungated run is unchanged.

### Patch Changes

- @barefootjs/shared@0.16.0

## 0.15.2

### Patch Changes

- @barefootjs/shared@0.15.2

## 0.15.1

### Patch Changes

- @barefootjs/shared@0.15.1

## 0.15.0

### Minor Changes

- 2339a2f: `<Async>` and `<Region>` are now **import-scoped, import-required** built-ins instead of bare capitalized tag-name matches (#1915, follow-up to #1914).

  The compiler recognises them only when their local binding is imported from `@barefootjs/client` (keyed off `ir.metadata.imports`), so a user's own `<Async>` / `<Region>` component — imported from elsewhere or declared locally — no longer collides with the built-in, and an aliased `import { Async as Boundary }` maps `<Boundary>` through. Real, type-checked `Async` / `Region` stubs now ship from `@barefootjs/client` (they throw if ever executed, since the compiler compiles the tags away), giving authors prop-checking and completion — the model `Portal` already follows, and how Solid imports `<Show>` / `<Suspense>` from `solid-js`. The import is elided on emit (both `templateImports` and the client-JS DOM imports) so it never survives as a phantom runtime import.

  A bare `<Async>` / `<Region>` used without the import and with no other in-scope binding now raises `BF054`. This replaces the per-file `declare function Async(...)` workaround and the `@barefootjs/hono` JSX runtime's `export declare function Async` (removed).

  **Migration:** add `import { Async, Region } from '@barefootjs/client'` to files that use these tags.

- 166177d: Composed `site/ui` demo-corpus parity for the perl adapters (#1897):

  - **Xslate now renders the ENTIRE shared conformance corpus to Hono parity** (`skipJsx` is empty). `tabs` / `accordion` / `pagination` came off via: ARIA `aria-selected`/`aria-expanded` and boolean-TYPED prop routing through `bool_str`, compile-time resolution of module object-literal const property access (`variantClasses.ghost`), composed template-literal module consts, `attr={cond ? v : undefined}` attribute omission, and literal-const inlining (`totalPages`).
  - **Mojolicious closes the strict-vars seeding gap**: child renders now seed declared props (JSX default or `undef`), inherited `props.<x>` accesses (via the shared augmentation pass), signal initials, and memo `ssrDefaults` under the caller's props — `tabs` / `tooltip` / `pagination` render to parity and `skipJsx` is empty. The remaining composed fixtures stay pinned on the context-provider object-literal lowering (BF101), the tracked #1897 feature.
  - `@barefootjs/jsx` exports the shared static-const machinery all three SSR adapters now use: `collectModuleStringConsts` (fixed-point, incl. composed template-literal consts and `[...].join(sep)`) and `lookupStaticRecordLiteral` (module object-literal property/index lookup). The Go adapter delegates to it (no behavior change).

- 8d2cbe8: `searchParams()` (router v0.5) now renders at SSR on the Mojolicious and Xslate template adapters, so the cross-adapter `search-params` conformance fixture (`{searchParams().get('sort') ?? 'none'}`) runs on Perl too instead of being skipped (#1922, follow-up to the Go support).

  - **Lowering** (`@barefootjs/jsx` shared helpers `importsSearchParams` / `matchSearchParamsMethodCall`, consumed by both Perl adapters): `searchParams().get(k)` is recognised as an env-signal method call and lowered to a real method call on the per-request reader — `$searchParams->get('sort')` (Mojo) / `$searchParams.get('sort')` (Xslate) — instead of the broken generic deref (`$searchParams->{get}` / `$searchParams.get`, which dropped the call + argument). Scoped to components that import `searchParams` from `@barefootjs/client`.
  - **Runtime** (`@barefootjs/perl`): new `BarefootJS::SearchParams` — a core-Perl, framework-agnostic reader. `new($query)` parses an `application/x-www-form-urlencoded` query (leading `?`, `+`/`%XX` decoding tolerated); `get($key)` returns the first value, or `undef` when absent. Because the adapters lower `??` to Perl's defined-or `//` (which coalesces only `undef`), this matches JS `??` exactly — an absent key falls back to the author's default while a present-but-empty value (`?sort=`) keeps the empty string (a closer match than the Go adapter, whose `or` lowering also coalesces `''`).
  - **Mojolicious wiring** (`@barefootjs/mojolicious`): the plugin's `before_render` hook seeds the `$searchParams` template var per request from `$c->req->query_params`, so `searchParams()` resolves the live query during SSR (the client re-reads `window.location` on hydration). A caller-set value wins (`//=`).
  - **Xslate**: the backend is framework-agnostic, so the host passes a `searchParams => BarefootJS::SearchParams->new($query)` template var (the conformance harness seeds an empty-query reader; production hosts thread their request query).

- 77974ee: Context-provider object-literal lowering for the Perl adapters (#1897):

  - `@barefootjs/jsx` exports `parseProviderObjectLiteral`, a structural (TS AST) classifier for `<Ctx.Provider value={{ … }}>` members: zero-param expression-body arrows are getters (SSR snapshot of the body), other function shapes are client-only behavior, everything else is a plain expression.
  - The Mojolicious and Xslate adapters lower object-literal provider values to Perl/Kolon hashrefs instead of refusing with BF101: getter members snapshot their body's SSR value, handler (`on[A-Z]`) and function-shaped members lower to `undef`/`nil`. Keys keep their JS names so consumer-side accesses map onto the same hashref keys.
  - `ref={fn}` props on imported components are skipped at SSR like `on*` handlers (Hono renders neither; client JS wires them at hydration).

  This un-pins the composed `site/ui` demo fixtures that were BF101-blocked on their context providers (`radio-group`, `accordion`, `dialog`, `popover`, `select`, `dropdown-menu`, `combobox`, `command`).

- 071a1a3: `<Region>` now lowers to a `bf-region` page-lifecycle boundary (spec/router.md), the smallest end-to-end proof for the router RFC's compiler-derived nested regions. Following the `<Async>` built-in precedent, the compiler recognises `<Region>` (and its self-closing form) by tag name and lowers it to a wrapper `<div>` carrying a deterministic `bf-region="<file scope>:<index>"` id — the `computeFileScope` FNV hash of the source path plus a per-file structural index. Because a layout compiles to one shared partial, every page composing it emits the _same_ id, which is what a client router matches a region on across page documents.

  The id is a static string, so all four adapters (Hono, Go template, Mojolicious, Xslate) emit byte-identical `bf-region="<id>"` markers — no per-adapter template interpolation. Covered by a cross-adapter conformance fixture (`region-boundary`) in addition to the Hono-only emit assertion in `packages/jsx`.

  Recognition is by capitalized tag name; import-scoped disambiguation, a runtime `<Region>` export, nested/sibling runtime diffing, and the scope-ownership dispose/rehydrate path are follow-ups.

- 6547370: Variable element-access + `.toFixed`, and `/* @client */`-guarded memo SSR folding (#1897, data-table):

  - `@barefootjs/jsx`: new `index-access` `ParsedExpr` kind for element access with a non-literal index (`selected()[index]`, `rows[i + 1]`). Previously refused as "Complex computed property access"; now supported and dispatched through a new `ParsedExprEmitter.indexAccess` arm. The Perl adapters disambiguate array (`->[$i]`) from hash (`->{$k}`) deref by the index's type; Xslate/Hono use the language's polymorphic `[]`; Go emits the `index` builtin.
  - `@barefootjs/jsx`: `.toFixed(digits?)` lowers as a new `array-method` across all adapters — `bf->to_fixed` / `$bf.to_fixed` (new Perl runtime helper), `bf_to_fixed` (new Go runtime helper, `fmt.Sprintf("%.*f", …)`), native `.toFixed` on Hono.
  - `@barefootjs/jsx`: `extractSsrDefaults` now folds a block-body memo through a statically-resolvable `if (cond) return …` guard, so a `/* @client */`-guarded memo (`const key = sortKey(); if (!key) return rows; … sort …`) seeds its default-state early-return value instead of `null`.
  - `@barefootjs/mojolicious`: the test harness seeds a root signal whose initial is `null` / unevaluable as `undef` (rather than skipping it), so a getter read only in a child-prop expression doesn't fault strict vars.

  With these, the composed `data-table` demo compiles clean on both Perl adapters and renders structurally byte-identical to Hono on real Mojolicious / Text::Xslate. It stays pinned in `skipJsx` on a single remaining divergence — the scope-ID of imported components inside the keyed `.map` (a hydration-scope concern tracked with #1896), not an expression-lowering gap.

### Patch Changes

- ae67ac7: `augmentInheritedPropAccesses` (shared by the Go and Mojo adapters) now sees `props.X` reads inside template-literal attribute _parts_ and inside if-statement/conditional branches. Previously a `className={`… ${props.className ?? ''}`}` or an asChild early-return branch could reference a prop in the emitted template that the generated props type never declared.
- Updated dependencies [071a1a3]
  - @barefootjs/shared@0.15.0

## 0.14.0

### Minor Changes

- 9bba0d3: feat(profile): expose handlers in the static budget + `schemaVersion` on every JSON mode (#1841)

  The static reactivity budget exposed signal/memo/effect counts and fan-out, but
  **not the handlers `--scenario auto` would fire** — so an agent couldn't see
  "what gets fired" or "which handlers are uncovered" without an actual run. The
  remaining coverage gap (e.g. `coverage: 1/5 handlers exercised`) named a count
  but never the handler names or locations.

  `StaticBudget` now carries a `handlers` array — `{ name: "click@s1", loc: { file,
line } }` — built from the same `graph.domBindings` event slots the auto scenario
  fires, so the static list and the dynamic coverage share one identity (the
  slotId). The text output gains an optional `handlers (N):` section when handlers
  exist. This lets an agent predict the coverage gap and reference handler names
  before any run.

  All three `bf debug profile --json` modes (`static-budget` / `profile` / `diff`)
  now include a top-level `schemaVersion` (exported as `PROFILE_SCHEMA_VERSION`) so
  a machine consumer can branch on the output contract; the same major version is
  additive-only.

### Patch Changes

- @barefootjs/shared@0.14.0

## 0.13.0

### Patch Changes

- @barefootjs/shared@0.13.0

## 0.12.0

### Minor Changes

- 6489ede: feat(profile): split fan-out into direct vs via-memo, flag `⚠ high` on direct

  The static reactivity budget reported a single per-signal fan-out — the
  _transitive_ subscriber count — and flagged `⚠ high` off it. That conflated two
  very different things: subscribers a write re-runs directly, and subscribers
  sitting behind a memo barrier (which only re-run when the memo's value actually
  changes). It also made memo-barrier refactors look like regressions: routing N
  reads through a new memo _lowers_ real re-run pressure but _raises_ the
  transitive total (more nodes become statically attributable), so the number
  went up after an optimization.

  `FanOutEntry` now carries `direct` alongside `subscribers` (the transitive
  total). The text output shows the split — `currentYear → 11 subscribers
(6 direct · 5 via memo)` — and `⚠ high` keys off **direct** fan-out, the real
  per-write pressure. `bf debug profile --diff` likewise tracks direct fan-out, so
  a memo-barrier refactor reads as the improvement it is rather than a false
  regression.

### Patch Changes

- @barefootjs/shared@0.12.0

## 0.11.0

### Minor Changes

- 42974e4: feat: `bf debug profile` — static reactive profiler, v1 (#1690 SR5 + SR6)

  Implements `bf debug profile` and companion library support.

  **Command surface:**

  - `bf debug profile <component>` — static reactive budget for a single component
  - `bf debug profile --scenario auto` — ranked table for all reactive components in `ui/components/ui/`
  - `bf debug profile --scenario <path.tsx>` — profile a specific file
  - `bf debug profile <component> --diff` — compare current IR vs git HEAD (SR6 compile-diff)
  - `--json` flag throughout

  **Static analyses (SR5):**

  - Max signal fan-out and hot-signal identification
  - Max memo chain depth
  - Total subscription count (Σ deps across memos, effects, DOM bindings)
  - Batch candidates (handlers that set ≥2 distinct signals — `batch()` opportunities)
  - Findings: `high-fan-out`, `deep-memo-chain`, `batch-candidate`, `fallback-heavy`

  **SR6 (compile-diff):**

  - `diffProfiles(before, after)` — surfaces regressions in fan-out, chain depth, fallbacks, subscriptions; improvements in the same metrics; neutral structural count changes.

  **Bug fixes bundled in this PR:**

  - **Bug A (debug.ts):** `buildComponentGraph` now falls back to the caller-supplied `filePath` when `findSourceFile` returns empty for non-reactive components. Previously `bf debug graph Button` showed `Button ()` (empty path); now correctly shows `Button (/path/to/button/index.tsx)`.

  - **Bug C (debug-profile.ts):** Batch-candidate findings from handlers wired to multiple JSX locations (e.g. Calendar dual-month navigation) were reported once per JSX site. Deduplicated by `(kind, file, line, signals-set)` so each logically unique handler appears once.

  - **Bug D (debug-profile.ts):** `batchCandidateCount` in metrics and the batch-candidate findings list used independent counting, causing the table column to disagree with the findings section. Both now use the same deduplicated set.

  **Known limitation (Bug B — batch-candidate precision):** Static analysis resolves setter calls by regex without control flow awareness. Handlers that set one of two signals based on a condition (`if (isControlled()) { setA() } else { setB() }`) are reported as batch candidates even though only one setter fires per interaction. This is a known false positive documented in tests. A fix requires AST-level control flow analysis (v2 scope). The finding message now includes `(static; verify setters are not in separate if/else branches)` to help users self-triage.

- c4de967: fix(profile): stop the dynamic batch advisor flagging single-write turns

  `bf debug profile <component> --scenario` measures a run and advises wrapping
  _multi-write_ handlers in `batch()`. It inferred "multi-write" from repeated
  effect runs (`savings = totalRuns − distinctSubscribers`), which over-counted
  two ways:

  - a single `set()` that fans out to a loop re-runs one binding id once per item
    (e.g. a 42-cell calendar grid → one id, hundreds of runs), and
  - a memo recompute writes its own private signal (a memo is an effect that
    writes a signal sharing its id), so each cascade step looked like another
    write.

  Together these produced confident false positives like Calendar's day-click
  reported as `batch candidate 558→9 (saves 549)` and Slider's pointer drag as
  `5→4` — turns that each make exactly one handler write, where `batch()` saves
  nothing.

  The advisor now counts only `signalSet`s made directly in the handler body
  (effect-nesting depth 0, tracked via `effectEnter`/`effectExit`) and requires a
  turn to make ≥ 2 such writes before it is a candidate. Genuine multi-write turns
  still surface. `BatchCandidate` gains a `writes` field, and `savings` is
  documented as an upper bound (a loop's per-item runs share one id and are not
  collapsed by a batch).

- 4ccc227: Add `bf debug profile` — reactive performance profiler (#1690), static half.

  New CLI subcommand `bf debug profile <component>` prints a per-component static
  reactivity budget (no run required): signal/memo/effect/loop counts, total
  subscriptions, the longest memo→memo chain, and per-signal fan-out with a `hot`
  threshold. `--diff <ref>` compiles the component at a git ref and flags
  structural reactivity regressions (CI-able, exits non-zero on growth). Human
  table and `--json` output, consistent with the `bf debug *` family.

  `@barefootjs/jsx` gains the supporting static-analysis API: `buildStaticBudget`,
  `diffStaticBudget`, `formatStaticBudget`, `formatBudgetDiff`, and the
  `buildProfileReport` seam for the dynamic (scenario-driven) half specified in
  `spec/profiler.md`.

- ce2ea33: `bf debug profile --scenario auto` now attributes imported child components and quiets runtime-bookkeeping coverage noise (#1840).

  Two related attribution/coverage fixes:

  - **Imported child sources reach the id index.** Auto mode loaded a target's
    local imports to drive the run, but did not pass them into
    `buildProfileReport`, so events from composed children (e.g. `DatePicker`
    importing `Calendar`) resolved to `((unresolved))`. Auto mode now forwards
    those imported sources the same way the `--scenario <story.tsx>` path does,
    so `Calendar#binding:*` subscribers map back to their source location.

  - **Anonymous runtime ids no longer masquerade as coverage gaps.** The reactive
    runtime assigns fallback `s<n>`/`e<n>`/`m<n>`/`r<n>` ids to nodes with no
    compiler `__bfId`. These can never map to a source node, so reporting them as
    `coverage.unattributed` made healthy reports look broken. `joinProfilerEvents`
    now routes them to a separate non-actionable `diagnostics` bucket (surfaced,
    never dropped), leaving `unattributed` for actionable gaps only.

- ca59e22: Add the batch-advisor analysis — measured half (#1690, §4.2.3).

  `analyzeBatchAdvisor(events)` groups the SR2 stream by turn and, per turn,
  measures effect `totalRuns` vs `distinctSubscribers`; `savings = totalRuns −
distinctSubscribers` is the runs a `batch()` wrap would collapse. Turns with
  `savings > 0` are reported, ranked by savings. This is the cost BarefootJS's
  explicit-batching model uniquely incurs (`set()` notifies synchronously).

  Measured half only: every candidate is `safety: 'unverified'`. The static
  post-write-derived-read oracle that proves a `batch()` wrap is behavior-
  preserving (and the handler-loc join for the finding's source location) lands
  in a follow-up (#1790) — an advisory that could change behavior is never
  labeled `'safe'` (§4.2.3). `formatBatchAdvisor` renders the report.

- 54aaa91: Attribute DOM-binding effects in the profiler (#1690, closes #1795).

  Top-level reactive bindings — text (`{total()}`), attribute (`class={…}`,
  `data-state`), client-only markers, and component/child prop syncs — now emit
  `createEffect(…, "<Component>#binding:<slotId>")` in profile mode, and
  `buildIdIndex` resolves those ids from the graph's `domBindings` (slot + loc).

  Previously these showed in the hot-subscribers list as bare, unresolved runtime
  ids (`e1`, `e2`) and inflated the coverage gap — yet they are often the _most_
  re-run subscribers. Now every binding re-run is attributed to a source line, so
  `bf debug profile <component> --scenario auto` reports zero coverage gaps for a
  typical component (e.g. `switch`: both attribute syncs map to `index.tsx:146`
  and `:151`). Off by default the emitted effects are byte-for-byte unchanged
  (SR8). Loop/branch-scoped binding effects remain a follow-up under #1795.

- aafbccc: Wire `bf debug profile <component> --scenario auto` — the dynamic run (#1690).

  The CLI now mounts a component's instrumented build in happy-dom, fires each
  interactive element once, and prints the joined report (hot subscribers + batch
  advisor + coverage). `buildProfileReport(input)` becomes a real pure function
  (graph + SR4 join + analyses → ranked findings) and `formatProfileReport`
  renders it; `@barefootjs/jsx` now also exports the analysis functions and the
  dependency-free `testAdapter` for tooling.

  Also fixes a real bug found while dogfooding: the **multi-component** compile
  path did not thread `options.profile` to `generateClientJs`, so profile-mode
  ids were silently dropped for any file exporting more than one component. Now
  threaded — single- and multi-component files both emit ids (profile-off output
  is unchanged).

  happy-dom is a CLI devDependency, imported lazily so the static modes
  (`bf debug profile <component>` / `--diff`) carry no DOM cost.

- c26b408: Attribute conditional-branch DOM-binding effects in the profiler (#1690, #1795 Phase 1).

  A conditional's `insert()` effect and the attribute / text binding effects
  emitted inside its branch `bindEvents` now carry a
  `<Component>#binding:<slotId>` id in profile mode, and `buildIdIndex` resolves
  them from the graph's `domBindings` (conditional / attribute / text slot + loc):

  - **`insert()` runtime** — takes an optional trailing `bfId` and forwards it to
    the internal conditional re-eval `createEffect`, so a conditional's re-runs are
    attributed to its source line instead of showing as a bare runtime id.
  - **branch attribute effects** — `createDisposableEffect(…, "<Comp>#binding:<slotId>")`
    for `class={…}` / reactive attrs written inside a branch swap.
  - **branch text effects** — the `__bfText` re-splice effect carries the id too.

  `profileComponentName` is threaded through `buildInsertPlan` → `InsertPlan` →
  `stringifyInsert`, including recursively into nested conditionals. Previously
  these branch-scoped re-runs surfaced in the hot-subscribers list as
  unattributed runtime ids and inflated the coverage gap, even though a toggled
  conditional is often the _most_ re-run subscriber.

  Off by default the emitted effects are byte-for-byte unchanged (SR8). Loop-child
  text/attribute binding effects remain a follow-up (#1795 Phase 2).

- 0488005: Add the hot-subscribers analysis (#1690, §4.2.1) — the first v1 profiler insight.

  `analyzeHotSubscribers(events, index, options)` consumes the SR2 event stream
  and the SR4 id index and ranks effects/memos by total run time, each joined to
  its IR source loc:

  - `runs` (`effectEnter` count), `totalMs` (Σ `effectExit.dur`),
  - `runsPerTurn` — average runs per active turn, the re-run-pressure signal that
    flags batch / over-subscription candidates,
  - `hot` when `runsPerTurn` meets a configurable threshold (default 2),
  - `topN` to keep only the costliest.

  Pure and deterministic: the same stream yields the same ranking (timings vary,
  ranks/structure do not). Unresolved subscriber ids are surfaced as coverage
  gaps, never dropped. `formatHotSubscribers` renders the human report.

- e29bf9f: Attribute loop-child DOM-binding effects in the profiler (#1690, #1795 Phase 2).

  Inside a `{items().map(it => …)}` body the emitter wraps every loop-param read
  (`{it.t}`, `class={it.n > 0 ? …}`) in a per-item `createEffect`. In profile
  mode each of those loop-child attribute / outer-text effects now carries a
  `<Component>#binding:<slotId>` id, so the profiler attributes their re-runs to a
  source line instead of bare runtime ids:

  - **analyzer** — `collectDomBindings` now threads loop-param context, so a
    binding that reads a loop param (or index) registers as a reactive
    `domBinding` with its slot + loc. Detection uses the analyzer's lexer-resolved
    metadata (`origin.freeRefs` for text, `freeIdentifiers` for attributes), not a
    raw-string scan, so a param name appearing only inside a string literal
    (`i` vs `'i'`) is not mistaken for a read. `key={…}` is skipped (it is the
    loop's keyFn, never an effect). `buildIdIndex` then resolves every loop-child
    text/attribute slot to `<Component>#binding:<slotId>`.
  - **emit** — `ReactiveEffectsPlan` carries `profileComponentName`;
    `stringifyReactiveEffects` emits the id on each loop-child attribute and
    outer-text `createEffect`.

  Previously loop-child re-runs (often the hottest subscribers in a list view)
  surfaced unattributed and inflated the coverage gap. Off by default the emitted
  effects are byte-for-byte unchanged (SR8). Loop-child _conditional-branch_ texts
  remain a follow-up.

- 4e5d724: Attribute deeply-nested loop binding effects in the profiler (#1690, closes #1795).

  Phases 1–2 attributed top-level, conditional-branch, and direct loop-child
  binding effects. Phase 3 closes the remaining nested emit paths so every binding
  effect a loop produces carries a `<Component>#binding:<slotId>` id and every
  emitted id resolves via `buildIdIndex` — `bf debug profile` now reports zero
  coverage gap for nested list/conditional structures:

  - **analyzer** (`collectDomBindings`) — loop-param awareness now extends to the
    `conditional` case (`origin.freeRefs`) and the inner-`loop` case
    (`arrayFreeIdentifiers`), so a loop-child conditional (`{r.on ? …}`) and an
    inner loop reading the outer param (`{r.tags.map(…)}`) register as reactive
    `domBindings` with slot + loc.
  - **emit** — `profileComponentName` is threaded through the remaining loop
    stringifiers, each emitting the id via a shared `profileBindingId` helper:
    loop-child conditional `insert()` + branch text (`reactive-effects` /
    `loop-child-arm`), inner / nested loop `mapArray` + child text/attr
    (`inner-loop`), branch-scoped loop `mapArray` (`branch-loop`), static-array
    loop child effects (`loop`), composite and component loop `mapArray`
    (`composite-loop` / `component-loop`).

  Off by default the emitted effects are byte-for-byte unchanged (SR8). The one
  remaining residual is a child component's reactive _children_ text inside a
  component loop (`<Row>{it.label}</Row>`), which is a component-children binding
  rather than a DOM binding and is not yet resolved by the analyzer.

- e4a63f1: Batch-advisor safety oracle — post-write-derived-read (#1690, §4.2.3, closes #1790).

  `assessBatchSafety` upgrades a batch candidate from `'unverified'` to `'safe'`
  or `'unsafe'` by static analysis of the handler body, and `buildProfileReport`
  applies it per candidate (pairing the turn id to its `EventBinding` by source
  line). A `batch()` wrap defers effect flush; since a memo is a push-effect that
  writes a private signal, a memo read _after_ a write to one of its dependencies
  returns a stale value under batch. So the wrap is safe iff no such read happens.

  Conservative by construction — only `'safe'` when provably so: indirect setters
  (`via` a helper) or an unknown call after a write yield `'unverified'`; a
  downstream-memo getter read after the first write yields `'unsafe'`; signal
  reads are fine (`set()` updates the value synchronously). The report now reads
  `click@s0 batch candidate 4→2 (saves 2, safe) (Form.tsx:10)`.

- 3038728: Add scenario-file support to `bf debug profile` (#1690, #1796).

  `bf debug profile <component> --scenario <story.tsx>` now compiles a "story"
  file and its local relative imports, mounts the composition, and fires every
  handler — so a component composed from sub-components (the common case) is
  profiled as it's actually used, not as a bare mount.

  - driver: `loadStory` resolves the story's relative imports (dependency-first);
    `runScenario` compiles each in profile mode, dedupes the concatenated runtime
    imports into one, mounts the story, and fires all IR-known handlers across
    every component in every source.
  - jsx: `buildProfileReport` accepts `extraSources` and enumerates every
    component per source (`listComponentFunctions`), merging their id indexes and
    handler bindings — so events from composed sub-components resolve and the
    safety oracle reasons over the right component's graph.

  Verified end-to-end: a story composing `Switch` reports `1/1` coverage with its
  memos, attribute bindings, and controlled-signal effect source-mapped. Fully
  headless components whose handlers/bindings are wired through context remain
  limited by analyzer binding-coverage (the same gap as #1795), tracked on #1796.

- 650b672: Add profile-mode `__bfId` emission to client-JS codegen (#1690, SR3).

  A new `CompileOptions.profile` flag makes the client-JS generator append
  IR-aligned id arguments at reactive creation sites — `createSignal(init,
"Comp#signal:x")`, `createMemo(expr, "Comp#memo:y")`, `createEffect(body,
"Comp#effect:line")`, including controlled-signal sync effects. The runtime
  (`@barefootjs/client`) already accepts these ids, so a profiling run can join
  its event stream to IR nodes.

  Off by default: when `profile` is unset the emitted code is byte-for-byte
  unchanged (SR8). Ids are threaded purely through the declaration-emit plan and
  the effects phase; the stringifiers stay `ctx`-free.

- 9877323: Add profile-mode turn-boundary markers around event handlers (#1690, SR3).

  The runtime gains `beginTurn(handlerId, loc?)` / `endTurn()` (and the matching
  `turnBegin`/`turnEnd` sink hooks). In profile mode the client-JS codegen wraps
  each event handler so the reactive work it triggers is attributed to one turn:

  ```js
  _el.addEventListener("click", (...__bfa) => {
    beginTurn("Counter#handler:s0:click");
    try {
      return HANDLER(...__bfa);
    } finally {
      endTurn();
    }
  });
  ```

  A single `wrapHandlerForTurn` helper produces the wrapper, and `beginTurn`/
  `endTurn` are registered as runtime imports so the import line is auto-wired.

  Measurement-only: the handler's behavior and `set()`'s synchronous semantics
  are unchanged. Off by default the emitted code carries no markers and no turn
  import (SR8). This PR wraps the top-level handler path; the delegation / branch
  / loop-child handler paths are wrapped in a follow-up.

- a76e460: Extend profile-mode turn markers (#1690, SR3) to the loop event-delegation path.

  A dynamic list delegates child events to one container listener. In profile
  mode each delegated handler call is now bracketed with `beginTurn`/`endTurn`
  (id `<Component>#handler:<childSlotId>:<eventName>`), so the reactive work a
  list-row interaction triggers is attributed to one turn — the same id namespace
  as direct handlers. The marker is a single-statement `beginTurn(id); try { … }
finally { endTurn() }` wrap, dropped into every item-lookup shape.

  Threaded via `EventDelegationPlan.profileComponentName`, set by the top-level
  and static-array delegation builders (which have `ctx`). Off by default the
  dispatcher is byte-for-byte unchanged (SR8). Branch-scoped delegation (a loop
  nested inside a conditional branch) does not yet carry markers — tracked as a
  follow-up.

- 07b95ad: Add the SR2 event collector and SR4 IR join for `bf debug profile` (#1690).

  - **`@barefootjs/shared`**: `ProfilerEvent` / `ProfilerEventType` — the
    normalized event wire contract shared by the runtime producer and the jsx
    consumer. It lives in `shared` (built first, depended on by both) so the
    jsx↔client peer relationship stays free of a build-order cycle.
  - **`@barefootjs/client`**: `createRecordingSink()` (SR2) — turns the raw
    `ProfilerEventSink` callbacks (SR1) into a flat, ordered, **turn-stamped**
    event log. It tracks the `beginTurn`/`endTurn` stack (SR3) and stamps every
    event with the handler id in scope, so per-turn metrics need no microtask
    guesswork.
  - **`@barefootjs/jsx`**: `buildIdIndex(graph)` + `joinProfilerEvents(events,
index)` (SR4) — resolve each event's compiler-assigned id to its source-mapped
    IR node (signals/memos/effects, including controlled-signal sync effects).
    Unresolved ids are surfaced as coverage gaps, never dropped (SR4 invariant).

  These are the substrate the v1 analyses (hot subscribers / wasted re-runs /
  batch advisor) consume next. Dev-only; no effect on production builds (SR8).

- 3f99394: Visualize the profiler report with proportional bars (#1690).

  `bf debug profile --scenario` now renders mitata-style horizontal bars in the
  human report: hot subscribers get a bar proportional to their run count, and
  batch candidates a bar proportional to the runs a `batch()` would save. Bars are
  keyed on the deterministic metrics (`runs` / `savings`), so the chart is stable
  across runs (SR7); long names are ellipsized to keep columns aligned. `--json`
  output is unchanged.

      hot subscribers — most run / most time
        s1 (attribute)       ██████████████   2×  0.4ms  (switch/index.tsx:146)
        isControlled (memo)  ███████          1×  0.1ms  (switch/index.tsx:90)

- 1919a0c: Add the wasted-re-runs analysis — v1 (#1690, §4.2.2).

  A reactive effect/memo that re-ran but produced output identical to its
  previous run did removable work — the complement to hot subscribers (where the
  cost is, vs. how much of it is removable).

  - **Fingerprint (SR1, dev-only/SR8):** new optional `effectOutput(id, changed)`
    sink method on the SR2 stream. The runtime aggregates a per-run output verdict
    via `__bfReportOutput` (flushed once at run exit): memos compare the recomputed
    value by `Object.is`; text bindings (`__bfText`) compare the written string —
    and a stale-element cleanup counts as a real DOM change. A run with no
    fingerprint emits no event and isn't counted. `effectOutput` is optional on the
    exported `ProfilerEventSink`, so a pre-existing custom sink stays valid.
  - **Analysis (SR2 + SR4):** `analyzeWastedReReruns` / `formatWastedReReruns`,
    `wasted = wastedRuns / totalRuns`, joined to IR source loc and ranked by
    removable cost then ratio (deterministic). Surfaced in `buildProfileReport` /
    `formatProfileReport` (text + `--json`) behind the new `--wasted-pct` flag
    (default 50%).

### Patch Changes

- 0187b4c: fix(profile): add `kind: "diff"` discriminator to compile-diff JSON (#1849 B2)

  `BudgetDiff` now carries a `kind: "diff"` field so JSON consumers can distinguish a zero-delta diff ("no change") from a pure-static component with no reactive state.

- cafd0b4: fix(profile): label & locate uninstrumented `createEffect` in the hot table (#1849 B6)

  A `createEffect` nested in a ref callback (accordion/collapsible/sidebar/tabs/toast) gets no compiler `__bfId`, so the runtime assigns a fallback id like `e1` that surfaced as a bare `(unresolved)` hot row — reading like a broken profiler.

  The row is now kept (its cost is real, not hidden) and:

  - relabelled `(uninstrumented — createEffect in non-JSX scope)` so the missing location is understood as expected;
  - annotated with candidate source lines from a static scan (`createEffect` call sites minus the compiler-instrumented ones), e.g. `candidates: collapsible/index.tsx:82, :126, :184`.

  JSON gains `resolution: "uninstrumented"`, `resolutionNote`, and `candidates: [{ file, line }]` on those subscribers. New exports: `findUninstrumentedEffects`, `EffectCandidate`.

- 719a8fe: fix(profile): de-dup parens, gate the uninstrumented-effect scan, align candidate loc (#1849 B6 review)

  Follow-up to the B6 hot-subscribers work:

  - The hot-subscribers report no longer renders doubled parentheses (`((unresolved))` / `((uninstrumented — …))`) — the location is wrapped exactly once.
  - `buildProfileReport` skips the per-source `createEffect` candidate scan entirely unless a runtime fallback `e<n>` id is present, so the common fully-instrumented case does no extra work.
  - Candidate call-site line numbers are computed from the call node's start to match the compiler's effect locations exactly.

- a901c73: fix(profile): summarize `coverage.diagnostics` in JSON (#1849 B7)

  The JSON `coverage.diagnostics` field is now a compact `{ count, sample }` summary instead of a per-id array that could run to hundreds of non-actionable entries for loop-heavy components. The text report is unchanged (it only ever printed the count).

  Note: `ProfileReport.coverage.diagnostics` is now an object rather than an array.

- c15d550: fix(profile): attribute prop-derived-const bindings forwarded into child components (#1863)

  `bf debug profile button --scenario auto` (and `badge`/`avatar`/`kbd`) surfaced
  `Button#binding:s0`/`s1` as `(unresolved)` hot rows plus a coverage warning, even
  though those `createEffect`s have a real source location.

  Root cause: the binding reads a prop _indirectly_ through a local const —
  `const classes = `…${variant}…${className}``, then `<button class={classes}>`/`<Slot className={classes}>`. The emitter inlines `classes`, sees the prop reads,
and wraps both in a `createEffect`emitting`#binding:<slot>`; but the analyzer's
prop check only inspected direct references, so the expression's lone free
identifier `classes`matched nothing and the id never made it into`buildIdIndex`.

  `buildGraphFromIR` now precomputes the local consts whose value transitively
  derives from a prop and treats reading one as reading a prop. The `component`
  case of `collectDomBindings` also switches from the naive `includes('props.')`
  check to the shared prop predicate, so a prop (or prop-derived const) forwarded
  into a child component (`<Slot className={classes}>`) is tracked too. Both
  `#binding:<slot>` ids now resolve to their JSX source line in the hot table
  instead of `(unresolved)`.

- 67d6847: Extend profile-mode turn markers to conditional-branch handlers (#1690, #1786).

  `profileComponentName` is now threaded through `buildInsertPlan` so the two
  remaining handler paths get `beginTurn`/`endTurn` like the top-level and
  top-level-loop paths:

  - **branch-arm direct listeners** — `emitListenerLine` takes an optional turn id
    and wraps via `wrapHandlerForTurn`; arm events carry it (`ArmEventBind.turnId`).
  - **branch-scoped loop delegation** — `buildBranchLoopDelegationPlan` now sets
    `EventDelegationPlan.profileComponentName`, so a loop nested inside a
    conditional wraps its delegated handlers too.

  Off by default the emitted code carries no markers (SR8). With three handler
  sites — top-level, branch-arm, branch-loop — a profile build now emits exactly
  three `beginTurn`s. The loop-cond arm path (`BranchEventBindingsPlan`) remains a
  minor follow-up under #1786.

- c30e089: Profiler CLI ergonomics: robust flags + actionable build hint (#1690).

  Dogfooding `bf debug profile` surfaced three agent-facing rough edges:

  - **Flags leaked into the component name.** Unknown / mis-typed flags were
    pushed onto the positional list, so `bf debug profile --hot-ms 10 foo` read
    `--hot-ms` as the component and failed with `Cannot find component
"--hot-ms"`. `parseFlags` now rejects unknown `--flags` and validates numeric
    ones with an actionable message + usage, instead of silently mis-parsing.
  - **`--top` / `--hot-ms` are now wired.** `--top <n>` caps the hot-subscriber
    list (the `--json` set is unchanged); `--hot-ms <n>` drops sub-threshold
    subscribers so a grid component's long tail collapses to what is worth a fix.
    Threaded through `buildProfileReport` → `analyzeHotSubscribers` (new
    `minMs` option).
  - **Opaque "Cannot find module" on a fresh checkout.** The dynamic profiler
    imports the built client runtime (`@barefootjs/client/runtime`), so a checkout
    that ran `bun install` but not `bun run build` failed here with a raw module
    error. The scenario driver now catches it and points at `bun run build`,
    noting the static budget needs no build.

- 5caa4d9: Profiler: flag compound components in the static budget (#1844 follow-up).

  A compound component like `Select` / `Combobox` declares signals/memos but its
  consumers live in composed child components, so the single-component static
  budget reads `subscriptions: 0` with empty fan-out — which looks misleadingly
  "free". `buildStaticBudget` now sets a `crossComponentOnly` flag (and
  `formatStaticBudget` prints a `ⓘ compound:` note) when a component has reactive
  state but no in-component subscriber, pointing the user at `--scenario` to
  measure across the composition boundary. Self-contained components are
  unaffected.

- 1955cea: Rank hot subscribers deterministically (#1690, SR7).

  Dogfooding revealed the hot-subscribers list was ordered by `totalMs`
  (wall-clock), so the same scenario produced different rankings run to run — a
  component with many similarly-costed effects (e.g. `calendar`) reordered on
  every run, violating SR7 ("same scenario ⇒ same ranked findings; timings vary,
  ranks do not"). The structure (which subscribers, their run counts) was already
  deterministic; only the timing-based sort wasn't.

  The list now sorts by `runs` (a structural, timing-independent cost proxy) with
  the subscriber id as a stable final tiebreak; `totalMs` is still shown but never
  sorted on. `calendar`'s ranking is now identical across runs.

- f6d497d: Profiler dogfooding fixes: resilient mount + capped report (#1690).

  Sweeping `--scenario auto` across the UI library surfaced two rough edges:

  - **Crash on context-dependent components.** A bare mount of a component whose
    init reads a context provider (e.g. `sidebar`'s `ctx.state`) threw an
    uncaught `TypeError`, aborting `bf debug profile`. The driver now catches the
    mount failure and reports an actionable message ("…needs a context provider
    or composition — profile it with `--scenario <story.tsx>`").
  - **Unreadable hot list.** A grid component (e.g. `calendar`) produced 1000+
    subscribers, dumping a thousand rows. `formatHotSubscribers` now shows the top
    N (default 12) and summarizes the rest as "… and N more", keeping the report
    scannable (the full set remains in `--json`).

- 7d8cb6b: Refine the hot-subscribers per-turn metric and add end-to-end profiling proof
  (#1690).

  Running the full substrate end-to-end (real `reactive.ts` instrumentation +
  `createRecordingSink` + SR4 join + analyses) surfaced that `runsPerTurn`
  conflated the one-time mount run (`turn=null`) with interaction turns — an
  effect a click re-runs 5× read as a diluted `3.0`. Hot subscribers now split
  `mountRuns` out and compute `runsPerTurn = (runs − mountRuns) / interactionTurns`,
  matching the batch advisor's mount-excluding turn handling, and the report
  shows each subscriber's `kind` (memo vs effect).

  Adds `profiler-e2e.test.ts`: drives a mirrored Cart graph (exact compiler ids)
  through the live runtime and asserts the joined story — an unbatched 3-write
  click re-runs `total` 5×/turn; a `batch()` collapses 14 effect runs to 5.

- 23efcea: Exclude event handlers from static fan-out and subscription counts (#1690, SR5).

  Cross-checking the static budget against a dynamic run revealed the static
  fan-out over-counted: a signal read inside an event handler (e.g.
  `setCount(count() + 1)`) listed that handler as a "subscriber", but a handler
  runs outside any reactive scope and does **not** re-run when the signal changes.
  For a `count` read by one handler the static fan-out reported 8 while the run
  showed 7 actual subscribers. Fan-out and `subscriptions` now exclude event
  handlers, so the static prediction matches the measured reactive fan-out.

- 570e5bb: Resolve handler turn ids to source loc in the batch advisor (#1690, #1790).

  `buildIdIndex` now also registers handler turn ids
  (`<Component>#handler:<slotId>:<eventName>`) from the graph's `event`
  domBindings, and `analyzeBatchAdvisor(events, index?)` uses them so a candidate
  carries the handler's `loc` + friendly name. The report now reads

      click@s1   batch candidate 14→5 (saves 9, safety unverified)  (Cart.tsx:14)

  instead of citing the raw turn id. This is the handler-loc half of #1790; the
  post-write-derived-read safety oracle (upgrading `unverified` → `safe`/`unsafe`)
  is still tracked there.

- 526f165: Complete profile-mode turn markers on the loop-cond arm path (#1690, closes #1786).

  The last uncovered handler path — a conditional inside a loop item whose arm
  holds an event handler (`items.map(it => it.on ? <button onClick/> : …)`) —
  now gets `beginTurn`/`endTurn` like every other path. `profileComponentName` is
  threaded through `buildReactiveEffectsPlan` / `buildLoopReactiveEffectsPlan` →
  `buildOuterArm` → `buildBranchEventBindingsPlan`, which tags each arm listener
  with its turn id; `stringifyBranchEventBindings` passes it to `emitListenerLine`
  (already turn-aware). Off by default the emitted code is byte-for-byte unchanged
  (SR8); with this, all CSR handler emit paths are covered (#1244 risk-A).

- 271350a: Attribute the loop reconcile effect in the profiler (#1690, #1795).

  `mapArray` / `mapArrayAnchored` gain an optional `bfId` forwarded to their
  internal reconcile `createEffect`, and the loop emitter passes
  `<Component>#binding:<slotId>` for it in profile mode. `buildIdIndex` already
  resolves that id from the graph's `loop` domBinding (slot + loc).

  Dogfooding a list component showed the loop's reconcile effect is typically the
  **single costliest subscriber** (it re-renders the list on every change) yet was
  unattributed — it dominated the hot list as a bare `e1`. Now it reads
  `s7 (loop)  3 runs, 4.8ms  (TodoApp.tsx:29)`. Off by default the `mapArray`
  call is byte-for-byte unchanged (SR8). Per-item loop-child text effects remain
  a follow-up under #1795.

- 0e41034: Reuse the TS program across components when profiling multi-component files (#1690).

  Dogfooding timing surfaced that a profile of a file declaring many components
  (e.g. `chart`, ~25) took ~30s, because `buildProfileReport` re-built a fresh
  TypeScript program (the dominant cost) for every component. It now builds the
  program once per source via `createProgramForFile` and threads it through
  `buildComponentAnalysis` / `buildEventSummary` — `chart` drops 30s → ~2.9s.
  `buildStaticBudget` likewise shares one program between its graph + summary
  passes. The per-file analysis functions gain an optional `program` parameter.

- bea6488: Profiler: resolve `#binding:<slot>` ids for prop-driven attributes (#1844 follow-up).

  The compiler wraps a prop-driven attribute (`id={props.id}`,
  `` class={`…${props.className}`} ``) in a `createEffect` and emits a
  `<Component>#binding:<slot>` profiler id for it — but the debug-side graph
  collector (`collectDomBindings`) only tracked signal/memo dependencies, so those
  bindings were absent from `graph.domBindings` and `buildIdIndex` had no node for
  them. The effect then showed as `(unresolved)` in `bf debug profile` even though
  the id was prefixed with the component's own name (e.g. `Slider#binding:s2`,
  `Accordion#binding:s0`, and imported children like `CheckIcon#binding:s0`).

  `collectDomBindings` now detects prop references on attribute expressions,
  mirroring the emitter's `needsEffectWrapper` prop gate exactly (prop names as
  lexer-aware bare identifiers plus the `<propsObject>.x` member pattern, both
  excluding `children`). Such bindings carry no signal/memo `deps`, so fan-out and
  subscription counts are unchanged — only the previously-missing source
  attribution is added. A `PropAttr` shape is added to the SR4 coverage-conformance
  matrix so the emit↔analyzer symmetry is guarded against regression.

- 7079ca0: Count turn _invocations_, not handler ids, in profiler metrics (#1690).

  Dogfooding a list whose rows share one `onClick` revealed that firing the same
  handler N times (clicking N rows) collapsed into a single "turn" — because
  events were keyed by the handler-id string. That inflated `runsPerTurn` and
  batch-advisor savings (N interactions summed into one turn).

  `ProfilerEvent` now carries `turnSeq` (a unique per-invocation counter the
  recording sink stamps at each `beginTurn`). The analyses count distinct turns by
  `turnSeq`: hot-subscribers `runsPerTurn` divides by real invocations, the batch
  advisor evaluates each invocation separately (reporting the worst per handler),
  and `report.turns` reflects interactions while `coverage.handlersFired` still
  counts distinct handlers. A 3-row list now reads `turns: 3, handlers: 1/1`
  (was `turns: 1`).

- eb9d66a: Lower the object-rest `.map()` destructure param read via member access on all three SSR adapters, graduating the `rest-destructure-object-in-map` conformance fixture (previously pinned to BF104).

  `tasks().map(({ id, title, ...rest }) => <li>{title}:{rest.flag}</li>)` now resolves each binding against a per-item loop variable instead of refusing the destructure pattern:

  - **Go**: `{{range $_, $__bf_item0 := …}}` with `$__bf_item0.Title` / `$__bf_item0.Flag` (the `rest` binding maps to the bare range var so the member emitter renders `rest.flag` → `$__bf_item0.Flag`).
  - **Mojo**: a per-binding Perl `my` local off the item (`my $rest = $__bf_item;` so `$rest->{flag}` resolves).
  - **Xslate**: the equivalent Kolon `: my` binding locals.

  The synthetic per-item variable uses a reserved `__bf_item` name (depth-suffixed on Go) to avoid colliding with a user binding of the same name.

  Only the object-rest-via-member shape is graduated. The other three rest-destructure fixtures stay refused (BF104), because they need machinery the SSR `range`/`for` can't express inline:

  - `rest-destructure-object-spread-in-map` (`{...rest}`) needs a residual object excluding the consumed keys,
  - `rest-destructure-array-in-map` (`[a, ...t]`) needs index/slice,
  - `rest-destructure-nested-in-map` (`{ cells: [h, ...r] }`) needs nested index paths.

  A shared IR-level gate (`isLowerableObjectRestDestructure`, exported from `@barefootjs/jsx`) keeps every other shape on the existing BF104 diagnostic. It walks the whole loop subtree (elements, components, conditionals, async, providers, template literals) and refuses when the rest binding is spread or used as a bare value (`String(rest)`, `{rest}`) — those need a residual object — as well as when the loop also has a `.filter()` predicate. The Go adapter suffixes its synthetic range var with the nesting depth (`$__bf_item0`, `$__bf_item1`) so nested destructure loops don't shadow each other. Verified against real Go 1.25.6 / Mojolicious 9.35 / Text::Xslate v3.5.9; Hono reference snapshots unchanged.

- 207802f: Lower JSX `style={{ … }}` object literals to a CSS string on all three SSR adapters, graduating the `style-object-dynamic` and `style-3-signals` conformance fixtures (previously pinned to BF101 because a bare object literal in attribute position had no template form).

  A new shared `parseStyleObjectEntries` helper (`@barefootjs/jsx`) parses the object literal (wrapping in parens to force expression context, since a bare `{…}` parses as a block), kebab-cases each key (`backgroundColor` → `background-color`), and classifies each value as a static string literal or a JS expression. Each adapter assembles the CSS string with its own interpolation for dynamic values:

  - **Go**: `background-color:{{.Color}};padding:8px`
  - **Mojo**: `background-color:<%= $color %>;padding:8px`
  - **Xslate**: `background-color:<: $color :>;padding:8px`

  Each value expression is pre-checked with `isSupported`, so an unsupported value (or an unsupported object shape — spread, shorthand, computed key) keeps the existing BF101 refusal rather than emitting partial output.

  Static CSS key/value segments are HTML-attribute escaped before being inlined into the `style="…"` attribute (a value like `'"'` would otherwise break the attribute quoting / inject markup); dynamic values are escaped by each engine's own attribute context. The shared `cssKebabCase` also special-cases the `ms` vendor prefix (`msTransform` → `-ms-transform`) and is now reused by the compile-time static-style serializer so both paths agree. Verified against real Go 1.25.6 / Mojolicious 9.35 / Text::Xslate v3.5.9; Hono reference snapshots unchanged.

- Updated dependencies [07b95ad]
- Updated dependencies [7079ca0]
- Updated dependencies [1919a0c]
  - @barefootjs/shared@0.11.0

## 0.10.1

### Patch Changes

- a62612b: Fix SSR render crash for components whose signal/memo reads an optional prop (`createSignal(props.initial ?? 0)`). The bare-props-arg form now seeds those referenced props into the manifest `ssrDefaults`, so template-stash adapters no longer abort with `Global symbol "$initial" requires explicit package name` at top-level render. The Text::Xslate scaffold's `app.psgi` also seeds each component's `ssrDefaults` from the build manifest (a plain PSGI app has no plugin to do it automatically), so `<: $count :>` and friends resolve.
  - @barefootjs/shared@0.10.1

## 0.10.0

### Patch Changes

- @barefootjs/shared@0.10.0

## 0.9.6

### Patch Changes

- @barefootjs/shared@0.9.6

## 0.9.5

### Patch Changes

- 4812524: Make the `./jsx-runtime` and `./jsx-dev-runtime` type entries JSR-publishable
  so `@barefootjs/hono` can publish to JSR. They were `.d.ts` files, which JSR
  drops from a package's exports (JSR can't use a `.d.ts` as an export
  entrypoint). As a result `@barefootjs/jsx/jsx-runtime` did not exist on JSR,
  and `@barefootjs/hono`'s JSR publish failed at the documentation-generation
  step with `Failed resolving '@barefootjs/jsx/jsx-runtime'` (it resolved
  locally only via `node_modules`, which JSR's server doesn't have).

  Convert both shims from `.d.ts` to real `.ts` modules (ambient `export
declare` declarations — same type surface, no runtime added) so JSR publishes
  them as exports. The `jsx-dev-runtime` re-export becomes
  `import type { JSX } … ` + `export type { JSX }` to satisfy isolatedModules
  (TS1205) now that it is a real module. Types are unchanged — the
  `IntrinsicElements` catch-all stays `HTMLBaseAttributes` with the existing
  `@ts-nocheck`, so consumer type strength is preserved.

  - @barefootjs/shared@0.9.5

## 0.9.4

### Patch Changes

- 0a103b3: Fix the `@barefootjs/hono` JSR publish, which failed with 31 `TS2411`
  errors in `jsx-runtime/index.d.ts`. The `IntrinsicElements` catch-all
  `[tagName: string]: HTMLBaseAttributes` is incompatible with the
  explicitly-typed elements under TS's index-signature rule, because the
  per-element types intentionally narrow `ref` to a concrete subtype and
  re-declare event handlers (not assignable under `strictFunctionTypes`).
  The diagnostic is spurious for JSX — a tag name always resolves to its
  explicit entry, never the index signature. `tsc` never surfaced it
  (`skipLibCheck`), but `deno publish` always type-checks `.d.ts`.

  Suppress the self-check of this one declarative shim with `@ts-nocheck`
  instead of widening the catch-all to `Record<string, any>`. Widening
  would silently drop attribute checking for custom / web-component tags;
  `@ts-nocheck` keeps the types fully strict at every use site (it only
  disables errors _within_ the shim file) while letting the publish through.

  - @barefootjs/shared@0.9.4

## 0.9.3

### Patch Changes

- 79e64d5: Fix Deno/JSR type-checking failures so `deno publish` succeeds for all
  `@barefootjs/*` libraries.

  - Add explicit `.ts`/`.tsx` extensions to relative imports across each
    published package's `src/` (Deno's ESM resolver does not implicitly
    append TypeScript extensions the way Bun/Node bundlers do; without
    this the publisher fails with `TS2307`).
  - Switch Node built-in imports in `@barefootjs/jsx` (`path`, `fs`) to
    the `node:` prefix Deno requires for unambiguous specifier resolution.
  - Enable `allowImportingTsExtensions: true` (with
    `emitDeclarationOnly: true` as its prerequisite) in each published
    package's `tsconfig.json` so TypeScript accepts the now-explicit
    extensions.

  No consumer-facing API changes — the npm build still emits
  `.js`/`.d.ts` artifacts identical to before; only the JSR-published
  TypeScript source surface is affected.

- f00e74d: Compute prop/signal-derived memos at SSR time on the Mojolicious and Text::Xslate adapters, graduating the `props-reactivity-comparison` conformance fixture to Hono parity.

  A memo whose body isn't statically foldable — e.g. `createMemo(() => props.value * 10)` — gets a `null` static SSR default from `extractSsrDefaults` (a bare prop access resolves to `undefined`). The Perl SSR model seeds child memos from those static defaults, so `$displayValue` was never declared and the child rendered empty (Go matches Hono because it generates a child constructor that computes the memo from the passed prop; the Perl static path had no equivalent — the reason both adapters skipped the fixture).

  Each adapter now seeds such memos in-template from the already-seeded prop/signal vars:

  - **Mojo**: `% my $displayValue = $value * 10;`
  - **Xslate**: `: my $displayValue = $value * 10;`

  The seed is emitted only when the memo's static default is `null` (statically-foldable memos stay on the existing ssr-defaults path) and when every variable the lowered expression references is already in scope (props params + signals + prior memos), so a memo over an out-of-scope binding stays on the null path rather than tripping Perl strict mode. Verified end-to-end against real Mojolicious and Text::Xslate. Hono reference snapshots unchanged.

  The memo body is extracted with a new AST-backed `extractArrowBodyExpression` helper exported from `@barefootjs/jsx` (it parses the `() => …` computation with the TypeScript parser and returns the body node text), replacing a brittle `^\(...\)\s*=>` regex that desynced on parameter defaults containing calls or nested-arrow bodies. Shared by both Perl adapters.

  - @barefootjs/shared@0.9.3

## 0.9.2

### Patch Changes

- @barefootjs/shared@0.9.2

## 0.9.1

### Patch Changes

- @barefootjs/shared@0.9.1

## 0.9.0

### Patch Changes

- cfbb4b6: Implement SSR context propagation for the Go template adapter, bringing the `context-provider` conformance fixture to parity with the Hono reference (the Perl backends stay deferred).

  Template engines have no JS runtime context stack like the Hono adapter's `provideContextSSR`, so a `useContext` value has to be threaded in at the data-construction layer:

  - **`collectContextConsumers` (`@barefootjs/jsx`)** — a shared helper that, for a component, finds every `const x = useContext(Ctx)` consumer and resolves each `Ctx` to its `createContext(<default>)` default value (string / number / boolean literal). Single source of truth for the SSR-context adapters.

  - **Go consumer side** — each `useContext` consumer becomes a struct field on the component's `Input` / `Props` (named after the local binding, e.g. `theme` → `Theme`), defaulted in `NewXxxProps` to the `createContext` default when the caller doesn't set it. The template already lowers the `useContext` local to a `{{.Theme}}` root-field read; it now resolves against a real field instead of emitting `.Theme` against a struct that has none (the prior compile failure).

  - **Go provider side** — `collectStaticChildInstances` threads the active `<Ctx.Provider value>` bindings (literal values lowered to Go literals) down the IR tree. When a static child slot consumes a context an enclosing provider supplies, its `NewXxxProps(...Input{ ... })` construction sets the matching field to the provider value (cross-component consumer lookup via the existing `registerChildComponentShape` channel), so `useContext(Ctx)` resolves to the provided value at template-eval time.

  `context-provider` is unskipped on the Go conformance suite. It stays skipped on the Mojolicious / Xslate suites (their stash-seed render path would port the same way — tracked as a follow-up); their skip rationales are updated to reflect that the Go path now exists. Hono reference snapshots are unchanged.

- 7d91adc: Resolve local-const conditional spreads and `Record`-indexed spread values on intrinsic elements. Two related spread shapes that previously raised `BF101` now compile on both template adapters.

  Local-const conditional spread: a function-scope const holding a `cond ? { ... } : {}` ternary, spread as a bare identifier (`const sizeAttrs = size ? { ... } : {}; <svg {...sizeAttrs} />`), now resolves to that initializer and routes through the existing conditional-spread lowering. Only function-scope (non-module) consts qualify, and a const that aliases another bare identifier is not forwarded (loop guard) — it falls through to the standard path.

  `Record<staticKeys, scalar>[propKey]` spread value: a spread-object value of the form `IDENT[KEY]`, where `IDENT` is a module-scope `Record<staticKeys, scalar>` object literal (all scalar number/string values under static keys) and `KEY` is a bare prop identifier, now lowers to an inline indexed map. Go emits `map[string]any{"sm": 16, ...}[fmt.Sprint(in.Size)]` (adding the `"fmt"` import only when this fires); Mojo emits `{ 'sm' => 16, ... }->{$size}`. Any non-scalar value, non-static key, or non-prop index still falls through to `BF101`.

  Together these let the `CheckIcon` sibling (`ui/components/ui/icon`) — `const sizeAttrs = size ? { width: sizeMap[size], height: sizeMap[size] } : {}` spread onto its `<svg>` — compile standalone with zero `BF101` on both adapters.

  Additionally, unblock the Phase 2b `checkbox` conformance fixture end-to-end on both template adapters (Go + Mojolicious), which composes `CheckIcon` and uses the SolidJS props-object pattern:

  - **Sibling import survival (Go test harness).** The Go conformance harness strips each merged sibling type block's `import (...)`; it now re-adds standard-library imports a merged block still needs (today `"fmt"`, used by `CheckIcon`'s `fmt.Sprint(...)` `Record[key]` lookup) so the combined unit resolves the symbol. The harness also now emits only the child components a parent transitively references — a child _file_ exporting many components (`../icon`'s 30+ icons) no longer drags in dead components whose own codegen wouldn't compile (e.g. an icon's `strokePaths['chevron-down']` lowering to an invalid `{{.StrokePaths.Chevron-down}}`).
  - **Cross-component child rest-bag routing.** A child component attribute whose name isn't a declared child param and isn't a valid identifier (`<CheckIcon data-slot="checkbox-indicator" />`) now routes into the child's rest bag — Go's `Props map[string]any` field / Mojo's quoted `'data-slot' => ...` `render_child` arg — instead of an invalid hyphenated field (`Data-slot:`) or Perl bareword.
  - **Props-object inherited-attribute enumeration.** A component written as `function C(props: P)` only enumerates `P`'s own members; inherited `*HTMLAttributes` members it actually reads (`props.className`, `props.id`, `props.disabled`) are now enumerated as Input/Props fields (Go) / declared stash vars + `defined`-guarded attributes (Mojo), so a caller's `className` / `id` / `disabled` bind and unset optionals are omitted (Hono parity).
  - **Template-literal className memo + boolean memo SSR value.** The Go adapter computes a template-literal `classes` memo's SSR initial value by inlining module string consts (including `[…].join(' ')` consts) and resolving `props.className ?? ''`; a boolean ternary memo (`isChecked`) now renders its zero as `false` (not `0`). The `@barefootjs/jsx` `extractSsrDefaults` (Mojo's SSR seed) gains module-const seeding and `.join()` evaluation so the same `classes` memo resolves to a concrete string instead of empty.

  With these, `checkbox` is unskipped on both adapter conformance suites at byte parity with the Hono reference. `toggle` / `switch` share the inherited-attr fix but remain skipped (they carry an additional `Record[key]`-in-memo-className blocker).

- 52ec729: Bring the `switch` site/ui primitive to SSR conformance parity across the Go, Mojolicious, and Xslate template adapters.

  `switch` assembles its track/thumb classes in function-scope plain consts (`trackClasses`, `thumbClasses`) rather than a `Record`-indexed memo, so it needs no `Record` SSR lowering — only two gaps blocked cross-adapter parity:

  - **Function-scope const prop enumeration.** `augmentInheritedPropAccesses` (`@barefootjs/jsx`) previously scanned memos, signals, init statements, effects, and template attributes for inherited `props.X` reads, but not function-scope const initializers. The `props.className` read inside `const trackClasses = \`… ${props.className ?? ''}\``was therefore never enumerated, so the generated struct/stash had no field to bind a caller's`className`to. It now also scans non-module local consts (module consts can't reference the function-scoped`props`, so they're skipped).

  - **`[...].join(' ')` module-const inlining on the Perl adapters.** Module consts assembled as `const stateClasses = ['[&[data-state=…]]:…', …].join(' ')` were emitted as references (`$trackStateClasses`) to bindings that don't exist server-side. A new shared `evalStringArrayJoin` helper statically evaluates the join and inlines the flattened string byte-for-byte, matching the Hono reference and the Go adapter's existing private behaviour. Wired into the Mojolicious and Xslate `parsePureStringLiteral` module-const collectors.

  `switch` is unskipped on all three adapter conformance suites. Hono reference snapshots are unchanged.

- 0cb8081: Bring the `toggle` site/ui primitive to SSR conformance parity across the Go, Mojolicious, and Xslate template adapters.

  `toggle`'s `classes` is a block-bodied `createMemo` that indexes module-scope `Record<T, string>` maps by a memo-local key with a default: `const variant = props.variant ?? 'default'; … ${variantClasses[variant]} ${sizeClasses[size]} …`. Lowering it to an SSR value required three extensions:

  - **`parseRecordIndexAccess` (`@barefootjs/jsx`)** gains an optional key resolver so the index key can be a memo-local const (resolved to its underlying prop + `?? '<lit>'` default), not only a bare prop. The result now carries that `defaultKey`. The resolver takes precedence over the same-named prop, since only the local binding carries the fallback.

  - **Go adapter** template-literal memo path now handles block-bodied arrows (collecting leading `const X = props.Y ?? 'lit'` key bindings, then resolving the single returned template literal) and emits `recordConst[key]` as an inline `map[string]string{…}[fmt.Sprint(in.Field)]`. When the key has a `'default'` fallback, the map also maps the empty key `""` to that default entry's value, so an unset prop (Go zero value `""`) renders the default instead of an empty string — matching Hono's `props.X ?? 'default'` runtime evaluation. `inferMemoType` recognises a template-literal memo as `string` (so the class-string `/` in `ring-ring/50` no longer trips the arithmetic-int heuristic).

  - **`extractSsrDefaults` (`@barefootjs/jsx`)**, the Mojo / Xslate SSR stash seed, now statically evaluates block-bodied arrows (leading `const` declarations into a local scope, then the `return` expression) and indexes a resolved object / array with a resolved scalar key, so the seeded `classes` is a concrete string. The Xslate adapter consumes this through the same SSR-seed path as Mojo.

  Also adds an HTML character-reference canonicalisation to the shared `normalizeHTML` conformance helper: a literal `"` in an attribute value (the `[class*="size-"]` in `toggle`'s base classes) is escaped as the named `&quot;` by Hono but as the numeric `&#34;` by Go's `html/template`. Both decode to the same character, so the interchangeable numeric (decimal + hex) forms are now collapsed to one canonical named form on both sides of the comparison — adapter-neutral, same motivation as the existing boolean-attribute / void-element canonicalisation.

  `toggle` is unskipped on all three adapter conformance suites. Hono reference snapshots are unchanged.

  - @barefootjs/shared@0.9.0

## 0.8.0

### Patch Changes

- @barefootjs/shared@0.8.0

## 0.7.0

### Patch Changes

- 43cb708: Fix `applyRestAttrs` exclude list to key on consumed prop names instead of
  HTML attribute names. For components that destructure props and spread
  `...rest`, the generated exclude list now unions the destructured param
  names (the JS rest-exclusion set) with the statically-set attribute names.
  This prevents hydration from double-binding separately-wired event handlers
  (e.g. `onInput`/`onChange` firing twice) and from re-emitting consumed props
  (e.g. `error`, `describedBy`, `variant`, `size`) as raw DOM attributes.
- 677c614: Render the `Slot` component's runtime-chosen dynamic tag (`const Tag =
children.tag`) as a children passthrough in the Go template adapter
  instead of an impossible `{{template "Tag"}}` call, which Go's
  `html/template` rejected (`no such template "Tag"`) while escape-walking
  all registered templates. This lets components that use the `asChild` /
  `Slot` pattern (e.g. `Button`) be registered and rendered server-side on
  the Go adapter. A new additive `IRComponent.dynamicTag` flag marks the
  node; it is consumed only by the Go adapter (Hono/CSR/Mojo ignore it).
  Also fixes two latent Go-adapter divergences surfaced by this path. The
  `isValidElement(x)` element guard now lowers to a real server-side
  truthiness check (an element is renderable when there is markup to emit)
  instead of a bogus `.IsValidElement` field access; any other user-defined
  predicate call in a condition (e.g. `isAdmin(user)`), which a server-side
  template genuinely cannot evaluate, now refuses with a hard `BF102` error
  pointing to `/* @client */` rather than silently rendering a gated branch.
  And `Record<T,string>` case values in template-literal lookups are
  HTML-escaped to match the reference output.
  - @barefootjs/shared@0.7.0

## 0.6.1

### Patch Changes

- d4dc638: Fix silent missing hydration for a nested `.map()` of child components inside a **component-rooted** loop item (#1725). When a `.map()`'s item root was itself a child component (a passthrough wrapper like `SelectGroup`) whose JSX `children` contained a nested `.map()` of components (e.g. `SelectItem`), the parent init emitted `initChild()` only for the outer wrapper — never descending into its children to initialize the inner-loop component instances. They rendered from SSR but never hydrated (no error, just inert event handlers).

  The compiler now collects inner loops inside a child-component loop item and emits a document-order zip (`qsaChildScopes` + per-component cursor over the flattened `outer.forEach(o => inner.forEach(i => ...))` iteration). This addresses the inner components by their slot selector rather than element offsets, so it works whether the wrapper component's root is an element (`<div>{children}</div>`) or a fragment (`<>{children}</>`) — the latter emits no per-group wrapper element to index.

- 2d4edce: Lower `Array.prototype.flat(depth?)` to the template-language adapters (#1448 Tier C).

  The value-returning `.flat()` now compiles on both template adapters instead of refusing with BF101. The flatten depth is validated to a literal and normalised at parse time:

  - `arr.flat()` — flatten one level (the JS default)
  - `arr.flat(n)` — flatten `n` levels (a fractional literal truncates toward zero; a `0` / negative depth normalises to "no flatten" → shallow copy, matching JS)
  - `arr.flat(Infinity)` — flatten fully
  - a **non-literal** depth refuses with BF101 (it can't be resolved at template time) and keeps `/* @client */` as the escape hatch — `@client` is not suggested for this case since the remedy is a literal depth or pre-computing

  Non-array nested elements are preserved (JS only flattens nested arrays). This is the first half of the `.flat` / `.flatMap` Tier C row; the value-returning `.flatMap` stays deferred (the JSX-returning `.flatMap` already lowers as an `IRLoop`).

  - Parser: new `array-method` variant `flat` carrying a structured `FlatDepth` (`number | 'infinity'`); `flat` is removed from `UNSUPPORTED_METHODS`.
  - Emitter: new `flatMethod()` arm on `ParsedExprEmitter` — adding it makes every adapter implementor a TS compile error until handled (the same drift defence sort / reduce use).
  - Go: new `bf_flat` runtime helper (reflect-based recursive flatten; `-1` is the `Infinity` sentinel).
  - Mojo: new `bf->flat` helper (recursive ARRAY-ref flatten; same `-1` sentinel).

  Conformance fixtures (`array-flat`, `array-flat-depth`, `array-flat-infinity`) pin byte-equal output across Hono/CSR, Go, and Mojo.

- 8daf057: Lower value-returning `Array.prototype.flatMap(fn)` field projection to the template-language adapters (#1448 Tier C).

  The field-projection form of `.flatMap` now compiles on both template adapters instead of refusing with BF101. The callback is validated and extracted into a structured `FlatMapOp` at parse time (mirroring `.reduce` / `.sort`):

  - `arr.flatMap(i => i)` — self projection (equivalent to `.flat(1)`)
  - `arr.flatMap(i => i.field)` — flatten a per-item array field (the dominant real-world case, e.g. `items.flatMap(i => i.tags)`)
  - single-`return` block bodies unwrap to the returned expression

  The projected per-item value is flattened one level (`flatMap` = map + `flat(1)`); a non-array projection is kept as-is, matching JS. This composes as a loop base too — `items.flatMap(i => i.tags).map(t => <li>{t}</li>)` now lowers to a loop over the flattened array instead of refusing.

  Out-of-catalogue callbacks — array-literal / transform projections (`i => [i.a, i.b]`), deep field access (`i => i.a.b`), and the index/array callback params — stay refused with BF101 and keep `/* @client */` as the escape hatch. The JSX-returning `.flatMap` continues to lower as an `IRLoop` upstream (unchanged).

  - Parser: new `array-method` variant `flatMap` carrying a structured `FlatMapOp`; `flatMap` stays in `UNSUPPORTED_METHODS` so the degenerate / out-of-catalogue forms still refuse loudly.
  - Emitter: new `flatMapMethod()` arm on `ParsedExprEmitter` (drift defence, same as sort / reduce / flat).
  - Go: new `bf_flat_map` runtime helper (reflect-based projection + one-level flatten, reusing `getFieldValue` and `Flat`).
  - Mojo: new `bf->flat_map` helper (HASH-ref field projection + `flat(1)`).

  Conformance fixtures (`array-flatmap-field`, `array-flatmap-self`) pin byte-equal output across Hono/CSR, Go, and Mojo.

- 0a05dfc: Lower the array-literal (tuple) form of value-returning `Array.prototype.flatMap(fn)` to the template-language adapters (#1448 Tier C).

  Building on the field-projection form (#1734), the array-literal projection now compiles:

  - `arr.flatMap(i => [i.a, i.b])` — gather per-item fields into a flat list
  - `arr.flatMap(i => [i, i.tags])` — mixed self / field leaves

  Every array-literal element must be a `self` (`i`) or `field` (`i.field`) leaf. flatMap's one-level flatten removes only the array-literal wrapper, so each leaf is appended verbatim — an array-valued leaf is kept as a single element (not spread), matching JS `map(...).flat(1)`. A non-object element under a field leaf yields `undefined` / `nil`.

  Richer callbacks — elements with arithmetic / computed or deep access / calls / literals, the spread (`[...xs]`) form, and the 2-arg `flatMap(fn, thisArg)` form — stay refused with BF101 and keep `/* @client */` as the escape hatch.

  - Parser: `FlatMapOp.projection` gains a `tuple` variant (a list of `FlatMapLeaf`s); `extractFlatMapOpFromTS` classifies each array-literal element.
  - Go: new `bf_flat_map_tuple` runtime helper (variadic `(kind, name)` leaf specs).
  - Mojo: new `bf->flat_map_tuple` helper (one `[kind, key]` arrayref per leaf).

  Conformance fixture `array-flatmap-tuple` pins byte-equal output across Hono/CSR, Go, and Mojo. This completes the `.flat` / `.flatMap` Tier C row.

- 3529d0f: Give `.forEach()` a dedicated unsupported-method diagnostic and tighten the generic BF101 wording (#1448 Tier C).

  `.forEach()` returns `undefined`, so it is never a template-position lowering target — its only meaningful use is side effects inside event handlers / `createEffect` callbacks (client JS, which never reaches the adapter). The template-language adapters already refuse it in template position via the parser's `UNSUPPORTED_METHODS` gate (surfaced as BF101); this swaps the generic hint for a `forEach`-specific reason that explains the `undefined` return and points to `.map(...)` / `createEffect` instead.

  The generic BF101 reason for other unlowerable methods is also reworded to lead with the SSR-preserving fix and frame `/* @client */` as an escape hatch with its cost made explicit: `'<method>()' can't render on the server. Pre-compute the value, or add /* @client */ for client-only (no SSR).` These reasons are flagged `selfContained` on the `SupportResult`, so the Go-template adapter shows them as-is instead of appending its own "Options" block — which would have duplicated the remedies and, for `forEach`, contradicted the tailored message. Low-level reasons (operators, comparators, complex predicates) stay un-flagged, so the adapter still attaches its remediation options and users never lose actionable next steps.

  No behaviour change for the client-callback path: `.forEach()` inside event handlers / `createEffect` continues to pass straight through to the emitted runtime. A regression test pins both halves of the contract.

- 9420ef8: Lower `Array.prototype.reduceRight(fn, init)` to the template-language adapters (#1448 Tier C follow-up).

  `.reduceRight` reuses the `.reduce` arithmetic-fold catalogue (#1728) — same `ReduceOp` shapes (numeric sum / product over self or a field, string concatenation, single-`return` block bodies, literal init) — and threads a fold **direction** through to the runtime. The direction is only observable for string concatenation: a left-to-right concat of `[a, b, c]` is `abc`, while right-to-left is `cba`. Numeric sum / product are commutative, so the direction doesn't change them.

  - Parser: the existing reduce interception now also accepts `reduceRight`, preserving the method name on the `array-method` variant. Off-catalogue / no-init forms still refuse with BF101.
  - Emitter: `reduceMethod()` now receives the method name (mirroring `sortMethod()`), so adapters pick the direction.
  - Go: `bf_reduce` gains a trailing `"<direction>"` operand and folds right-to-left when it's `"right"`.
  - Mojo: `bf->reduce` takes a `direction => 'left' | 'right'` option and reverses the snapshot for `'right'`.

  Cross-adapter byte-equality (Hono/CSR, Go, Mojo) verified by a new `reduce-right-concat` conformance fixture (the concat case is the direction discriminator).

- b4a8df8: Lower `Array.prototype.reduce(fn, init)` arithmetic-fold catalogue to the template-language adapters (#1448 Tier C).

  The shapes that recur across the demo components (`playlist.reduce((s, t) => s + t.duration, 0)`, view-count / visitor sums, …) now compile on both template adapters. The accepted catalogue mirrors the `.sort` precedent (a finite, structured form rather than an arbitrary reducer body):

  - `arr.reduce((acc, x) => acc + x, 0)` — numeric sum over self
  - `arr.reduce((acc, x) => acc + x.field, 0)` — numeric sum over a struct field
  - `arr.reduce((acc, x) => acc * x.field, 1)` — numeric product
  - `arr.reduce((acc, x) => acc + x.field, '')` — string concatenation (string init flips `+` to concat)
  - single-`return` block bodies are unwrapped to the returned expression

  The accumulator must be the binary expression's left operand (`acc + x`, not `x + acc`), the per-item operand must be the item param or a single non-computed field access on it, and the init must be a number or string literal. Anything else (subtraction / division, deep field access, object-building reducers, 3- / 4-param forms, `.reduce(fn)` without an initial value) refuses with BF101 and keeps `/* @client */` as the escape hatch. `.reduceRight` stays refused entirely.

  - Parser: new `array-method` variant `reduce` with a structured `ReduceOp` (op / key / type / init) extracted at parse time; `reduce` stays in `UNSUPPORTED_METHODS` so the no-init fall-through still refuses loudly.
  - Emitter: new `reduceMethod()` arm on `ParsedExprEmitter` — adding it makes every adapter implementor a TS compile error until they handle it (the same drift defence sort uses).
  - Go: new `bf_reduce` runtime helper folding to float64 for numeric / Go string for concat.
  - Mojo: new `bf->reduce` helper folding via Perl numeric / string operators.

  Two narrow divergences from the JS / CSR path, both mirroring the `bf_sort` "auto" caveat: float stringification differs for inexact binary fractions (e.g. `0.1 + 0.2`), and numeric-_string_ keys fold numerically on the template adapters while JS `+` string-concatenates them. Genuine numbers — the common SSR case — agree across all three adapters.

  - @barefootjs/shared@0.6.1

## 0.6.0

### Patch Changes

- 35e5f73: Lower the Array / String methods at their full JS arity, instead of only a single fixed argument count (#1448).

  Previously each `array-method` lowering (`join`, `includes`, `at`, `concat`, `slice`, `reverse`, `toReversed`, `toLowerCase`, `toUpperCase`, `trim`, …) accepted exactly one argument shape; any other arity slipped past the parser and fell through to a generic emit that built with no diagnostic and only crashed at SSR render time. Now:

  - **Zero-arg defaults are supported**: `arr.join()` uses the default `,` separator, `arr.slice()` returns a full copy, `arr.at()` is `arr.at(0)`, and `arr.concat()` is a shallow copy — matching JS, no more refusal/crash.
  - **JS-ignored trailing arguments are accepted**: `str.trim(1)`, `arr.at(i, extra)`, `arr.slice(s, e, extra)`, `arr.reverse(extra)`, etc. lower the same as their base form (JS ignores the extras too).
  - **Genuinely-meaningful extra arguments that aren't lowered yet still refuse with BF101** — the `fromIndex` of `.includes` / `.indexOf` / `.lastIndexOf` and the variadic `.concat(a, b, …)` — because silently dropping them would make the SSR output _differ_ from the client (worse than a build error). The diagnostic names the specific unsupported form and does **not** push `/* @client */` (the wrong remedy for an arity issue, and it can't be applied in attribute/condition position anyway).

- b24a1e6: Fix dropped component props in CSR render. A parent passing a non-statically-inlinable value (e.g. `Array.from(...)` or an init-scope local) as a prop to a child component emitted `renderChild('Child', {})` — silently dropping the prop — so the child's template read it eagerly and threw (`Cannot read properties of undefined`). Such children now defer to a placeholder + `upsertChild` (`createComponent` with the complete getter props), mirroring the existing clientOnly-conditional / loop-placeholder paths. SSR adapters are unaffected.
- 9f6b711: Lower `String.prototype.padStart(target, pad?)` / `padEnd(target, pad?)` to the template-language adapters (#1448 Tier B).

  `value.padStart(5, '0')` / `value.padEnd(5, '.')` now compile to both template adapters, padding to the target width with the pad string (default a single space) repeated and truncated to fill. This completes the String Tier B set from #1448.

  - Parser: two new `array-method` variants `padStart` / `padEnd`, dropped from `UNSUPPORTED_METHODS`. Full JS arity: the no-argument form is `padStart(0)` → the receiver unchanged (JS coerces the missing target to 0), and a third+ argument is ignored. The adapter reads only target + padString.
  - Go: new `bf_pad_start` / `bf_pad_end` runtime helpers (shared `padTo`, rune-counted).
  - Mojo: new `bf->pad_start` / `bf->pad_end` helpers (shared `_pad`, character-counted).

  Length is measured in code points (Go runes / Perl chars) so the two adapters stay byte-equal; this differs from JS's UTF-16-unit `.length` only for astral-plane receivers, which are vanishingly rare in numeric / space padding. The target is truncated toward zero, and a receiver already at least `target` long (or an empty pad) is returned unchanged — all matching JS.

- bfac066: Lower `String.prototype.repeat(n)` to the template-language adapters (#1448 Tier B).

  `value.repeat(3)` now compiles to both template adapters (the receiver concatenated `n` times).

  - Parser: new `array-method` variant `repeat`, dropped from `UNSUPPORTED_METHODS`. Full JS arity: the no-argument form is `repeat(0)` → `""` (JS coerces the missing count to 0, not a `RangeError`), and a second+ argument is ignored.
  - Go: new `bf_repeat` runtime helper (`strings.Repeat`).
  - Mojo: new `bf->repeat` helper (Perl's `x` operator).

  JS throws `RangeError` for a negative count; both adapters instead clamp a count `<= 0` to the empty string so SSR templates degrade rather than crash the render, and truncate a fractional count toward zero (matching JS's `ToIntegerOrInfinity`). Go and Perl stay byte-equal.

- f6ab725: Lower the string-pattern form of `String.prototype.replace(pattern, replacement)` to the template-language adapters (#1448 Tier B).

  `value.replace('o', '0')` now compiles to both template adapters, replacing the **first** occurrence (JS string-pattern semantics — not `.replaceAll`).

  Full JS arity: a third+ argument is ignored (the adapter reads only the pattern + replacement). The one- and zero-argument forms are refused — JS coerces the missing replacement (and pattern) to the literal string `"undefined"`, a degenerate result (mirrors the `.includes()` / `.startsWith()` zero-arg refusal).

  - Parser: new `array-method` variant `replace`, dropped from `UNSUPPORTED_METHODS`. **Regex-pattern** `.replace(/…/, …)` stays refused with BF101 (the Perl `s///` vs Go `regexp.ReplaceAllString` flavour gap is the open design question), and `.replaceAll` stays refused entirely.
  - Go: new `bf_replace` runtime helper (`strings.Replace` with n=1).
  - Mojo: new `bf->replace` helper that splices via `index`/`substr` (not `s///`) so both the pattern and the replacement are literal.

  Known divergence (documented in `bf.go`, `BarefootJS.pm`): the replacement string is treated **literally** on both template adapters — special replacement patterns (`$&`, `$1`, …) are not interpreted. Go and Perl agree (byte-equal SSR output); this differs from the Hono/CSR JS path only for replacement strings containing `$`-patterns, which are rare in template position.

- a2c1810: Lower `String.prototype.split(sep)` to the template-language adapters (#1448 Tier B).

  `value.split(',')` now compiles to both template adapters instead of refusing with BF101. It's the first string method whose result is an _array_, so it composes with the existing array-method surface — `value.split(',').join('|')`, `value.split(',').map(...)`, `value.split(',').length`.

  - Parser: new `array-method` variant `split`; `split` drops out of `UNSUPPORTED_METHODS`.
  - Go: new `bf_split` runtime helper (wraps `strings.Split`, normalised to `[]any`).
  - Mojo: new `bf->split` helper that quotemetas the separator (literal-string match, not regex) and passes Perl's `split` a `-1` limit so trailing empty fields survive — keeping output byte-equal with Go and JS.

  Full JS arity: `.split()` (no separator) returns the whole string as a single element, `.split(sep)` splits on the literal separator, and `.split(sep, limit)` caps the number of pieces (matching JS — `limit` 0 → empty, negative / `>=` length → all); a third+ argument is ignored. The regex-separator form stays refused (a regex-literal argument parses as `unsupported` and propagates to BF101 — the per-adapter regex-flavour decision is tracked for `.replace`). Verified byte-equal across Hono/CSR, Go, and Mojo.

- 9cf0a27: Lower `String.prototype.startsWith(prefix)` / `endsWith(suffix)` to the template-language adapters (#1448 Tier B).

  `value.startsWith('a')` / `value.endsWith('z')` now compile to both template adapters instead of refusing with BF101. Both return a boolean, so they slot naturally into condition position (`value.startsWith(p) ? … : …`).

  Full JS arity: the optional `position` (`startsWith`) / `endPosition` (`endsWith`) second argument re-anchors the test, clamped to `[0, length]` so it never crashes — `"hello world".startsWith("world", 6)` and `"hello world".endsWith("hello", 5)` both lower. A third+ argument is ignored. The zero-arg form (`.startsWith()`) is refused: JS coerces the missing search to the literal string `"undefined"`, a degenerate result (mirrors the `.includes()` zero-arg refusal). Verified byte-equal across Hono/CSR, Go, and Mojo.

  - Parser: two new `array-method` variants `startsWith` / `endsWith`, dropped from `UNSUPPORTED_METHODS`.
  - Go: new `bf_starts_with` / `bf_ends_with` runtime helpers (`strings.HasPrefix` / `strings.HasSuffix`, with the optional clamped position).
  - Mojo: new `bf->starts_with` / `bf->ends_with` helpers doing a `substr`-anchored literal comparison (no regex metachar surprises), with the optional clamped position and empty-prefix/suffix + undef-receiver handling matching JS and Go.
  - @barefootjs/shared@0.6.0

## 0.5.3

### Patch Changes

- b7ffce1: Implement `dangerouslySetInnerHTML={{ __html }}` on the client. Previously the client codegen treated it as a generic reactive attribute, emitting a bogus `dangerouslySetInnerHTML="[object Object]"` and never setting `innerHTML`, so a `"use client"` component rendered nothing on the client (a silent SSR/CSR mismatch). The client now mirrors the SSR adapters: the `{ __html }` object is suppressed as an attribute, its value is emitted as the element's raw (unescaped) content in the template, and a reactive value also drives an `innerHTML` assignment in init. This is the intentional raw-HTML escape hatch — values are NOT escaped, by design.
- 2c1f3ad: Client-render templates now HTML-escape interpolated attribute values (via a new `escapeAttr` runtime helper) to match the SSR adapters' attribute escaping (`& " ' < >`). Previously a dynamic attribute value containing `"`, `<`, `>`, or `&` — e.g. UnoCSS arbitrary variants like `[class*="size-"]` or `has-[>svg]` — was concatenated raw into the client template string, which corrupts attribute parsing when the template is inserted via `innerHTML` and diverges from the server-rendered bytes. Escaping at interpolation time is the only correct layer (a post-assembly pass can't tell a delimiter `"` from a value `"`).
- 5231cc8: Client-render templates now HTML-escape interpolated **text content** (the `<!--bf:sN-->${expr}<!--/-->` slots) via a new `escapeText` runtime helper — the parallel of the #1692 attribute-value fix. A string child containing `<` / `&` (e.g. `{user.name}`) was previously concatenated raw into the template string, which diverges from the SSR-escaped bytes and is a markup-injection vector when the template is inserted via `innerHTML`. Only the text-marker slots are escaped; bare `${children}` passthrough and `renderChild(...)` output are pre-rendered HTML and are left untouched. Hono escapes text with the same set as attribute values (`& " ' < >`), so `escapeText` delegates to the same operation for byte-parity with the conformance layer.
- 0f0d880: Fix a loop wrapped in a transparent fragment losing its parent container's preceding siblings when computing the `children[idx]` hydration offset (#1699, follow-up to #1688/#1693). A fragment (`<>…</>`) renders no DOM element wrapper, so a `.map()` inside it is a direct sibling of the fragment's siblings in the nearest ancestor element — but `computeLoopSiblingOffsets` treated the fragment as its own container boundary and reset the preceding-sibling run, so elements before the fragment were dropped from the offset and the mapped items resolved against the wrong `children[idx]` (their nested child components stayed inert after hydration). The offset pre-pass now flattens transparent containers (fragment / provider / async) into the enclosing run, so `<Box><hr/><hr/><>{xs.map(...)}</></Box>` correctly offsets the items past both `<hr/>`s while fragment-internal siblings keep counting too.
- 72fdbe2: `bf build` no longer mangles string-literal contents when inlining a local module into a client component's chunk. The combine and specifier-normalisation passes are now AST-aware, so `import …` lines and `@barefootjs/client` text that merely appear _inside a string value_ (e.g. an inlined data module exporting a code snippet) are left untouched. This fixes a hydration break (`ReferenceError: hydrate is not defined`, where the component's real runtime import was relocated into the literal) and a string-corruption bug (`@barefootjs/client` rewritten to `./barefoot.js` inside snippet text).
- d32c45d: Fix mapped items in the second and later `static + .map()` groups staying inert after hydration inside a self-portaling container (#1693, follow-up to #1688). The `children[idx]` offset for a loop's nested child components only counted statically-sized preceding siblings, so siblings whose rendered element count is only known at runtime shifted the items and left them resolving against the wrong element (unhydrated):

  - a preceding `.map()` contributes `array.length` children — the original report's two-group shadcn `Select`;
  - a preceding `{cond && <el/>}` / `{cond ? <el/> : null}` conditional contributes 0 elements when its branch is absent (it renders only comment anchors), but was over-counted as a static `1`.

  The offset is now computed from the actual element count of each preceding sibling — a folded integer for statically-sized nodes, plus a runtime term (`(arr).length`, `(cond ? 1 : 0)`) for dynamic ones. Non-element siblings (bare text / expressions) correctly contribute 0 since `container.children` is element-only.

- Updated dependencies [d87144d]
  - @barefootjs/shared@0.5.3

## 0.5.2

### Patch Changes

- ad11fb8: Fix a nested child component being dropped during hydration when a static sibling element precedes a `.map()` inside a component (or fragment / provider / async) container (#1688). `computeLoopSiblingOffsets` only counted preceding DOM siblings under element parents, so a loop nested directly inside such a container got a silently-zero `siblingOffset`. The generated `container.children[__idx]` lookup for each item's nested child was then off by one, resolving the first item's child against the static sibling and dropping it. Sibling counting now runs for every container whose children render as a contiguous run of DOM siblings.
- 562d343: Bake typed and scalar signal array-literal initial values into the generated `NewXxxProps` SSR data context, so Go server-renders the initial loop items instead of an empty list (#1672). Untyped object arrays and non-literal initialisers continue to default to `nil`.

  `TypeDefinition` now carries structured `properties` (`PropertyInfo[]`) for object/interface types, so adapters can consume a type's field set without re-parsing its source text. The go-template adapter uses this to derive struct fields and bake object literals against the real field set.

- dff7704: Raise BF101 at build time for unsupported `String.prototype` methods on the template-language adapters (#1448 follow-up).

  Methods that have no SSR lowering — `split`, `startsWith`, `endsWith`, `replace`, `replaceAll`, `repeat`, `padStart`, `padEnd`, `charAt`, `charCodeAt`, `codePointAt`, `normalize`, `substring`, `substr`, `match`, `matchAll`, `search` — were previously absent from the `UNSUPPORTED_METHODS` gate, so `isSupported` reported them supported and the Go / Mojolicious adapters emitted an invalid raw method call (`{{.Name.StartsWith "a"}}` / `$name->{startsWith}('a')`) that produced no build diagnostic and only crashed at template-render time.

  They now surface BF101 with an actionable `/* @client */` suggestion (parity with the unsupported array methods), and the adapter degrades to a safe empty slot instead of emitting template that fails at render. The Mojo adapter routes these through the AST path so the shared `isSupported` gate fires rather than the regex pipeline mangling them. The `/* @client */` escape hatch continues to work for any of these expressions.

  - @barefootjs/shared@0.5.2

## 0.5.1

### Patch Changes

- 8742059: Fix two follow-up issues from the #1663 dynamic-dispatch work.

  `__bfText` could render both a stale element and fresh text in a conditional slot: that path re-resolves the anchor via `$t()` each run, which inserts a new text node before an element left by a previous Node-valued run. Writing a primitive now clears any remaining siblings up to the end marker, so switching JSX → text leaves only the text.

  The no-arg props default (`= {}`) is now asserted to the param's annotated type (`= {} as T`) in both the test and Hono adapters. `hasRequiredProps` treats a prop with a destructuring default as non-required, but the declared props type may still mark that field required, so a bare `= {}` failed `tsc` ("Property 'x' is missing in type '{}'..."). The destructuring defaults still supply the values at runtime.

- 9dcffdf: Compile JSX used as an object-literal arrow value and render dynamic dispatch (#1663).

  A `Record<K, () => JSX>` lookup map (`{ piconic: () => <BrandLogo/> }`) was never lowered: a module-level map had its const dropped from the emitted module (`ReferenceError` at SSR), and a function-local map leaked raw `<...>` into the client bundle (`SyntaxError: Unexpected token '<'`). The preprocessor now hoists arrow values in object-literal property assignments into synthesized components, the same lowering already applied to arrows in JSX-attribute position, so the lookup map survives as component references.

  Dynamic dispatch of such a map in child position (`<div>{themeLogo(props.id)}</div>`) now renders on the client: the dynamic-text effect routes through a new `__bfText` runtime helper that splices the live component element into the slot by identity instead of stringifying it to `"[object HTMLElement]"`. Adapters and `createComponent` default missing props to `{}` so a bare no-arg shim call (`LOGOS[id]()`) no longer crashes destructuring `undefined`.

- 5d49015: Per-item attribute reading an outer signal by index now becomes reactive inside `.map()` (#1673).

  A per-item attribute/style expression inside a keyed `.map()` only got a `createEffect` when it read the loop item accessor (`it.w`) or a directly-named signal/memo/prop. If it instead read the source array signal through a helper indexed by position — e.g. `style={`width:${widthAt(i)}%`}` where `const widthAt = (i) => items()[i].w` — the compiler emitted no reactive effect and the value froze at its server-rendered value after hydration. The identical binding on a top-level element updated correctly.

  `collectLoopChildReactiveAttrs` now applies the same Solid-style wrap-by-default AST-flag fallback (`callsReactiveGetters` / `hasFunctionCalls`) that the top-level attribute path (`decideWrapForAttr`, #940) already used. An opaque function call inside a per-item attribute is wrapped in a per-item `createEffect`, so it tracks whatever signals it reads at runtime and reflects current state after hydration — matching the equivalent top-level binding. The emitted effect resolves the loop index reference to the renderItem index variable, so the closure stays valid.

- 113a17c: Reactive whole-item conditionals in loops (#1665).

  `arr.map(t => cond(t) && <li/>)` (and `cond ? <li/> : null`, `expr || <li/>`,
  `expr ?? <li/>`) makes the conditional the entire loop item, so an item renders
  0-or-1 element per pass. Previously this either threw at hydration (the loop's
  children stayed empty and the whole `.map(...)` was emitted verbatim as
  reactive text — uncompiled inline JSX, undeclared module-level helpers) or, once
  compiled, crashed at runtime (`firstElementChild.cloneNode` on a null element)
  or froze at its server-rendered value.

  This is now fully reactive, with identical behaviour whether the array is a
  `const` or a `signal()`:

  - **Runtime** — new `mapArrayAnchored` tracks each item by an always-present
    `<!--bf-loop-i:KEY-->` anchor comment (not a root element, which the item may
    not have); content lives between the anchor and the next anchor / loop end and
    is derived from the live DOM range each pass. `insert()` accepts the anchor as
    its scope so a whole-item conditional toggles range-scoped to its own item.
  - **Compiler** — detect the whole-item conditional, hoist the key from the
    rendering branch, emit per-item anchors plus a `mapArrayAnchored` renderItem;
    static-array bodies route through the same path. Logical (`&&`/`||`/`??`) and
    ternary JSX-helper map bodies are inlined, and BF023 now requires a key on
    those bodies.
  - **SSR adapters** — Hono, Go, and Mojo emit the per-item `bf-loop-i:KEY` anchor
    so server-rendered lists hydrate. Hono also emits `data-key` on the
    conditional branch's loop-item root, matching Go / CSR.

  Both-branch-element ternaries (`cond ? <A/> : <B/>`) render exactly one element
  and keep their existing `mapArray` path.

- Updated dependencies [113a17c]
  - @barefootjs/shared@0.5.1

## 0.5.0

### Patch Changes

- 5cf7272: Emit `barefoot-importmap.html` for template-string adapters (#1644).

  Follow-up to #1639/#1641. The externals system writes `barefoot-externals.json`
  for every adapter, but the Go html/template and Mojolicious adapters had no
  equivalent of Hono's `BfImportMap` component, so a project configuring
  `externals` there had nowhere to inject the importmap + preloads.

  - `bf build` now emits a ready-to-include `barefoot-importmap.html` snippet
    (generated from the same manifest) alongside `barefoot-externals.json` for
    template-string adapters. Include it via `{{ template "barefoot-importmap.html" . }}`
    (Go) or `%= include 'barefoot-importmap'` (Mojolicious).
  - Add `TemplateAdapter.importMapInjection` (`'component' | 'html-snippet'`) so an
    adapter declares how it exposes the importmap. Hono is `'component'` (no
    snippet emitted); Go/Mojo are `'html-snippet'`.
  - New `renderImportMapHtml` + `ExternalsManifest` exports from `@barefootjs/jsx`
    (and a zero-dependency `@barefootjs/jsx/import-map` subpath) are the single
    source of truth for the snippet HTML. Hono's `BfImportMap` now delegates to it
    so the component and snippet paths cannot drift — the snippet inherits Hono's
    `crossorigin` modulepreload fix (#1648) and the `<`-escaped importmap JSON.
  - New cross-adapter `assertImportMapInjectionContract` in `@barefootjs/adapter-tests`
    fails if a new adapter ships without an importmap injection point, and now also
    asserts parity: the external must resolve _through_ the importmap and every
    `modulepreload` hint must carry `crossorigin`.

- cbed3cc: Fix duplicate `__compEl` declaration when a nested `.map()` returns multiple child components (#1664).

  An outer `.map()` whose callback returns a wrapping element containing a nested `.map()` that emits more than one child component compiled all of them into a single shared inner `forEach` body. The emitter declared `const __compEl` once per component in that scope, producing a duplicate `const` declaration that threw `SyntaxError: Identifier '__compEl' has already been declared` at hydration. Each binding is now uniquely suffixed (`__compEl0`, `__compEl1`, …) when multiple components share the inner-loop scope; the single-component case keeps the plain `__compEl` name.

- 909b17a: Make `tokenContainsIdent` regex-literal aware (#1370).

  `scanForIdentifiers` (behind `tokenContainsIdent`) was the last hand-rolled
  char-by-char string-state machine outside the shared `ts.createScanner`
  lexer. It tracked quotes, template literals, and comments by hand but was
  blind to regex literals, so a lone quote inside a regex (`/it's/`) flipped it
  into string state and swallowed real identifier references, and an identifier
  inside a regex body (`/className/`) was wrongly counted as a reference.

  It now delegates to the shared `iterateJsTokens` lexer, which recognises
  regex literals, nested template literals, and comments in one place. Prop
  dependency detection on synthesised expression strings is now correct for
  expressions containing regex literals. No change to adapter output for
  existing fixtures.

- d13dc5c: Widen `.sort()` / `.toSorted()` comparator lowering with multi-key, relational-ternary, and block-body shapes (#1448 Tier B follow-up).

  The comparator parser now builds a structured `SortComparator` as a `keys: SortKey[]` list and accepts three previously-refused shapes (each lowering to both template-language adapters + the Hono/CSR JS path):

  - **Multi-key (`||`-chain)** — `(a, b) => a.x - b.x || a.y.localeCompare(b.y)` splits into one comparison key per `||` operand, applied in priority order as tie-breaks. Emits one 4-string `bf_sort` group (Go) / one `keys` hash (Mojo) per key.
  - **Relational ternary** — `(a, b) => a.f > b.f ? 1 : -1`, the 3-way `a.f < b.f ? -1 : a.f > b.f ? 1 : 0`, and the leading-tie `a.f === b.f ? 0 : …` forms lower to a new `auto` compare type: numeric when both keys parse as numbers, else lexical. Both template runtimes share this rule so their output stays byte-equal (diverges from JS `<`/`>` only for numeric strings).
  - **Single-`return` block bodies** — `(a, b) => { return a.f - b.f }` (arrow form; the function-expression form already worked) unwrap to the returned comparator.

  Runtime: Go `bf_sort` is now variadic over 4-string key groups with an `auto` branch; Mojo `bf->sort` takes an ordered `keys` list with the same `auto` rule. Function-reference comparators (`sort(myCmp)`), multi-statement block bodies, and `localeCompare(b, locale, opts)` stay refused (BF021) — deferred follow-ups.

- 6326d07: Unify the importmap manifest type across the component and snippet paths.

  Both importmap injection paths now describe `barefoot-externals.json` with one
  type. `@barefootjs/jsx` exports a shared `ImportMapManifest` (the optional-field
  subset the renderer needs); `renderImportMapHtml` takes it, and the strict build
  output `ExternalsManifest` remains its all-required superset.

  **Breaking (`@barefootjs/hono`):** the `BarefootExternalsManifest` type export is
  removed. Type a `BfImportMap` `externals` prop with `ImportMapManifest` from
  `@barefootjs/jsx` instead (the runtime prop shape is unchanged, so importing the
  parsed `barefoot-externals.json` and passing it through still works).

  - @barefootjs/shared@0.5.0

## 0.4.0

### Patch Changes

- 2d817a0: Fix the client `hydrate` template lambda mishandling auto-deferred conditionals that read per-instance `createForm` state (`{field.error() && …}`). The module-scope template can't reproduce `createForm`, so it emitted `undefined.field(...)` (throws) or re-inlined a throwaway `createForm({...})`. It now emits empty `bf-cond-start`/`bf-cond-end` markers like SSR and lets `init`'s `insert()` populate the branch, fixing client-render (`createComponent`) of `@barefootjs/form` components.
  - @barefootjs/shared@0.4.0

## 0.3.0

### Minor Changes

- 0111b70: Add source locations/JSX previews to DOM bindings, `bf debug loops`, `bf debug why-update`, `bf debug summary` commands, and improved `bf debug fallbacks` output
- 210563a: Resolve event handler setters transitively through helper-function call chains. BREAKING: SetterRef.via and WhyUpdateSource.via are now string[] (the call chain) instead of string.

### Patch Changes

- 52a511d: Resolve event handler setters through arrow-function consts (not just function declarations) in setter analysis
- ea37bfc: Auto-defer reactive brand-package bindings (e.g. `@barefootjs/form` field accessors) referenced from template positions instead of raising BF061. `value={field.value()}`, `disabled={form.isSubmitting()}`, and `{field.error() && …}` now compile without a manual `/* @client */` on each binding.
- d64f94b: Add EventHandler wiring to TestNode: onClick, onInput, onChange, onSubmit shorthands and on() fallback
  - @barefootjs/shared@0.3.0

## 0.2.0

### Minor Changes

- 4e4d31a: Add `bf debug events` command for tracing event handler -> setter -> signal -> DOM update paths
- 89a6ad5: Add .entries()/.keys()/.values() iteration shapes (#1448 Tier B)

### Patch Changes

- bac95e6: Extract classifyDOMProp as single source of truth for DOM attribute vs JSX prop classification
- bff7df6: Fix reactive expressions inside conditional branches not updating when dependencies change
- 31ce089: Fix prop name substitution corrupting string literals in client JS (e.g. `"size-9"` → `"(_p.size ?? 'default')-9"`)
- Updated dependencies [2313724]
- Updated dependencies [bac95e6]
  - @barefootjs/shared@0.2.0
  - @barefootjs/client@0.2.0

## 0.1.3

### Patch Changes

- 91523ba: Add .findLast(p) / .findLastIndex(p) higher-order method lowering (#1448 Tier B). Go template adapter lowers via bf_find_last / bf_find_last_index runtime helpers (equality predicates) and range-based template blocks (complex predicates). Mojo adapter refuses with BF101 (matching existing find/findIndex gap).
- a5a466c: Compile props.X.map() to mapArray for reactive DOM reconciliation instead of static forEach (#1586). Direct prop array references in .map() expressions are now treated as potentially reactive, consistent with the compiler's existing "props are always reactive" design.
- a57e113: Unify inner-loop reactive-attribute emit through the centralised emitAttrUpdate helper (#1368). Fixes boolean-attr handling in nested loops (now uses DOM property assignment) and adds missing className/value special-case handling.
  - @barefootjs/client@0.1.3
  - @barefootjs/shared@0.1.3

## 0.1.2

### Patch Changes

- @barefootjs/client@0.1.2
- @barefootjs/shared@0.1.2

## 0.1.1

### Patch Changes

- c896b8b: Fix published packages: resolve workspace:\* and point exports to dist/
- Updated dependencies [c896b8b]
  - @barefootjs/client@0.1.1
  - @barefootjs/shared@0.1.1
