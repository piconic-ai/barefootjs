# @barefootjs/go-template

## 0.47.1

### Patch Changes

- 2d8a085: An untyped signal, memo or const that only starts with an array literal (`['sm', 'md'].includes(size()) ? 'a' : 'b'`, `['y', 'z'].length + 1`, `['a', 'b'].join('-') + '!'`) is typed by what it yields, not as an array. go-template rendered such a memo empty, and refused the signal form with BF101.
  
  For such a signal or memo the generated Go field changes from `[]interface{}` to `int`, `float64`, `string` or `bool`; update handwritten Go that sets or reads it.
- f6b1b9b: Keep `|| undefined` on a child component's prop. `<Input aria-invalid={err() || undefined} />` passed the child `false` (or `''` / `0`) instead of `undefined`, so a child that spreads its props rendered `aria-invalid="false"` on the server and the client. Intrinsic element attributes are unchanged. On Go, a prop that reads a loop row still reads the operand where the row constructor or a child's own default needs it. On Jinja, `children={x || undefined}` with a falsy `x` renders empty instead of raising `UndefinedError`.
- f027f79: Fix generated Go that failed `go build` when a signal or memo hands over an optional `string` / `number` / `boolean` prop with no default: a literal union (`'sm' | 'md'`, `1 | 2`) or local alias (`Size`) seed, an alias seed with `??` / `||`, a boolean memo, or an explicitly typed memo (`createMemo<string>(() => props.tone)`). The field is now `interface{}`, so an omitted prop renders nothing, as on Hono.
- c8798c9: An object a parent passes to a child component now reaches it. A child that types the prop as a named type (`user: User`), an array of objects or a nested object takes an object literal or a forwarded value without a Go compile error, an empty render or `BF101`. A field read off a prop typed `any`, `unknown`, `object` or `Record<…>` (`user.name`) renders the value instead of an empty string.
- 2aa6921: Using a field of a `find()` / `findLast()` result inside a larger expression, such as `items().find(t => t.done)?.title ?? '-'`, string concatenation, a method call, `!`, a ternary branch or an array element, now renders on the Go adapter. The template failed to parse.
- 0982a5f: A memo that filters or slices objects written as literals, in a module const or a signal (`createMemo(() => todos().filter(...))`), now renders its rows' fields. The constructor built those rows as maps keyed by the source names, which the template's field reads missed, so every row and its `data-key` rendered empty. This applies when each row lists exactly the row type's required string, number and boolean fields, in the type's order and spelled as their JSON names (`id`, not `ID`), and the component only reads those fields off each row in a plain loop (and the list's `.length`). Any other use of the rows, such as `Object.entries(row)`, spreading a row, a child component or another memo over them, leaves them as before.
- 3defc82: A memo ternary that tests a string or number signal, or a signal seeded by a passed-through prop (`createMemo(() => name() ? 'a' : 'b')`), now builds and takes the arm JavaScript takes. The generated Go put the value straight into `if`, which does not compile for anything but a `bool`.
- 5338623: A template literal used as an argument now renders on the Go adapter. A style value (`style={{ width: `${pct}%` }}`), a call argument (`Math.round(`${n}`)`, `JSON.stringify(`${n}px`)`), a `.toString()` / `.length` / index receiver, a `Record` lookup key and a loop-item key used to emit a `{{ }}` action inside another action, so the template failed to parse.
- 3fcc37e: Render a child component per `Object.values(o).map(...)` / `Object.keys(o).map(...)` row. The list was empty. As with `Object.entries`, the `New<Name>Props` constructor now builds the typed rows from the map when `o` is a prop read directly and the values the row reads are strings, numbers or booleans. Rows come in sorted key order, array-index keys first.
  
  Hand-written Go that appended these rows after the constructor now gets them twice; remove the append.
- 9c72dd6: An attribute written without a value (`<div data-active>`, `<p draggable>`) now renders `="true"` on every template adapter and in client-side rendering, as the Hono reference does. Names in the reference's boolean attribute set (`disabled`, `hidden`, …) still render as the name alone.
  
  This changes browser behaviour to match the reference: a bare `popover` or `alt` now gets the value `"true"`. Write `popover="auto"` or `alt=""` to keep the previous behaviour. Go still renders a bare `<script type>` by name.
- 5fb8567: `items.filter(p).entries().map(([k, v]) => …)` now renders `k` as the row's place among the kept elements on Go, Mojolicious and Xslate, not its index before filtering.
- e8985be: `items.filter(p).keys().map(k => …)` over element rows renders the positions in
  the filtered array: the predicate reads the element and `k` counts the kept
  rows. Template adapters listed every source row or the source positions, and the
  client runtime bound `k` to the element. On Go, `items.filter(p).map((x, i) => …)`
  over element rows also binds `i` to the position among the kept rows. Component
  rows, `.flatMap()` and a callback param named `_` are unchanged.
- 40ef5b7: Template adapters now report a compile error for a zero-argument `toLocaleString()` or other `toLocale*` call, instead of building a template that fails or renders nothing.
  
  This covers `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString`, `toLocaleLowerCase` and `toLocaleUpperCase` called with no arguments, unless a lowering plugin claims the call. Format the string in your backend and pass it in as a prop, or add `/* @client */`. The Hono adapter is unchanged, and `toLocaleDateString(locale, options)` on a `Date` prop compiles as before. A call inside a context provider getter (`value={{ f: () => … }}`) is also left as it was, because the server never calls it.
- 7caf76b: `Math.round` now matches JavaScript on the template adapters. Go rounded a negative half away from zero (`Math.round(-2.5)` rendered `-3`, now `-2`). Every runtime now rounds `0.49999999999999994` down and leaves odd integers above 2^52 unchanged, and the Perl, Ruby, Python, PHP, Java and Rust runtimes keep the sign of a zero result, so `1 / Math.round(-0.4)` renders `-Infinity`.
- e01801d: An attribute written as a ternary that omits it is now omitted when the value it takes is itself `undefined` or `null` (`href={on ? url : undefined}` with `url` absent, or a nested ternary), where the template adapters rendered `href=""`. On the Go template adapter, a `null` first arm (`href={on ? null : url}`) omits the attribute too.
- 2b1f828: A `.map()` over a copying array method of an array const (`LIST.slice(0, 2)`, `LIST.toReversed()`, `LIST.slice().reverse()`, `LIST.concat(MORE)`, `LIST.flat()`) rendered no rows on the template adapters and failed to execute on Go. These now render the rows. A source that cannot be folded at compile time behaves as before. Go still does not handle these chains when the loop callback takes an index parameter or is combined with `.filter()`, and does not fill the rows of a loop whose body is a child component.
- 17224ee: `.replace` and `.replaceAll` with a string pattern now expand `$` patterns in the replacement on the template adapters, as JavaScript and Hono do. `$$` becomes `$`, `$&` the match, `` $` `` the text before it and `$'` the text after it; `$1` and `$<name>` stay literal, since a string pattern has no captures.
  
  **Breaking.** These sequences were rendered literally before. To keep a literal `$` before `$`, `&`, a backquote or an apostrophe, write it as `$$` (`'$$&'` renders `$&`).
- 1e122c7: An object-valued `style` in a spread, and in the browser every `style` object, now applies the same property-name and string-value checks as Hono, leaving out the declarations those checks reject. The other declarations are written as before. This is parity with Hono, not a general guarantee for untrusted CSS values.
- e2d2dac: A number in a `style` object now gets `px` in the browser and on every template adapter, as it does on Hono, so `style={{ width: 3 }}` is `width:3px` instead of the invalid `width:3`.
  
  Custom properties (`--*`) and properties that take a plain number (`lineHeight`, `zIndex`, `opacity`, their vendor-prefixed spellings, and the others React treats as unitless) get no unit, and a string is written as it is. Zero is written `0px`, as Hono writes it. An object-valued `style` in a spread also renders as CSS on Pebble instead of `[object Object]`.
- 8d64b0a: Server-rendered `toFixed()` now shows the same digits as JavaScript. Some values just below a midpoint were rounded up (`(0.015).toFixed(2)` rendered "0.02", JavaScript says "0.01"), negative midpoints rounded the wrong way (`(-2.5).toFixed(0)` rendered "-2", not "-3"), and a negative value rounding to zero lost its sign.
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

### Patch Changes

- fdf45f7: A `.map()` callback that destructures `length` off a string or array row (`words.map(({ length }) => <li key={length}>{length}</li>)`) now renders each row's own length on the server, as Hono and the client do: a string's UTF-16 code-unit count, an array's element count.
  
  Before, it rendered empty on Blade, ERB, Jinja, MiniJinja, Mojolicious, Twig and Xslate, and failed the render on Go. Renamed (`{ length: n }`) and nested (`{ name: { length } }`) bindings are covered, and an object row with a `length` field of its own still reads that field. Recompile the templates to get the new output.
  
  The compiler has to know that the value is a string or an array, from its type. An `any` or nullable row, a character of a string (`([{ length }]) => …`), and an `Object.keys()`, `Object.entries()` or `.entries()` row print what they did before.
  
  On every template adapter but Go, a callback that destructures the row of `Object.values()`, `Object.entries()` (other than `([k, v]) => …`) or `.keys()` is now refused with BF104. The template it generated did not parse, or printed the value itself on Mojolicious. Name the row instead: `Object.values(o).map(v => <li>{v.name}</li>)`.
  
  Jinja: a destructured field named like a method of a Python dict (`({ items }) => …`) reads the field. It printed the method.
  
  Go, not covered: a component as the loop row itself (`words.map(({ length }) => <Count key={length} n={length} />)`, or with `n={w.length}`) still does not render. The generated constructor builds no rows for it, so the host has to supply them. When that component also has children, `key={length}` is refused with BF101. A component inside the row's element (`<li><Count n={length} /></li>`) renders.
  
  **Breaking.** `DestructureSpelling`, which a template adapter passes to `spellDestructureLocals`, has a new required member:
  
  - Upgrade `@barefootjs/jsx` and the adapter packages together. An older adapter with this compiler throws `spelling.length is not a function` on a loop that destructures `length`.
  - An adapter maintained outside this repository adds `length(parent)`: the spelling it already uses for a `.length` member read.
- 8aa8b86: An `entries()` row bound to one name (`pair => pair[0]`) now renders the `[key, value]` pair. Template adapters rendered only the value under that name, and `items.entries().map(pair => …)` dropped `.entries()` in the Hono and client output. In client rendering, such a row inside another loop or over a static array still binds the element, as before.
- 822e7f5: Print a literal `{` before an expression as written in a template-literal URL attribute: `` href={`/p{${id}}`} `` rendered `/p%7b…}`.
  
  The value after the brace is escaped as before. A brace with no literal text before it in the URL still prints escaped, and so does one that stands in a `style` or an event handler, or belongs to a conditional or nested template literal, because html/template decides from it how to escape what follows.
- 0a55b5d: A value in a template-literal attribute that also holds a ternary between string literals or a `Record` lookup now prints as it does in the same literal without it, and as Hono prints it. A number of seven digits or more no longer prints with an exponent (`/x/1.23456789e+09` is now `/x/1234567890`), and an absent optional value prints `undefined` instead of nothing. Event-handler attributes are unchanged.
- bd69401: Render branches in URL attributes, template literals in an omitting ternary, and attributes without a value.
  
  - A value after a ternary or a `Record` lookup with literal text in only some arms, in a URL attribute (`` href={`${on ? '/x' : ''}${a}`} ``), failed at render time with "appears in an ambiguous context within a URL". The rest of the attribute is now written into each arm, so the value is escaped as it is after the text of the arm taken.
  - A template literal in a ternary that omits the attribute (`` href={on ? `/p/${a}` : undefined} ``) compiled to a template Go cannot parse. It renders. In a URL, `style` or event-handler attribute, one that chooses between texts inside (`` `/p${more ? "?q=" : ""}${a}` ``, a `Record` lookup, a const holding one) is refused with BF101.
  - An attribute written without a value (`<p title data-x>`) renders `true` as the JSX reference does, unless it is a boolean attribute (`disabled`). It rendered the name alone. The `type` of a `<script>` still does.
- 3dcd6ae: Render a child component per `Object.entries(o).map(([k, v]) => <Item />)` row instead of an empty list. When `o` is a prop holding string, number or boolean values, `New<Name>Props` now builds the rows from the map: array-index keys first in numeric order, then the rest sorted. A rows field the caller fills still wins. The generated code calls the new `bf.MapEntries`, so update the Go runtime together with the adapter.
- a69c376: A number or a boolean in the template literal of a string event handler is now written as a JavaScript number or boolean, as Hono writes it: `` onclick={`f(${n})`} `` calls `f` with `42`, not with the string `"42"`, so a strict comparison with a number in `f` (`id === 42`) matches, and one with a string no longer does. This applies when every value of the literal is known from its type to be a number or a boolean, and none is joined to a name or a number beside it or follows a `-`. Any other handler renders as before, with every value quoted: one that also holds a string (`` `f(${n}, ${name})` ``) or an optional value, one whose number turns out to be `NaN` or infinite, and `` `select${n}()` ``. A value inside a string or a template literal of the handler keeps its text.
  
  Regenerated templates call a new runtime helper, `bf_handler_value`, so update the Go runtime module to the matching release together with them.
- 099c55b: Fix how a brace in a JavaScript template literal inside an event-handler attribute is emitted.
- 0ced0ff: Render element rows of `Object.entries/keys/values(o).map(...)` when `o` is a prop, or a field path under one, typed as a fixed-shape object (an object type, interface or alias), which the Go adapter holds as a struct. The loop failed at render with "range can't iterate over". Keys are the struct's JSON names, array-index keys first and the rest in field order, and members `omitempty` / `omitzero` drop are skipped. It uses a new `bf_struct_order` template function, so regenerated templates need the matching Go runtime. A struct whose JSON can't hold the authored keys (a key starting uppercase, `-`, one with a comma, or an optional member without `omitempty`), and a struct held by a signal, memo or loop row, still fail at render.
- cd27bb9: Order element rows over `Object.entries()`, `keys()` and `values()` as JS does: array-index keys (`"2"`, `"10"`) come first in numeric order. They were sorted as strings, so server rows did not match the client's on hydration. Templates now call the new `bf_js_order` function, so update the Go runtime together with the adapter.
- f96c582: Render the literal text of a `<script>` whose `type` is only known at render time (`type={maybe}`, `type={kind}`, a spread, a literal type before a spread) as written.
  
  html/template reads no type there and parses the text as JavaScript, so a data block such as `https://example.test/docs` or `it's` failed at render time with "ends in a non-text context", and a comment in the text was dropped. A `type={maybe}` with an optional prop failed on every Go release; `type={kind}` fails since the Go patch releases that read an empty type as JavaScript (1.25.10, 1.26.4 and 1.27 do; 1.25.6 and 1.26.2 do not).
  
  Literal text holding `{{`, and a dynamic `dangerouslySetInnerHTML`, were refused with BF101 on a `<script>` whose literal type stands before a spread. They now render too.
- ca9e596: Fix `Object.keys(o).map((k, i) => …)` rows rendering the value as `k` on Go, and leaving `k` unbound on Mojolicious. The first param is the key whatever params follow it. Mojolicious binds no position for the second one: a row whose template reads it keeps failing at render, as before.
  
  A position read through a row-body `const` (`const pos = i; return <li>{pos}</li>`) over a record's `Object.keys` / `Object.values` is now refused with `BF101` on template adapters instead of rendering the key, or nothing, as the position. Iterate without the position, or add `/* @client */`. Hono now renders it.
- 176515a: Treat the key of `Object.entries()` / `Object.keys()` as a string. Comparisons such as `k === 'x'` no longer compile to a constant false, `k + 1` concatenates, the Go adapter binds an `Object.keys()` callback param to the map key instead of the value, and the ERB adapter converts Symbol hash keys to strings. Array `.entries()` / `.keys()` positions stay numbers.
- fc9318e: The template adapters now render nothing for a boolean member of an object-typed prop, as Hono and the client do: `<p>{props.cfg.on}</p>` printed `true` (`1` on Mojolicious and Xslate).
  
  This covers a member read directly, behind `??` or `||`, in a ternary, through a const, signal or memo, and off a loop row. Two reads still print the boolean: an alias of a signal or memo getter (`const read = shown`), and, on Go, a memo such as `createMemo(() => props.cfg.off ?? 'none')` read through a const (`const via = shown()`) or behind another `??`.
  
  On Mojolicious and Xslate, a number member holding an infinity now prints `Infinity` / `-Infinity`, not `Inf` / `-Inf`.
  
  The compiler has to resolve the member's type. A value of a `Record<string, boolean>` or of an `any` prints as before, and so does a member of a utility type (`Readonly<Cfg>`, `Pick<Cfg, 'on'>`), an indexed access type (`Root['cfg']`) or a generic type (`Box<boolean>`).
- @barefootjs/shared@0.47.0

## 0.46.0

### Minor Changes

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
- 9be551c: Report BF101 when rendering would lose an assignment that a destructured prop default makes to an earlier binding.
- 6983a44: Render child props from component-local object and array literals that read signals or memos, including nested const references and object spreads. Report BF101 when the template cannot access a binding required to build the value. Allow Go type generation to consume serialized IR for client-only memos that read these literals.
- 37676b6: Allow a capitalized `Children` data prop to render both its computed destructuring default and its raw value in Go templates. The reserved JSX children field continues to report BF101 when its value can arrive after the constructor.
- 500c079: Fix Go template rendering when a signal uses a destructured `children` default and the component also reads the original `props.children`.
- 1b86875: Convert computed destructuring defaults to the destination Go type when they seed signals, preserving explicitly supplied empty strings, zeros, and false values.
- 1c6c553: Compute a memo from a signal's `??` / `||` fallback when the fallback is a function call or a const, instead of from the absent prop.
  
  `createSignal(props.value ?? fallback())` read through a memo, or captured by a `.map()` / `.filter()` callback in one, rendered `undefined`, an empty string, a wrong count or a wrong comparison with no diagnostic. A number fallback read that way failed the Go build.
- 31a6e80: Preserve the caller's prop value in Go templates when a signal is seeded by a same-name destructured binding with a computed default.
- 190d925: Report BF101 for server reads that require both the raw and defaulted values of a reserved Go prop field or seed a signal from its computed default binding. Parent-supplied children can arrive after the Go props constructor, so a constructor-derived value can be stale.
- 31f9d46: Preserve outer props captured by filter predicates in client templates and during hydration, allow repeatable calls to the shared evaluator's global built-ins, and report BF101 when a server template cannot evaluate a non-synchronous array callback.
- @barefootjs/shared@0.46.0

## 0.45.0

### Minor Changes

- f3d4daf: The Go adapter now settles every server-read signal, memo and child-prop seed: it either emits a constructor value that computes it or records BF101 at the declaration, instead of leaving a zero value the template then renders.
  
  Shapes the Go evaluator did not compute before (array filters and slices, `split`, `at`, nullish and conditional fallbacks over module values) are now computed at construction. Two shapes still have no Go form and are refused with a remedy: a `split` result read from a signal or memo (`go-constructor-nested-method`) and the same shape passed to a child prop (`go-constructor-child-prop`); mark the declaration `/* @client */` to render it after hydration. `@barefootjs/jsx` exports `walkServerReads` and lets an adapter tell the expression serializer which methods its evaluator supports.
  
  A child component's server-read inputs are now found however it reads them (destructured name, `props.x`, bracket, rest, default, pass-through), and a provider or default context value under a key such as `onDuty` is kept unless the member is a callback.
- d0991d9: Seed server-rendered signals and memos from their evaluated JavaScript values when the Go constructor has no lowering. Memos reading static numeric signal expressions now use the signal's rounded JavaScript value.

### Patch Changes

- a718382: Compute server-rendered signals and memos from visible module literal data and source-earlier memo dependencies.
- 3ae4190: The SSR seed plan now carries the refusal text and remedy of the legacy server-value passes, so one reporter decides and emits every plan-covered server-value refusal (BF101) with the same message, location and count as before. `refuseUninlinableSeedCalls` is gone; the other five passes keep only the checks no plan step can express (a declaration without a step, a template position), each with a header comment that says why. `@barefootjs/jsx` no longer exports the individual `refuse*` passes or `refusalOwner`; adapters call `refuseSettledSeeds` with a settlement recorder. No diagnostic changes.
  
  The serialized plan's `reason` values are unchanged.
- 8b7a6c4: Go: a dynamic `dangerouslySetInnerHTML` on a `<script>` or `<style>` now prints its value as written, so a JSON-LD script no longer renders as a quoted JavaScript string and a style no longer renders as `ZgotmplZ`.
  
  The value is printed through the new runtime helper `bf_raw_text`, typed for how html/template reads the element body. On such a script, and on one whose literal text holds a `{{`, a `type` computed at render time is written through the `bf_attr_name` action, so html/template reads the body as JavaScript on every Go release; a literal `{{` under a computed type now renders instead of being refused. A literal type holding a character outside ASCII is still refused with BF101; mark the value `/* @client */` to set it after hydration.
- e6ddab5: Report BF101 when a template adapter cannot lower a server-read derived seed, including seeds read in provider values. Preserve successful seed assignments for client-only reads. Evaluate callback methods on proven empty arrays without running their callbacks.
- 6a903d8: Template adapter code that previously compiled with a silent fallback seed now fails with BF101 at the declaration when the server reads a value the seed plan cannot compute. Compute the value in the backend and pass it as a prop, or defer the reads with `/* @client */` when no child prop reads the value.
- bf33c11: Seed server-rendered signals and memos from proven static values, including comparisons, numeric Math calls and constant array mappings.
- 531d340: Go: an optional or conditional `type` on a `<script>` now renders on Go 1.25 too.
  
  On Go 1.25, `html/template` failed at render time with "`{{if}}` branches end in different contexts" for `<script type={kind}>`, `type={on ? 'module' : undefined}` and a literal `type` that a spread can override. The attribute name is now written through `bf_attr_name`, so every branch ends in the same script context on every Go version.
- e94954d: Record how each adapter settles the server-read plan steps; no output change.
- dc8bb32: Update the exported conformance metadata to record BF101 refusals for server-read seeds.
- 83fd96a: Each template adapter's published conformance pins and render divergences now cover the server-value matrix: which shapes of a value the server reads (a signal seed, memo body, component const, module const or child prop) it refuses with BF101, and which it renders wrongly without a diagnostic.
- 08a79b6: Declare which server-value shape witnesses each template adapter refuses or renders differently from the reference.
- 7f0e60a: The SSR seed plan no longer has an `opaque` step kind: every step is `env-reader`, `derived`, `static`, `unread` or `refuse` (with a reason), the plan is JSON-serializable (an `env-reader` step's `reader.methods` is now an array), and `IRMetadata.serverValueShadow` is gone. Adapter output and compile diagnostics are unchanged; custom adapters that switch over `SsrSeedStep` must handle the new kinds.
- @barefootjs/shared@0.45.0

## 0.44.0

### Minor Changes

- 376856a: Remove the `raw` field from the exported `ParsedExpr` object-literal variant, and change `ParsedExprEmitter.objectLiteral(properties, raw, emit)` to `objectLiteral(object, emit)`. The `raw` copy of the source was never updated when a rewrite changed the literal's properties, so what it printed could differ from the tree. Print the current properties with `stringifyParsedExpr(object)` instead.
  
  **Breaking.** An adapter or emitter of your own that implements `objectLiteral`, or reads `raw` from an object-literal node, must take the node and read `object.properties`. The nine bundled template adapters changed with it, so their published manifests now require `@barefootjs/jsx` of the same release or later (`>=` their own version, written when the package is packed): upgrade `@barefootjs/jsx` and the adapter together, and a package manager reports an adapter installed next to an older compiler, which would call its emitter with the old arguments.

### Patch Changes

- @barefootjs/shared@0.44.0

## 0.43.0

### Minor Changes

- e3dce53: Go: scope ids are derived from where each instance renders (`spec/scope-ids.md`), so the same page renders the same ids on every request and equal to the Hono reference's. The Go runtime ports the contract (`runtime/scope_id.go`: FNV-1a, the call and row paths, the unit tags and the occurrence rule), held to `packages/adapter-tests/vectors/scope-ids.json`, and `Renderer.Render`, `RenderFragment` and `Island` assign every id of a component tree when a render begins. No `randomID` or random suffix remains in the runtime or in generated code.
  
  A component written in a `<Region>` or a `data-bf-permanent` node whose host is outside it is now an independent root, as on Hono: no `bf-h` / `bf-m`, a root marker and a `bf-p` of its own, and a `bf-call` naming the slot its host would have given it. A signal, a memo or a value read from one passed to such a root is refused at render time with the compiler's words (BF121 where the compiler can prove the crossing; the render refuses the rest, because only the callee knows which unit it opens). A component without the directive in a loop row takes the loop's slot scope, and a row whose key is the empty string keeps `data-key=""`.
  
  **Breaking (public Go signatures).** No scope id is an input any more, so a host can neither name nor pin one:
  
  - The generated `<Name>Input` has no `ScopeID` and no `BfParent` field. Delete `ScopeID: ...` from literals and `row.BfParent = ...` / `row.ScopeID = ""` from route handlers; the render assigns the host link from the slot a row records (`BfMount`). `ScopeID` on a Props value is written by the render, not read from you.
  - `Renderer.RenderFragment(opts, scripts, portals)` is now `RenderFragment(opts, islands)`: pass one `*bf.Islands` (`bf.NewIslands()`) for the whole response. Its scope set is what tells two islands of one name apart.
  - The generated `BfDataKey` field is a `*string` (`bf.RowKey(v)`), not a `string`, so that an empty key is a key (a nil pointer is no key). `bf_row_scope` takes the row path (`bf_row`) and returns an error.
  - `Render`, `RenderFragment` and `Island` render a copy of the props they are given (the component Props, and the slices and maps they hold; application data a component only reads stays shared), so the caller's value is never written to and one Props value can be placed twice. Read ids from the rendered HTML, not from your props.
  - Generated Props gain `BfSlot`, `BfUnit`, `BfUnsendable`, `BfCall`, `BfRow` and `Scopes` (`json:"-"`). An app that executes a component template directly, without a `Renderer`, calls `bf.AssignScopes(&props, bf.NewScopeSet())` after building the props and before `bf.PropagatePortals`.
  
  Upgrade the Go runtime (`github.com/barefootjs/runtime/bf`) together with the compiler, and regenerate the components file.
  
  Limits of a Go render, which has no per-request unit context: a unit is read from what the compiler sees in the source (the region or literal permanent key around a call, and the unit a component's own root opens). A callee of another build that opens a unit, a permanent key computed at render and an async streaming boundary (`bfAsyncBoundary` renders in its own set) are not tracked.
- 8e95f5e: Go: a component without `"use client"` no longer sends its props to the browser, as on Hono. Its template emits no `bf-p` and no `bf-r`, no client JS is built for it, and each `"use client"` component it renders is a hydration root of its own that carries only the props passed to it.
  
  **Breaking.** A server component can no longer contain a function prop to a client component (`BF004`), an event handler or `ref` (`BF005`), a `/* @client */` expression (`BF006`) or a `Context.Provider` (`BF007`). Each error names the fix; adding `"use client"` to the file fixes all four.
  
  Upgrade the Go runtime (`github.com/barefootjs/runtime/bf`) together with the compiler, and regenerate the components file: compiled templates now call `bfServerHostAttrs`, `bfServerScopeComment` and `bf_from_server`, and the Props struct of a server component declares `BfNoHost`. `Renderer.Render`, `RenderFragment` and `Island` settle what those read. An app that executes a component template directly, without a `Renderer`, calls `bf.PropagateServer(&props, scripts)` first, as it calls `bf.PropagatePortals`.
  
  `bf_with_props` now also records the overridden field in the copy's hydration payload, so a client component rendered per row by a server component serializes the row's value.

### Patch Changes

- 9e06d2d: A loop-row component that hands a per-row prop to a component in its own template now renders that component with the row's value. `items.map(item => <Row key={item.id} n={item.n}><b>{item.label}</b></Row>)`, where `Row` renders `<RowCounter initial={n} />`, used to render every row's `RowCounter` with the zero value: the row's `n` was patched onto the already-built `RowProps`, after its constructor had built `RowCounter`'s props. The same held for a component inside an element row (`<li><Row n={item.n} /></li>`). Such a row component now has its constructor re-run per row (`bf_reprops`). A row component that can't be rebuilt (it collects a rest object, for example) is refused with `BF101` in place of the silently wrong render; mark the loop `/* @client */` to render it in the browser.
  
  Whether a component can be rebuilt per row no longer depends on the order a build compiles its files in, or on a same-file component being declared before the one that renders it. A cross-file component in an element row that seeds a signal from a per-row prop was refused with `BF101` for that reason alone.
  
  A row component whose destructure default reads a prop set per row (`function Row({ n, second = n })` rendered as `<Row n={item.n} />`) now computes the default from the row's `n`; it used to keep the value computed from the zero `n`. A rebuilt row component keeps a prop its caller left out as left out, so its default is computed again.
  
  Dynamic JSX passed to a prop that another prop's destructure default reads (`function Row({ header, fallback = header })` rendered as `<Row header={<i>{n}</i>} />`) is refused with `BF101`: the default is computed before the JSX is delivered, and `fallback` used to render empty. Passing `fallback` itself compiles as before.
- 96a0c29: Test harness only, no runtime behavior change: each adapter's `test-render` gains an island renderer for the shared island conformance suite in `@barefootjs/adapter-tests`. The renderer calls the runtime's `island(name, props)` from a host the test owns, against a project laid out the way `vite build` writes it. The Rust `bf-render` binary and the Pebble runtime jar's `Main` gain an island mode for that renderer; their existing single-render mode is unchanged.
- 1af19c3: Declare a known payload difference: when a component without `"use client"` passes several JSX children to a `"use client"` component, the template adapters leave `children` out of its `bf-p`, where Hono writes each JSX value as `null`. Recorded as the limitation `jsx-children-dropped-from-client-payload`; rendered markup is unchanged.
- 8459ecd: Write a non-finite number prop as `null` in the hydration payload on every runtime.
  
  The payload (`bf-p`, and the JSON of a fragment root's `<!--bf-scope:…-->` comment) is `JSON.stringify` of the props on the Hono reference, where `NaN`, `Infinity` and `-Infinity` are `null` at any depth.
  
  - **Perl** (Mojolicious, Text::Xslate): the number went to the host's encoder as it was. `Mojo::JSON` wrote it as a string in Perl's own spelling (`"Inf"`, `"NaN"`), so the client hydrated with a string where the server printed a number, and `JSON::PP` wrote a bare `Inf` / `NaN`, which is not JSON, so the payload did not parse.
  - **Ruby** (ERB): `JSON.generate` raised on the float, which aborted the render.
  - **Go**: a non-finite float in a struct-typed prop (`range: { min: number; max: number }`) failed the render with `json: unsupported value: +Inf`, for a server-only component too. Top-level props, slices and maps already wrote `null`. The `JSON.stringify` helper takes the same encoding. A struct with an embedded field is not rebuilt and still reports the float.
  - **Go**: a value of a recursive container type (`type Tree []Tree`, or `type A []B` with `type B []A`) overflowed the stack in `JSON` and the hydration payload, an empty one included. It is now written as the encoder writes it.
  - **Python** (Jinja): the default encoder already wrote `null`; a host's own `json_encoder` now never receives the float.
  
  A string that spells such a number (`'Infinity'`, `'nan'`) stays a string. The server HTML still prints the number as JS does (`Infinity`, `-Infinity`, `NaN`).
- 9437052: Test declarations only, no runtime behavior change: the shared scope-id suite in `@barefootjs/adapter-tests` holds every adapter to the Hono reference's scope ids. The Hono `test-render` gains a `calls` option that renders several sibling roots of one component in one response. Each template adapter's `renderDivergences` also names the new corpus fixtures it renders differently from the reference.
- Updated dependencies [8438ca4]
- Updated dependencies [07f6ae9]
- Updated dependencies [48e38bc]
- Updated dependencies [c01c807]
- Updated dependencies [1123ef1]
- Updated dependencies [a993335]
  - @barefootjs/shared@0.43.0

## 0.42.0

### Minor Changes

- 93ccd4c: Add `island(name, props)` to the Perl runtime: render a compiled component as a self-contained island inside a template the host app already renders (partial adoption). Each call assigns a fresh scope id, records the props for `bf-p`, seeds the component's `ssrDefaults` from the build manifest, and shares the request's script / preload / portal collectors, so one `scripts` in the layout emits each asset once. It returns the engine's raw-HTML value, so `<%= bf->island('LikeButton', id => 1) %>` (Mojolicious) and `<: $bf.island('LikeButton', { id => 1 }) :>` (Kolon) work from a host template with no app-side helper. `Mojolicious::Plugin::BarefootJS` supplies the manifest to the `bf` helper; an Xslate/PSGI host passes `manifest => $hashref` to `BarefootJS->new`.
  
  The Ruby (`BarefootJS::Context#island`, returning an `html_safe?` string so a Rails view emits it as-is) and Python (`BarefootJS.island`, returning `Markup`) runtimes gain the same operation; pass the parsed manifest as `Context.new(backend, manifest: ...)` / `BarefootJS(None, {"backend": ..., "manifest": ...})`.
  
  The PHP runtime (`BarefootJS::island`) returns Twig `Markup` / Blade `HtmlString`; pass the decoded manifest as `new BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest])`. The first island promotes the page's script / preload / portal collectors to `ArrayObject`, so they are shared by reference without the host seeding them.
  
  The Go runtime gains `bf.Islands` (`NewIslands`, `ScriptTags`, `PortalTags`), `Renderer.Island(name, props, islands)` and a `bf_island` function in `TemplateFuncMap(root)`: `{{bf_island "LikeButton" .Like $.Islands}}` renders a copy of the component's Props (built with its generated constructor, which seeds defaults and the `bf-p` payload) as its own hydration root into the request's shared collectors.
  
  The Rust runtime gains `bf.island(name, props)` as a template method: give the request's `RenderSession` the manifest with `session.set_manifest(Arc<JsValue>)` (and optionally `set_request_query`), and the island renders into the session's shared collectors.
  
  The Java runtime gains `Bf.island(name[, props])`, returning a Pebble `SafeString`: `{{ bf.island('LikeButton', {'id': 1}) }}` renders the component as its own hydration root through `Bf.newRoot`, sharing the page's collectors, with `ssrDefaults` from the manifest passed to `new Bf(scopeId, engine, manifest)`.
  
  In every runtime that resolves islands against the build manifest, the first island of a request registers every component the manifest lists as a child renderer (each export's own `components` row: template and `ssrDefaults`), so an island whose template calls `render_child` for a component from its own source file (`ToggleItem` in `Toggle.tsx`) or one imported from another file renders without hand-registering it. A renderer the request already holds under that name is kept. Rust's `register_components_from_manifest` and Java's `ManifestLoader.loadFromBuildManifest` now read the row named after each entry instead of the file's first export, and Java's `ChildMeta` carries the build's template path (`ui/button/Button`), so `island` and `render_child` load the file Vite wrote rather than a snake_case alias. Ruby accepts a manifest parsed without `symbolize_names`.
  
  Go's `Island` renders a deep copy of the props under a fresh scope id on every call and re-identifies every instance in it: ids the generated constructor derived from an ancestor follow it, ids it minted on its own (loop rows) are minted again, so one Props value rendered twice gives two hydration roots that share no scope id. A manifest-registered child without a slot id is scoped by its export name (`Chip_<suffix>`), not its template path, so the client hydrates it.

### Patch Changes

- 8fc0ee0: A const initialized by an immediately invoked zero-param arrow whose expression body gives the same value each time, writes nothing, holds no function and reads no binding it resolves to that is a `let` or `var`, and no name whose spelling the file writes anywhere, a prop included (writes are matched by spelling on purpose, a sound over-approximation: a write to another binding of the name, in a `switch` case or a computed key for one, also keeps the call and is refused rather than misattributed; a const or an unwritten prop named like an unrelated `let` is fine; a key or member name `arguments` reads nothing) (`const B = (() => ({ k: V }))()`, also nested, or under parentheses, `as`, `satisfies`, `!` or `<T>` at the callee or the result, module or component scope) now holds that body for every consumer, as `const B = { k: V }` does. Its reads render on the template adapters as they do on Hono, and on a client mount, where a template adapter rendered them empty before (also when the arrow read no other module const) and a client mount rendered a component const of that shape empty. A const whose initializer calls a function literal in place in any other form, at any depth (a block body, an argument, a body that constructs, samples or writes, a body returning a function, a call under an operator, in a conditional, a template literal, an array or object literal, an array iteration callback or the default of its parameter, or any such call in a `let`), is now refused with BF101 on the template adapters when the server render reads it, where its reads rendered empty or failed the render; `/* @client */` defers a markup read. `ConstantInfo.callsFunctionLiteral` marks such a const. The applied-arrow decision the client template uses moved to `applied-arrow.ts`; it no longer accepts a body that builds JSX, writes, or reads `this`, `arguments`, `super` or `new.target`, nor an optional call.
- b778fe0: On go-template, a component called without children now reads `props.children` as `undefined`, as Hono does: `props.children === undefined` and a signal seeded from it take the fallback branch, directly, through a destructured `children` binding and when a parent forwards `children={props.children}` from a call without children. The generated constructor reads an `interface{}` Children Input field through the new runtime helper `bf.ChildrenIn`, which reads a field the Input leaves out as `bf.Undefined`; a parent writes an explicit children value through the new `bf.PassChildren`, so `children={null}` still reads as `null`. A Go host that builds a component's Input without `Children` therefore passes no children, where it passed `null` before. A concrete Children field (a required `children: string`) is unchanged.
  
  A signal seeded `<prop> ?? <fallback>` over a prop declared `unknown` or `any` (`createSignal(props.children ?? 'missing')`, or the same seed over a destructured binding of the prop, in the parameter or in a body destructure of the props object such as `const { children } = props`) is now typed `unknown` by Phase 1 instead of the fallback's type, so go-template holds whatever the caller passes, markup children or a number, instead of panicking at render with `interface conversion: interface {} is template.HTML, not string` (or `bf.OptOf: a int cannot be a string`). A prop with a concrete type and an explicit type argument keep the type they had.
- 1f9eb61: On go-template, a props member whose type is an inline intersection (`props: { data: A & B }`) now gets a generated struct with the merged members of every constituent, so its member reads (`props.data.label`, `props.data.at.getUTCFullYear()`) render the values instead of an empty string. Before, the member was an `interface{}` field holding the source-keyed map, which a capitalised member read could not find. The member may sit on an inline props type, a props interface, a destructured parameter, a named object type or an array element, and may be optional. An intersection whose properties are not its whole key set (a constituent with an index signature or a method, a mapped type, a generic, a `Record`, `any`, a constituent declared elsewhere) or whose members cannot be reconciled keeps the `interface{}` field as before; on a `props` object its member reads now go through `bf_get`, so both a declared key and a key no property declares (`props.data['extra']`) read. A whole value passed into a child's generated struct field (`<Show data={props.data} />`) is converted with `bf.Coerce`, so a prop typed by an inline object type or intersection can be forwarded to a child that declares its own. Phase 1 records `openMembers` on an object type literal and a type definition that declares a non-property member or type parameters. A destructured member typed as an intersection of same-file object types now carries that intersection as its `ParamInfo.type`, as the `props`-object form does. The new `inlineIntersectionMembers` export returns the merged members.
- 94a93c2: On go-template, a component that receives JSX children (or a JSX-valued prop) the server renders at template execute time and forwards them into a prop of a nested component, which seeds a signal or a memo from that prop (`<Kid seed={props.children} />` with `createSignal(props.seed ?? 'none')` in `Kid`), is now refused with BF101 at the call that passes the children, instead of silently computing the nested state as if the children were absent (`none` where Hono renders the children). The refusal follows the value through a body const, a destructured binding, a `??` fallback and further components it is forwarded into. Calls whose children reach the constructor (static text or markup, no children, a static JSX prop) compile as before.
- c97e919: On go-template, a destructured prop typed as a record (`bag: Record<string, string>`, `Record<string, unknown>`, optional or not) or as a closed object type (an inline object type, a named type, an inline intersection of same-file object types) spread onto an element (`{...bag}`) now renders the bag's entries. Before, the generated Go did not compile (`cannot use in.Bag (interface{}) as map[string]any`). The bag is read through `bf.Omit`, which copies a map's keys and a struct's members under their JS names, skips an absent optional member, and reads an omitted prop as an empty bag. A prop typed as an object type with an index signature (`{ title: string; [key: string]: string }`), whose generated struct cannot hold an undeclared key, is now refused with BF101 instead of emitting Go that does not compile.
  
  The Go runtime's `SpreadAttrs` (`bf_spread_attrs`) now drops a bag key whose attribute name is not one name to the HTML parser (empty, or holding whitespace, a quote, `<`, `>`, `/` or `=`), as the JS `spreadAttrs` and the Hono reference do, in both the `true` and the string branch, so a caller-supplied key such as `x onmouseover=alert(1)` cannot add an attribute. Every element spread on go-template renders through it.
- 0ec7c84: A signal seed, memo body or component const the server render reads, and a child prop value, that applies an operator no template lowers (`typeof x`, `a ** b`, `~a`, a bitwise or shift operator, `in`, `instanceof`) is now refused with BF101 on every template adapter. Before, it rendered empty (`null`, `undefined` or `0` on some adapters) where Hono renders the computed value, with no diagnostic; a child prop passed such an operator in place was already refused everywhere except Go. The operator may sit directly in the declaration, in a callback it runs (`items.filter(t => typeof t === 'string')`), in a memo another read reaches, in a block-bodied memo whose single statement returns it (`() => { return typeof props.x }`), or in a member of an object literal a memo returns (`() => ({ kind: typeof props.x })`). A component const object literal is refused only when a read reaches the member that applies the operator: `{o.n}` beside `kind: typeof props.x` still renders as before. A block-bodied memo with more statements is not refused yet. `/* @client */` on the read defers it to the client, except for a value a child prop reads, which renders on the server whatever directive the prop carries. An operator in a function that is stored and never called is not refused.
- be683ba: Pin the go-template render divergence for an open rest spread onto a child component (`component-open-rest-key-override`) under the existing `open-rest-spread-onto-child-component` limitation. No generated output changes; the new conformance fixtures guard that component-prop spreads keep "last write wins, once" and that a lowercase `crossorigin` literal beside an open bag is kept.
- Updated dependencies [0263c60]
  - @barefootjs/shared@0.42.0

## 0.41.4

### Patch Changes

- 3876b51: A memo or signal over a component-scope array const (`const local = ['y', 'z']; createMemo(() => local.length)`) now renders the value JS computes on every template adapter, instead of an empty value or `0`. A derived seed whose value the static evaluator cannot resolve is no longer treated as constant, so the template computes it; the evaluator reads `.length` of a resolved array or string; and a component-scope array const that holds a prop-derived element (`[items.length, tag]`) is inlined where a template reads it. A read of an array const that spreads an element (`[...b, 'z']`) is refused with BF101 instead of reading an unbound name.
- 2b1fe89: A binding that a top-level statement in the component body writes after its declaration (`local.push('z')`, a reassignment in a loop, a property write, a write in a callback the statement runs in place such as `xs.forEach(x => out.push(x))`) is now refused with BF101 where the compiled output read it as it was declared while JS reads the written value. Before, the server render showed the value from before the statement (`{local.length}` rendered `1` where JS renders `2`), and a memo, signal seed or constant declared after the statement was computed too early on the client as well. Two reads are refused: a read by the component's own markup (directly, through a function it calls, or through a memo, signal seed or constant declared after the statement), which `/* @client */` defers to the client, and, in a `'use client'` component, a memo, signal seed or constant declared after the statement. Give the binding its final value where it is declared instead. A memo, signal seed or constant declared before the statement (a primitive or a shallow copy taken from the binding), a constant declared after it that only captures the binding in functions it creates or stores, a read of another `props` member than the one written, a value handed to a child component as a prop, a read in an event handler or effect, and a write inside a callback that runs later compile as before. Such an in-place callback write now also keeps the written constant from being inlined by its declared value in client JS.
- 162ecc3: go-template now refuses, with BF101, a reactive expression (or an element, conditional, loop or component) as the child of a `<title>` / `<textarea>` in SVG or MathML content (`<svg><title>{props.tip}</title></svg>`). Before, it compiled without a diagnostic and rendered the `<!--bf:sN-->` slot markers as HTML-escaped visible text, because Go `html/template` reads `title` / `textarea` as RCDATA whatever the namespace and escapes every `<` there, so hydration could not find the slot. Literal text, a constant expression, and a `<title>` that is an HTML-namespace host (under `<foreignObject>`, `<desc>`, or an `<annotation-xml encoding="text/html">`) still render. The IR marks such foreign-content elements with `foreignRawTextTag`, decided once in `raw-text-host.ts`; the other adapters, which keep the comment-node markers, are unchanged.
- f8483a0: A child component that computes a signal seed or memo from its children (`createSignal(props.children ?? 'missing')`) or from another JSX-valued prop is now refused with BF101 when the call passes it children (or a JSX prop) that read the caller's data, or calls it from a loop row. The Go template renders such children only when the template executes, after the child's constructor has computed its state, so the child used to render its fallback (`missing`) where Hono renders the children. This includes a signal or memo named like the prop that transforms it (`const [children] = createSignal(props.children ? 'given' : 'none')`); one that passes the prop through unchanged still renders. Static text children (`<Note>own</Note>`) outside a loop row still reach the constructor and render as before.
  
  A JSX-valued prop other than `children` that reads a loop row (`header={<i>{x}</i>}`) on a component in that row is now refused with BF101 instead of being dropped from the render without a diagnostic. A later `{...props}` that always replaces the prop (its key is required) leaves the JSX unused, so that call still renders the spread value; with an optional key the JSX can stay the value and the call is refused.
- 8c9c881: Go template: `generateTypes(ir)` called on its own now gives a component the fields of the derived string consts its own template reads. It took them from the component the adapter rendered last, so in a file with several components every other component lost its field (`can't evaluate field Root in type CardProps` at render). The types `generate()` returns, which a build writes, were already correct.
- a723c20: Go template: an identity memo over a destructured prop (`createMemo(() => local)`) now holds the binding's value with its destructure default applied. When the default is a callback call (`{ b: local = ['y', ''].filter((x) => x !== '') }`) and the prop is omitted, the memo seeded from the raw Input field instead, so it and every memo computed from it rendered empty or `NaN`.
- a570bd7: Go template: a member read off an index read (`rows[1].n`, `rows[k].n`, `obj['a.b'].v`, and a longer chain such as `rows[0].meta.z`) now renders. The member was appended to the index read's key (`bf_get .Rows "1".N`), which does not parse, or reads the member off the key. It is now read through `bf_get`, in value and condition position alike, so it finds the field of a generated row struct and the key of decoded data under a `Record`.
- dcab750: Go template: loop rows that hand content to a child component now render like the other adapters in four more shapes.
  
  - A child-component loop inside another loop's row (`groups.map(g => <section>{g.tags.map(t => <Badge key={t} label={t} />)}</section>)`, or as the forwarded children of a component row) renders every outer row's own rows. It used to fail at render with `can't evaluate field Badges`, or render an empty inner loop. Each inner row has a scope and a `data-key` of its own. An inner row component that renders a child of its own and also collects a rest object is refused with BF101; marking the inner loop `/* @client */` renders it in the browser.
  - The forwarded children of a component in a loop row can read what the row itself reads. For a component row (`<Chip key={o.id}>{props.pre}</Chip>`) that is a prop of the enclosing component, and, over a signal array, a signal or memo. For a component inside an element row it is also the row's index, a destructured row name, an enclosing row from a nested loop and another nested component. These used to fail at render (`can't evaluate field Pre`, `undefined variable "$__bf_item0"`, `can't evaluate field ChipSlotN`).
  - A component row with forwarded children no longer hands the child a row field named like a prop the call omits (`opts.map(o => <Chip key={o.id}>…</Chip>)` over rows with a `tone` rendered the child's own optional `tone` as the row's).
  - A signal seeded with an array literal, read whole into a static child's `string[]` / `number[]` / `boolean[]` prop (`<List items={items()} />`), directly or through an identity memo, builds. The generated Go passed a `[]interface{}` where the child's typed slice is expected.
  
  The runtime gains `bf_row_scope` (`bf.RowScope`), which the generated templates call for the first shape, so update the Go runtime module together with the adapter.
- 24fe427: Print a `{` that would open a Go action in the literal text of a `<style>` / `<script>` as written (#3967). The brace guard `{{"{"}}` was escaped by html/template for the element's context: `\7b ` / `ZgotmplZ` in a `<style>`, a quoted JS string (or an escape error at render time) in a `<script>`, including in SVG content. Such text now prints through one `bf_raw_text_literal` action typed for the context html/template reads at the start of the element body: `template.CSS` in a `<style>`, `template.JS` in a script it reads as JavaScript (no `type`, or a JavaScript or JSON type such as `module` / `application/ld+json`), and `template.HTML` in a script whose type it reads as other text. A `<script>` whose `type` html/template may read either way and whose text needs the guard is refused with BF101 instead: a type computed at render time (`type={kind}`, a ternary), which leaves an empty type in the template that Go reads as text up to 1.25 and as JavaScript from 1.26, a type holding a character outside ASCII (Go trims and lower-cases it by its own Unicode rules), a value a spread can replace, or a `/* @client */` value. Several `type` attributes (any case) read as JavaScript only when every one is, as html/template reads them.
- 9f87f4d: A `.map()` callback preamble local built from a template literal (`const label = `[${row.name}]``) no longer makes the generated Go template fail to parse at render time (`unexpected "[" in command`). The initializer now lowers to one `bf_concat_str` pipeline value, so the row renders as Hono does.
- 86f1614: A `{...props}` spread onto a child component that also has JSX children no longer emits two `Children` fields in the child's input literal (`duplicate field name Children in struct literal`, so `go build` failed) when the props type declares `children`. The call's JSX children are the last writer of `children`, as in JS and on Hono, so they win over the `children` key the spread carries: the child gets one `Children` field holding the call's own. A spread call without JSX children still forwards the caller's `Children`. The shared props plan now sees the call's children for the loop-row and static child sites too.
- 76aac55: Go template: untyped object-literal rows with a non-identifier key or a nested object now render (#3795).
  
  - A signal seeded with rows such as `createSignal([{ 'a.b': 1, '*': 3, meta: { n: 1 } }])`, and an untyped module const array a loop row passes to a child component, used to get no row struct: the rows were not baked and the loop rendered nothing (or was refused with BF101 for the const). The synthesized row struct now gives a non-identifier key a field carrying the key as its JSON tag, which `bf_get` reads (`row['a.b']`, a destructured `{ 'a.b': ab }`), and a nested object a struct of its own (`row.meta.n`).
  - Rows stay unbaked when two keys would share one Go field name (`a` and `A`, `'a.b'` and `'a-b'`), or a key cannot be carried as a JSON tag (a quote, a comma, `-`, an empty key, a non-identifier key with a leading capital).
- 4dafc99: A memo that reads a plain key of an object const (`createMemo(() => H.safe)` with `const H = { safe: 'ok', get: () => … }`) now renders that key on the template adapters. An arrow-valued member no longer makes the whole const opaque to the SSR seed, so the memo rendered empty on Mojolicious, Xslate, Jinja, ERB, Pebble, Rust, Blade and Twig for a component-local const. The seed never evaluates the member's body: a read or call of the function member itself, or the object read whole, still has no static value. An object holding a function member, or naming `toString` / `valueOf` itself, is never coerced to a primitive (`${H}`, `H + ''`, `H == 1`, `join`): that read has no static value either, instead of crashing the compile. Go template did not resolve a memo over a module-level object const at all (`M: nil`, an empty render), arrow member or not; it now projects the key like it does for a component-level one.
- 2181ee2: Module consts keep module scope, and a component binding of the same name hides one inside the component only.
  
  - A component const named like a module const (`const x = 'module'` beside a component `const x = 'local'`) no longer makes the client script fail to load with `"x" has already been declared`. A read in the component is the component const on the server render and on the client.
  - A module const whose initializer reads a name the component also binds (a prop, a const, a signal, a memo) keeps the module value. On the Hono render it was moved into the component and read the component's binding; in the client script it was copied into the init body with the same result. The client script now evaluates such consts once in a module-scope replica (`__bf_module_<Component>`) and reads its members; a file where no name is shared is emitted as before.
  - A module function that reads a module const the component hides returns the module value on the client, and a component function named like a module function hides it there.
  - A module const declared after the component that reads it is declared in the Hono template and the client script (it was `late is not defined`).
  - A bare read of a name resolves to the component's declaration on every template adapter: `{z}` beside a module `const z = 'mz'` and a component `const z = 'lz'` (or a prop `z`) rendered the module literal.
  - A module function that reads a module object the component mutates (`box.n = 2`) shares that object with the replica: the replica declares it and the component reads the same object, so the handler sees the write even when another module helper reads a hidden name.
- 09fb4e5: A read of a key of an object const built with a spread of another literal const (`const B = { ...R, extra: 1 }` read as `B.k` and `B.extra`) now renders the value on every template adapter. The spread is expanded in the shared literal-const member lookup, in source order, so a later entry still overrides an earlier one and spreads chain. Before, the read was an unbound template variable: Mojolicious and Go template failed to render, and Xslate, Jinja, ERB, Pebble and Rust rendered it empty. A spread of anything that is not a plain literal const object (a call, a member, a `let`, an array) is still not expanded. Go template's own module-const key lookup also skipped spreads and returned the first entry of a repeated key; it now uses the shared lookup.
- f057fd4: The text of an HTML `<style>` or `<script>` element is no longer HTML-escaped. The HTML parser decodes no character reference in these elements, so `<style>{'a[href="x"] > b { color: red }'}</style>` used to reach the CSS parser as `a[href=&quot;x&quot;] &gt; b`, on the server render, in the client template and after a reactive update alike. A static or dynamic child now prints as written on every adapter. Each `<` that could begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each `&` that could begin a character reference (one followed by an ASCII letter or `#`) is rewritten to an escape CSS and JavaScript / JSON read back as the same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a `<script>`. The rewrite is applied to the element's whole text in one call, after its text and expression children are joined, so a value cannot close the element or open a tag after it, whether the sequence sits in one child, is spelled across children (`<style>{'<'}{value}</style>`), or the element ends up in SVG / MathML content, where its text is parsed as markup and character references are decoded. `<textarea>` and `<title>` decode references and keep the HTML escape. A backslash already in front of such a character is honoured: `"\<b"` stays the string `<b` (the escape replaces the backslash and the character together; after an even run of backslashes it is inserted).
  
  A `<` or `&` used as an operator directly before a letter outside a string (`i<n`, `a&&b`) is rewritten too; write it with a space (`i < n`, `a && b`). Code that must be emitted byte for byte goes through `dangerouslySetInnerHTML`. A data block that holds markup (`<script type="text/template">`) cannot be written through a child; use `dangerouslySetInnerHTML`.
  
  The IR lists that text as `IRElement.rawTextContent` (decided once in `raw-text-host.ts`), `@barefootjs/shared` exports the encoder as `escapeRawText`, and each backend runtime gains the matching `raw_text(tag, parts)` helper, so a compiled template needs the runtime released with it. go-template prints literal text this way and still refuses a dynamic child of these elements (BF101).
  
  Reading the component's `children` in a `<style>` / `<script>` (`<style>{children}</style>`) is now refused with BF101: the children arrive as rendered, HTML-escaped markup, which cannot be turned back into the text they were written as. Pass the text as a prop instead.
- 5fe4637: A memo, a signal seed, a child prop or a markup call that reads a component-scope array literal with a spread element (`const local = [...b, 'z']; createMemo(() => local.length)`, `createSignal([...b].length)`, `<Kid n={local.length} />` on Go, `{api.add()}` for `const api = { add: () => [...b, 'z'].length }`) is now refused with BF101 on every template adapter, instead of rendering empty (or `0` on Go) where JS renders the computed array. `/* @client */` on the read defers it to the browser. A const that only an uncalled stored function captures (`const api = { label: 'ok', add: () => local.length }`, read as `api.label`) is no longer treated as read on the server.
- a853e96: Template adapters: a boolean that reaches an output through a memo, a signal seed or a local constant now renders as the same boolean read directly does: nothing as a text child, `true` / `false` in an attribute. The operand typing read such a value's type off the last operand of its initializer (`createMemo(() => props.no ?? 'x')` was a `string`), so every template adapter printed `false`, and Mojolicious and Xslate `0`. It now reads what the initializer proves from its operands (`??`, `&&`, `||`, a ternary, a comparison, a getter read), in declaration order, so a memo over a memo or a local constant is typed too. A signal or memo without a declared type is typed the same way, so an operator over one whose initializer is a proven number or string (`createSignal(initial)` with `initial = 0`) is spelled natively instead of through the runtime helper.
  
  Go template: a signal or memo field takes that type instead of the last operand's, and a `props.x ?? fallback` seed over an `interface{}` prop field applies the fallback when the prop is nullish instead of comparing it with the fallback type's zero value, including a fallback that is itself a zero value (`props.x ?? false`, `?? ''`, `?? 0` over a `string | boolean | number` prop). Mojolicious and Xslate: a loop row's union-typed member (`data-v={r.v}` with `v?: string | number | boolean | null`), a boolean row member and a boolean memo in an attribute print `true` / `false` instead of `1` / `0`, and `String(v())` of a signal seeded with `props.x ?? false` prints a number it holds as that number (#3789).
- Updated dependencies [f057fd4]
- Updated dependencies [16c1114]
- Updated dependencies [c9bc3a6]
  - @barefootjs/shared@0.41.4

## 0.41.3

### Patch Changes

- 8f89504: go-template now renders a `.map()` over a module- or function-scope array of literals when the row body mixes the row with the component's own scope. `QS.map(q => <li data-on={q === 'x' ? '1' : '0'} data-label={props.label}>{q}</li>)` was refused with BF101 ("computed value") as soon as the row held a ternary, a `` `${q}-${props.label}` `` attribute, a conditional on the row or a prop read; only a row of plain `{q}` unrolled. The unrolled row now folds the row's values into each expression (`q` becomes `'x'`, `item.on` its value) and lowers what is left through the ordinary path, so props are read as outside a loop. The same fold lets a nested static loop read a signal in its row, so the `signal-read-in-nested-static-loop` and `conditional-nested-const-loop-source` limitations are fixed. A `Record` lookup keyed by the row inside a template attribute is still refused. `@barefootjs/jsx` adds `foldStaticBindings` and a `parsedCondition` on a template attribute's ternary part (#3798).
- 0257705: go-template now passes a `{...props}` spread onto a child component in a `.map()` over a local constant array through to each row. `fixed.map((it) => <Child key={it} size="s" {...props} label={it} />)` dropped the spread, so each row's child received only the call's explicit props. The constructor bakes each row's explicit props as before and merges the spread with them in source order: a key the caller passed wins over an explicit prop written before the spread, and an explicit prop written after it wins over the caller's. The `props-spread-static-loop-row` limitation is removed (#3713).
- a1309fd: Refuse a dynamic value in the text of a `<style>` or `<script>` element with BF101 instead of rendering `ZgotmplZ`. `html/template` escapes these elements as CSS / JS, so the JSX text cannot be reproduced without a `template.CSS` / `template.JS` pass-through, which would make the value an injection point (#3810).
- 7c2ca7a: Register a known limitation: a component-body statement that mutates a binding (`local.push('z')`) and is read through a memo renders the value from before the statement in the server HTML, because the statement runs only on the client at mount. No rendering changes; the fixture and the per-adapter pins only record the gap (#3719).
- @barefootjs/shared@0.41.3

## 0.41.2

### Patch Changes

- 15ec3ba: A destructure default that reads a const is applied on SSR by every template adapter (#3725, #3791). Before, `const DEF = 'z'` with `const { b = DEF.toUpperCase() } = props` rendered `b` empty when the prop was omitted, where Hono renders `Z`; a parameter default reading a module number const (`{ start = START }`) left a signal seeded from it empty, and the Go template adapter did not apply a module-const default at all. The default is now resolved once, lexically, into the expression it stands for: a body destructure reads the component's consts (which hide a module const of the same name), a parameter default reads the module's, and a zero-argument call of a function returning one expression reads that expression. The SSR seed plan's prop steps and Go's props constructor both apply the resolved expression, after every prop it reads. A default that reads a signal, a memo, a `let`, a reassigned const or a function a template cannot inline is refused with BF101 where the server render reads the prop (a read deferred with `/* @client */` is not refused), instead of rendering the prop empty. The Go template adapter also refuses a default reading a const that its props constructor cannot build, as it already did for one reading an earlier prop.
- 642221b: A parent's Go output no longer depends on which file of a build compiles first (#3753). `@barefootjs/vite` compiles every component onto one adapter in file-name order, and the adapter knew a child from another file only when that child's file had already compiled and declared more than one component. So `<CheckIcon data-slot="indicator" />` dropped its `data-slot` whenever the child collected it in a rest bag from a file that sorted after its parent, or that declared only that one component, and a parent wrote a child's Input field through `bf.Coerce` or not depending on the order. The adapter now reads each relatively imported child file from disk and registers its components' shapes before the parent generates (again when the file changes), so the parent builds the same constructor in any order. Aliased imports (`@/components/...`) are not resolved this way yet.
  
  A compile started from inside another compile now restores the outer compile's component scope when it finishes instead of clearing it, so a file-private component keeps its file-scoped client registry key (`Helper__<hash>`) whether or not the child's shape was already cached.
- 7ee3403: A local function, const or module binding that shares its name with a typed prop of a `(props)`-arg component keeps its lexical meaning on SSR (#3721). Before, every template adapter read `value()` (with `function value() { return 1 }` and `props: { value?: number }`) as the prop, so a supplied `{ value: 9 }` rendered `9` where Hono renders `1`. The SSR seed plan and the static SSR defaults now treat a prop as a bare name only where the component binds it (`templatePropReadParams`, the decision the client template already used). A zero-argument call of a function that takes no parameters and returns one expression (a `function` declaration or an arrow `const`, component or module scope) now renders as that expression in markup, memo bodies and signal seeds. A zero-argument call of any other local function is refused with BF101 instead of rendering an unbound name or the prop, in markup and wherever the server render reads it through a memo body or a signal seed (a read deferred with `/* @client */` is not refused). Each such call is resolved lexically: a component declaration of a name hides the module one whether or not a template can inline it, a module function's body reads the module's bindings beside a component binding of the same name, and the BF101 refusal follows what a server-rendered position reads through const initializers and inlined functions, with loop rows and callback params shadowing as in JS.
- e7c3786: An attribute bound to a loop row's optional member (`rows.map((r) => <li data-tone={r.tone} />)` where `tone?: string`) is omitted on a row that lacks the member or holds `null`, as Hono omits it, instead of rendering `data-tone=""` (#3728). The template adapters now read the nullish decision from the row's declared element type, through the same `BindingScope` row typing the other row reads use: a member read (`r.tone`, `r.meta.tone`), a destructured row param (`({ tone }) =>`) and a nested loop's rows are all covered, whether the loop ranges over a prop, a signal or a typed module const. An untyped module-const array of object literals is typed by the row shape the literal spells, a key some row omits being optional. A present value, `''` and `0` included, still renders.
- d03b301: A module or component-local literal const read with a key it does not have renders `undefined`, as Hono does, on every template adapter (#3813). `const QS = ['a', 'b']; const REC = { k: 'v' }` read as `QS[9]`, `QS['01']`, `QS[-1]`, `REC['nope']` or a nested `NEST.a.c` omits the attribute, renders nothing in text, takes the right side of `??` and the falsy branch of a ternary. Mojolicious used to fail the render (`Global symbol "$QS" requires explicit package name`) and Go `html/template` with `can't evaluate field QS`; the other adapters read an unbound template variable, which renders empty by accident (and `QS[-0]` rendered empty instead of `QS[0]`).
  
  The decision is one shared helper, `lookupStaticConstMember` (`@barefootjs/jsx`), that reads the const's parsed literal: an element or listed key gives its value, and a key the literal provably lacks gives `undefined`, which each adapter spells. The literal-index form (`QS[-1]`) and nested reads go through it too. `lookupStaticArrayElement` is replaced by it. The computed-const object projection uses the same decision.
  
  A key the literal lacks but its prototype has (`REC['toString']`, `REC.constructor`, `QS['map']`) reads an inherited function in JS. Every template adapter now refuses it with BF101 instead of rendering it as missing; `/* @client */` defers the read to the browser. The refusal is one decision (`spellStaticConstMember`), taken where an adapter spells the read and, by one shared pass (`refuseInheritedConstServerReads`), in every value the server render computes: a server-rendered position, and each signal seed, memo body, const initializer and called function it reads (`walkServerReads`). Names resolve lexically and a function is entered only where it is called, so a loop row named like a client-only helper, or a listed key read beside a client-only method (`{H.safe}|{/* @client */ H.get()}`), is not refused.
  
  Go also spells a written `undefined` in a condition as `bf.Undefined` (it read a `.Undefined` field and failed the render), and omits an attribute whose value is `undefined` or `null` (it rendered `attr=""`).
- 75a105a: `{...props}` inside a loop row, callback parameter, destructured field or local named like the component's props object now spreads that binding on the DSL template adapters (Blade, ERB, Jinja, Rust, Mojolicious, Pebble, Twig, Xslate) and in the Go template adapter's child-call planning (#3727). `rows.map((props) => <span {...props} />)` spread the component's own props on every row, where Hono spreads the row. The compiler now marks such a spread (`SpreadAttr.shadowsPropsObject`) and every adapter asks one shared `spreadsPropsObject` helper, instead of each comparing the spread's text with the props object's name. Go still refuses a spread of a row onto a child component with BF101.
- @barefootjs/shared@0.41.2

## 0.41.1

### Patch Changes

- 22ed84f: A module or component-local const holding a static array or object literal, passed whole as a child component prop (`<Kid xs={QS} />` beside `const QS = ['a', 'b']`), now reaches the child on every template adapter. Each one passes the literal as if the source had written it in place, where it used to hand the child an empty value. Hono and the client JS still pass the const itself, so the child keeps the const's identity. The IR records the literal on the prop (`ExpressionAttr.staticConstLiteral`), and `templatePropValue` is the one place that substitutes it.
  
  An array of object literals passed as a child prop is refused with BF101 on every template adapter, also when a const holds it (that used to render the child empty). Go used to drop such a prop silently, even when written in place. The gap is registered as `object-array-literal-child-prop`.
- @barefootjs/shared@0.41.1

## 0.41.0

### Minor Changes

- 581680b: **Breaking change** of the generated Go API and the Go runtime (released as a minor under the 0.x convention): read the migration guide in the [Go Template Adapter docs](../docs/core/adapters/go-template-adapter.md#migrating-to-bfopt) before upgrading.
  
  The Go template adapter and its Go runtime (`github.com/barefootjs/runtime/bf`) now carry JS `undefined` apart from `null` (`spec/js-undefined-value.md`, rollout step U8).
  
  Go's `nil` is JS `null`, a typed nil slice, map or pointer included (`String()` prints it as `"null"`, a text child renders nothing); JS `undefined` is the new `bf.Undefined` (a typed nil that prints as `""`), created only where JS reads `undefined`: a missing key or field, an out-of-range index, `.at()` / `.find()` with no result, `?.` over a nullish receiver, the `undefined` identifier (`bf_undefined`) and an omitted prop. `String()` / template literals / `+` print it as `"undefined"` (`null` as `"null"`; `String(x)` is now `bf_to_string`, `Number(x)` `bf_to_number`), `Number()`, arithmetic and the `Math` helpers read it as `NaN` (`null` as `0`), `x === null` / `x === undefined` are strict tests (`bf_is_null` / `bf_is_undefined`; `x == null` is `bf_is_nullish`), `JSON.stringify` (`bf.JSON`, which now returns `bf.Undefined` for an `undefined` argument) and the `bf-p` payload drop an `undefined` member and write an `undefined` element as `null`, `includes` / `indexOf` / `startsWith` tell the two apart, a sort puts `undefined` last, and an optional method argument (`slice` end, `join` / `split` separator, `split` limit, `padStart` pad, `endsWith` position, `flat` depth) takes its default only when it is omitted or `undefined`. A destructure default now applies only to an omitted or `undefined` prop: an explicit `null` keeps `null`. A `{...props}` spread onto a child carries a key whenever the caller passed it, `null` and `undefined` included. An explicit attribute (`tone={row.tone}`) always passes its key, `undefined` for a field the row omits.
  
  Generated code: a prop whose type admits absence or `null` (an optional, `| null`, `| undefined` or `unknown` prop) is a `bf.Opt[T]` field on `<Name>Input` (`json:"<name>,omitzero"`), with the four JS states: omitted (the zero value), `bf.Undef[T]()`, `bf.Null[T]()` and `bf.Some(v)`. `Passed()` is JS `'k' in props`, `V()` the JS value and `Value()` the held value; `encoding/json` decodes `null` to `Null` and a missing key to omitted. An optional field of a generated struct (a loop row's `tone?: string`, `tags?: string[]`, or `meta?: Meta` as `bf.Opt[*Meta]`, which was a `*Meta`) is a `bf.Opt[T]` too, which templates read as its JS value (`bf_js .Tone`, the new `bf.JSValue`); a generated `{{range}}` over a value that may be `undefined` goes through the new `bf_iter`. A parent builds a child's Input field through the new `bf.Coerce`. The runtime adds `bf.Opt`, `bf.Some`, `bf.Null`, `bf.Undef`, `bf.OptOf`, `bf.Coerce`, `bf.Undefined`, `bf.IsUndefined` / `bf.IsNull` / `bf.IsNullish`, `bf.GetOpt`, `bf.Has`, `bf.JSValue` and `bf.Iter`, and the template functions `bf_undefined`, `bf_is_undefined`, `bf_is_null`, `bf_is_nullish`, `bf_get_opt`, `bf_has`, `bf_js` and `bf_iter` (`bf.Iter`).
  
  Breaking: host code wraps each optional or nullable prop it passes in `bf.Some(...)` (`bf.Some[float64](0)` for a numeric constant), and leaves a field out to leave the prop unset; a `bf.Null[T]()` means JS `null`. The `.some(item => item.field)` helper `bf.Some` is renamed `bf.SomeField`. `bf.JSON` returns `(any, error)`; `bf.Join`, `bf.Split`, `bf.PadStart` / `bf.PadEnd`, `bf.Contains`, `bf.StartsWith` and `bf.EndsWith` take their separator / search / pad argument as `any`. `bf.Sub`, `bf.Mul`, `bf.Div`, `bf.Mod`, `bf.Floor`, `bf.Ceil`, `bf.Round`, `bf.Abs`, `bf.Min` and `bf.Max` coerce through JS ToNumber.

### Patch Changes

- 0d4e4ea: An absent optional value bound to `class`, `className` or `style` (`className={props.tone}`, a static child's `class={tone}`, an object signal's `class={look()?.tone}`) now omits the attribute, as Hono does and as every other attribute already did; it used to render `class=""`. The nested `undefined` identifier now lowers to `nil`, as `null` does, so `undefined ?? 'x'` renders `x` in text and attribute position instead of an empty value.
- 48c39e2: A spread of an object other than the component's own props onto a child component (`<Chip {...row} />`, a loop row's `{...r}`) no longer drops its keys:
  
  - Client JS: the spread merges with the call's explicit props in source order, in the CSR template (`renderChild`) and in the child's init. Init merges through the new runtime helper `spreadChildProps`, which resolves every read against the parts that have the key now, from the last part to the first, so a later value of the object reaches the child: a key it gains overrides an earlier explicit prop, and a key it drops brings that prop back. Nothing is evaluated until a read, so a spread in a branch the component did not take (the UI `Slot`'s `{...children.props}` with no `children` at hydration) is never evaluated. A child whose spread reads a value only init can see is rendered by init, as an explicit prop is.
  - A `{...props}` or `{...rest}` spread on the same call merges in source order with it: `<Tag {...childProps} {...props} />` lets the caller's keys win over the object's.
  - A `const` alias of a closed-type rest (`const a = rest`, through any number of hops) is the rest itself: its spread unrolls per key like `{...rest}`, so the keys the component destructured are not forwarded.
  - Go: the child's input is built one field per key at compile time, so an object spread onto a child component is refused with BF101 instead of rendering the child empty.
- a5f74ef: The primitive plan now reads each target's `carriesUndefined` flag (`collapsesNil`). On a target that carries JS `undefined` apart from `null`, an operand Phase 1 does not prove takes the runtime helper (no native claim over an `unproven` operand), a numeric `n?: number | null` operand is no longer refused with BF101, a string `c?: string | null` operand is left to `to_string` / `plus`, and `x === null` / `x === undefined` / `x == null` plan as the new `is_null` / `is_undefined` / `is_nullish` tests, which every emitter refuses loudly until its runtime gains them. Every target still declares `false`, so compiled output is unchanged. The `ssrDefaults` manifest entry of a prop without a default no longer carries `"value": null`; every runtime's seed reads the missing `value` as its nil, so rendered output is unchanged.
- 3746839: Completes the JS `undefined` rollout (spec/js-undefined-value.md, step U9). Every template runtime carries `undefined` apart from `null`, so the `carriesUndefined` flag is removed from `NativeSafeTable`, which is now the native-operator claims alone (a claim over the `unproven` proof is excluded by the type), together with `collapsesNil` and the collapsed branches of the plan. The numeric / scalar `either` BF101 (#3700) is gone with it: `arithmeticCoercionOrRefuse`, `targetArithmeticCoercion`, `refuseAmbiguousNilArithmetic`, `refuseAmbiguousNilMemoArithmetic`, `AmbiguousNilArithmeticSink`, `arithmeticOperandNilIsAmbiguous` and `ambiguousNilArithmeticOperands` are no longer exported, and `arithmeticOperandCoercion` returns `null` for an operand whose nil may be either, which the runtime's helper reads exactly. `rewriteNilReadings` / `rewriteNilReadingsDeep` no longer take a target, `NilReadingSite` no longer has `target`, and `collectNullableOptionalProps` no longer takes one. Compiled output of these is unchanged.
  
  Three fixes ride along. An attribute bound to a signal seeded from an object prop's optional or nullable field (`createSignal(initial.label)`) is omitted when the field is `undefined` or `null`, instead of rendering `title=""`, on every DSL adapter. A static seed carries JS `undefined` through the SSR manifest: `extractSsrDefaults` writes an `undefined` array element or object member as the vector sentinel `{"$undef": true}` instead of `null` (and gives each of the seed's own `$`-prefixed object keys one more `$`, so data shaped like the sentinel, such as `{ payload: { $undef: true } }`, stays data), and every runtime's seed (`_derive_stash_from_defaults` and its ports; the new `decode_undefined` / `BarefootJS.decode_undefined` / `BarefootJS::Undefined::decode_undefined` / `Undefined::decode` / `manifest::decode_undefined` helpers, Java's existing `JsonDecode.materialize`) decodes it to the runtime's undefined value, so `createSignal([undefined, 'x'])` reads `undefined` at index 0 and `createSignal({ b: undefined })` keeps `b` as a present key holding `undefined`. Go bakes such an element or map member as `bf.Undefined`. `@barefootjs/jsx` exports `encodeUndefinedMembers`, `decodeUndefinedMembers` and `UNDEFINED_SENTINEL`, and `deriveStashFromDefaults` decodes the sentinel. A destructured object prop whose type has a `T | null` / `T | undefined` field (`{ initial }: { initial: { label?: string | null } }`) is typed like its `props`-object form instead of `unknown`, so Go no longer refuses a signal seeded from that field.
- 5128394: Adds the `carriesUndefined` declaration to `NativeSafeTable`: every template adapter now declares whether its runtime carries JS `undefined` apart from `null` (all `false` for now; nothing reads it yet, so compiled output is unchanged). The conformance vectors gain the `{"$undef": true}` encoding for JS `undefined` in arguments, expectations and evaluator environments, with new `undefined` cases and optional-argument twins; each runtime's harness decodes it, and the cases a runtime does not pass yet are listed in the expected-failure ledgers (including the new `eval-expected-failures.json`) or pinned as helper divergences, naming the rollout step that fixes them (spec/js-undefined-value.md).
- @barefootjs/shared@0.41.0

## 0.40.2

### Patch Changes

- 7853654: Template adapters: a callback body the runtime evaluator runs (`.filter`, `.some`, `.find`, `.reduce`, `.map`, `.toSorted`, ...) that reads `props.X` through the props object now sees the prop's value. The evaluator env bound `props` itself, which no template defines, so a predicate like `props.items.filter((i) => i > props.n)` kept every row on Blade, Jinja, MiniJinja, Twig and Xslate and failed to render on ERB, Mojolicious, Pebble and go-template. go-template also seeds a `.filter()` memo whose receiver is a destructured prop (`items.filter(...)`), which rendered empty.
- 7b7f84b: A falsy value that `&&`, `||` or `??` returns now reaches an output as JS renders it.
  
  - An attribute bound to `&&` or a ternary branch whose value is an absent optional prop (`data-x={props.on && 'y'}`) is omitted, as Hono omits an `undefined` attribute, on every template adapter. It rendered `data-x=""` (Go: `data-x="false"` / `"0"`).
  - Mojolicious and Xslate print a comparison that `&&` / `||` / `??` returns as `true` / `false` in an attribute, a template literal and string concatenation (`data-x={items.length > 0 && 'y'}` rendered `data-x=""`, a template literal `0`), and write a boolean inside the array `JSON.stringify` writes as a JSON boolean (`[1,true,false]`, not `[1,1,0]`). The Perl runtime gains `boolean`, which returns a JSON boolean.
  - Go templates keep the left operand of `??` when it can never be nullish: a required `boolean` / `string` / `number` prop holding `false` / `''` / `0`, or a comparison. They took the fallback.
  - Jinja tests the left operand of `??` as a whole when it is a comparison or arithmetic (`(n > 1) ?? 'y'` tested `1` and took the fallback).
- edd3cd6: Go templates render the rows of array signals whose seed used to stay `nil`, and build identity memos over array signals.
  
  - `createSignal<{ id: string }[]>([...])` (an inline element type), `createSignal(SEED)` with an untyped module-const array, and untyped rows holding a scalar array (`tags: ['a']`) now seed a row struct slice. Loops over them rendered no rows.
  - `createSignal(props.items ?? [...])` (or `||`) holds the fallback rows when the prop is omitted or `null`. It held the bare prop field. A destructured binding with its own default (`{ items: rows = [] }`) keeps that default when the prop is omitted.
  - `createMemo(() => rows())`, and a memo of that memo, takes the signal's slice type and rows. It seeded `0` into a slice field and failed the Go build.
- 25fe24d: A static child's props now build and render on Go templates when the literal does not match the Go type it used to get.
  
  - A quoted attribute that looks like a boolean or a number (`label="true"`, `label="5"`, `title="-0"`) reaches a `string`, optional or rest-object prop as that string. It was spelled as a bare Go `true` / `5`, which failed `go build` for a `string` field and turned `data-x="false"` in a rest object into an absent attribute. A `bool` or `number` prop still takes the bare literal.
  - A prop the child neither declares nor collects in a rest object (`<Tag label="a" extra="x" />`) is dropped, as JS ignores it. It was emitted as an `<Child>Input` field that does not exist (`unknown field Extra`), at a plain call site, in a static loop and in a loop row.
  - An inline array literal passed to a `string[]`, `number[]` or `boolean[]` prop (`xs={['a', 'b']}`) is baked as that typed slice (`[]string{"a", "b"}`) instead of `[]interface{}`, which Go refused to assign.
- 0b65dfc: A memo that builds a string from a prop that is not a plain Go `string` (a template literal or a `+` concatenation over an optional prop a sibling signal seeds with `??`, or over a number prop) no longer fails `go build`. Its SSR value is computed by the evaluator with JS's string conversion. A `+` concatenation of a string literal and a number signal (`'a=' + a()`) is now typed as a string memo, so it renders `a=1` instead of `NaN`.
- 1b41f5b: Go templates spell `??` from the shared primitive plan (#3824 step 7): only `null` and an omitted value fall through to the right operand, and `false`, `0`, `''` and `NaN` are kept, as in JS. Go's `or` tested truthiness and replaced every falsy left operand.
  
  - A left operand the plan proves never nil (a comparison, a required scalar prop, arithmetic) is the result itself.
  - Any other left operand is boxed by its nil test with the new runtime helper `bf_keep_nonnil` and picked with Go's short-circuiting `or`: `r` is evaluated only when `l` is nil, and each operand is rendered once, so a `??` chain grows linearly. This holds in attributes, text, `{{if}}` conditions, `.filter()` predicates, loop rows and child props.
  - An optional prop read only inside a `??` chain (`a ?? b ?? c`) or as `?? null` now gets the nillable `interface{}` field, like any other `??` operand.
  - A value Go stores as a concrete zero when JS sees it omitted (an optional prop typed by a named alias, an optional scalar field of a typed loop row, `searchParams().get(k)`) keeps `or`, which gives the fallback for the omitted value; a present `''` / `0` there still takes the fallback.
- 326a3d2: Go templates fix three value gaps (#3843):
  
  - A memo over `.reduce(...)` / `.reduceRight(...)` is seeded with its value on SSR instead of `0`, and a memo over `.map(...)` used as a loop source renders its rows instead of an empty loop. Evaluated arrays now convert into slice fields through the new runtime helper `bf.ToSlice`.
  - A condition on a rest member (`rest.tone ? … : …`) reads the rest bag like a plain `{rest.tone}` does, instead of always taking the false branch.
  - `{...rest}` together with an explicit prop of the same key no longer emits a duplicate struct field (a Go build error); the final writer wins, as in JS.
- e14b1b1: A rest bag whose binding capitalizes to a field the generated Go structs already have (`{ label, ...scopeID }`, or a props object named `scopeID` read as a whole) now builds. The bag's field takes `_` until it is free (`ScopeID_`); it was `ScopeID`, declared twice.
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
- ef72707: Each template runtime gains the JS primitive helpers it was missing (`to_number`, `to_string`, `plus`, `lt` / `le` / `gt` / `ge`, `strict_eq`, `neg`, and `truthy` on Perl). Each one calls the callback evaluator's implementation of the same operation, so a template that calls it and a callback body give the same answer. No compiled template calls them yet, so rendered output does not change. A runtime keeps its existing name where it has one: Go `bf_eq` / `bf_lt` / `bf_neg`, PHP and Java `eq`, Java `neg`.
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
- bbd7cf3: `JSON.stringify` writes numbers as JS does, at any depth: an integral float without `.0` (`[-2,-0.5]`, not `[-2.0,-0.5]`), JS exponent notation (`-4e-8`, `-400000000000000000000`, `-4e+21`, not `-4e-08`, `-4.0e-8` or `-4e+20`), the shortest round-trip digits (`0.30000000000000004`, not `0.3`), and `Infinity`, `-Infinity` and `NaN` as `null`. Before, Jinja and ERB wrote `-2.0`; Blade, Twig, Rust, Mojolicious, Xslate and ERB used their host language's exponent spelling; Mojolicious and Xslate rounded to 15 significant digits and wrote a non-finite number as `"-Inf"` or `-Inf`; ERB failed to render a non-finite number, and go-template one inside an array. On Rust the same spelling also applies to the props JSON written for hydration.
- a387250: `JSON.stringify` keeps a string prop quoted on Mojolicious and Xslate after the template compared it with a number (`'1e5' < 0` no longer makes `JSON.stringify('1e5')` render `100000`). On go-template a self-referencing map or slice passed to `JSON.stringify` aborts the render with a cycle error again, instead of overflowing the stack.
- e2ad390: Template adapters resolve a component-local array or record literal const read with a literal key (`QS[0]`, `QS.length`, `REC.k`, `REC['k']`) the same way as a module const, instead of rendering it empty. Which declaration a name reaches is now one shared decision (`resolveStaticConstBinding`): a component-local `const` hides the module const of the same name, and a const the component changes during render is not resolved.
- 934d844: A value-position `a && b` / `a || b` renders each operand once, so a chain such as `p.v0 || p.v1 || … || p.v15` grows the template linearly instead of doubling it at every link (a 16-operand chain was 0.9 to 2 MB of template). The operand JS yields, its JS truthiness and the short circuit are kept.
  
  - Go, Jinja, MiniJinja, Blade, ERB, Mojolicious and Xslate box the left operand by its JS test with the new runtime helpers `keep_truthy` / `keep_falsy` (`bf_keep_truthy` / `bf_keep_falsy` in Go) and pick it with the language's own short-circuiting `or` / `?:` / `||`.
  - Twig spells them as `(l)|bf_js_or((__bf_lazy) => r)` / `bf_js_and`, filters from the new `Barefoot\BarefootExtension`, because Twig compiles its own `?:` / `??` to PHP that repeats the left operand. `TwigBackend` adds the extension to the Environment it builds or is given; a pre-built Environment must not have rendered before it is passed in.
  - Pebble spells them with `||` / `&&` operators from the runtime's new `JsLogicalExtension`, which `Main` registers beside `SetBlockExtension`. An application that builds its own `PebbleEngine` must register it too.
- e29679f: A module array const element read with a literal index (`QS[0]`) is now resolved to the element's typed expression (`lookupStaticArrayElement`). The template spells it exactly as if the source had written the element in place, instead of using a display string made before the expression's context was known. A `-0` element is now `-0` in arithmetic, as a written `-0` is, and no longer becomes `0`.
- 26e5e56: A module array const read with a literal index (`QS[0]`, `QS['1']`) or its `.length` now renders the element on every template adapter, in an attribute, text, a condition, a loop row and a child prop. Before, the template read `QS` as a variable it never receives, so the value was empty or the render failed. A module const that a prop or a component-scope binding of the same name shadows is no longer resolved to the module value. On Go Template, a module record read with a literal key (`REC.lf`) in a condition or passed as a child prop also resolves now.
- 32a43dd: A component that takes its props as one object under a name other than `props` (`function C(p: { label: string })`, also `scopeID` or `bfParent`) now reads `p.label` as its prop on the template adapters. Blade, Jinja, MiniJinja, Pebble, Twig and Xslate rendered the read empty, ERB raised `undefined method '[]' for nil` and Mojolicious failed with `Global symbol "$p"`. A `.some(r => r.id === p.skip)` / `.filter` / `.sort` / `.reduce` / `.map` callback the runtime evaluator runs now binds `p.skip` instead of an undefined `p`, on these adapters and on go-template.
  
  `BindingScope.forComponent(propsObjectName)` makes the component's props parameter name the props object identifier (`BindingScope.propsObject`); `isRootPropsObject`, `evalBody`, `lowerCallbackMethod`, `lowerSortComparator` and `sortEvalPlan` take that identifier. `propsObjectIdentifier` and `PROPS_OBJECT_IDENTIFIER` are exported.
- a76e035: A `{...props}` spread onto a child component inside a `.map()` row (a component row, an element row, a conditional in a row, a static-array row, a nested loop's row) now reaches the row's child in the client JS, merged with the call's explicit props in source order as on a non-loop call. Each row builder spelled the spread as a getter named `...`, so on mount, row updates and hydration the child received none of the caller's keys. A loop row named `props` is no longer taken for the props object. On go-template, an explicit prop reading the row written after the spread (`<Tag {...props} label={it} />`) no longer builds a constructor literal with the field twice.
- 8d0d457: Rest-binding and body-destructure shapes that compiled without a diagnostic and rendered wrong now render as JS does or are refused:
  
  - An attribute written before a closed-type `{...rest}` spread (`<Chip tone="x" {...rest} />`) keeps its value when the caller omits that key, on elements and child components, and hydration binds the same fallback (`_p.key ?? (earlier)`). A value that may have an effect, or a JSX element value, is refused with BF021.
  - A loop row or callback parameter named like the component's rest binding shadows it: `{...rest}` inside `rows.map(rest => …)` spreads the row.
  - A member read of a props-object body rest (`const { label, ...rest } = props`, `rest.id`) reads the prop on every adapter. A read of a key the destructure takes (`rest.label`), and a read or spread of the rest inside a binding that shadows the props name (`rows.map(props => …)`), are refused with BF101.
  - A component-body object destructure the compiler cannot collect (a rest element from a source other than the props object, a non-literal default, a source that is not a plain name, a `let` destructure) is refused with BF101 instead of being dropped.
  - Go: a child prop that reads the component's rest props through an expression (`tone={rest.tone ?? 'x'}`) is evaluated instead of omitted.
- 54fc487: Template adapters: a `+` whose string operand is typed only by its binding is now string concatenation, as in JS. A loop row field declared `string` (`rows.map((r, i) => r.id + i)`, a nested field, a destructured `({ id }) => id + n`, an element of a nested `string[]` loop) is typed from the row's declared element type, so `r.id + r.n` renders `a1` instead of `1`, `0`, or a render-time type error. A string prop keeps its typing when a loop param or `.filter()` predicate param elsewhere in the component reuses its name: `props.label + 1` renders `L1`, while the numeric param inside the loop still adds. String typing is decided at the read through the shared `BindingScope` on every adapter. An optional field (`id?: string`) is not treated as definitely a string, and `rows.concat(other)` keeps the row type only when `other` has the same element type.
- 5bb72fa: Static content that spells a template engine's own tag syntax now renders as written. JSX text such as `&#123;&#123; 1 &#125;&#125;` decodes to `{{ 1 }}`, which Hono prints but the engines compiled as a tag: Blade printed `1`, and Twig, Jinja, MiniJinja, Pebble and Go `html/template` failed to render. Each `{` in static text or a literal attribute value that would open a tag on the engine (`{{`, `{%`, `{#`, Blade's `{!!`, or a `{` right before a dynamic expression) is now printed through an output tag for the brace itself. On Go, a literal attribute value holding such a brace is emitted whole through `bf_attr`, so html/template does not escape it by the attribute's context; a brace in a template-literal URL, handler or style attribute, or in `<style>` text, is still escaped by context (registered as the `brace-delimiter-in-contextual-escape` limitation). On Blade, a string literal is also spelled so that `{{`, `{!!`, `}}`, `!!}` or a directive-shaped `@` inside it is not compiled (`{a + '{{ 1 }}'}` printed `<?php echo e(1); ?>`). On Mojolicious and Xslate, a literal attribute value that spans lines no longer puts a line-statement sigil (`%`, `:`) at the start of a template line. `escapeBraceDelimiters` is exported from `@barefootjs/jsx` for adapters.
- @barefootjs/shared@0.40.2

## 0.40.1

### Patch Changes

- 3657277: Arithmetic over a number prop declared both optional and nullable (`n?: number | null`, `n: number | null | undefined`) is now refused with BF101 on the template adapters. JS reads an omitted prop as `undefined` (`NaN` in arithmetic) and a `null` one as `0`, but a template engine holds both as the same nil, so the server render used to show `0` where Hono shows `NaN`. Declare the prop as only optional (`n?: number`) or only nullable (`n: number | null`), or give it a default. The refusal covers attributes, text, conditions, child props, loop bodies, `.filter()` predicates and memo bodies.
  
  A destructured prop typed as a nullable number union (`{ n }: { n: number | null }`, `{ n }: { n?: number | undefined }`) now gets the same arithmetic coercion as the `props.n` form: a `null` one reads as `0` and an omitted one as `NaN`. Before, Jinja, MiniJinja, ERB and Pebble failed the render on the nil operand, and the other adapters read an omitted one as `0`.
- cb129fe: A props destructure default that is computed but reads no earlier prop (`{ b = ['y', ''].filter((x) => x !== '') }`, `{ n = 'abc'.length }`, `{ s = 'x'.toUpperCase() }`, `{ m = Math.max(1, 2) }`, `` { t = `a-${1 + 1}` } ``, `{ m = DEFAULT }` with a module string const) is now applied when the prop is omitted. Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate used to render such a prop without its default (an empty value) whenever the compile-time SSR seed could not evaluate it; their templates now apply the default themselves (`b ?? <default>`), the way they already did for a default that reads an earlier prop. The seed plan decides this once for every backend (`hasComputedDefault`); literal data defaults (`'x'`, `-1`, `['a']`, `{ a: 1 }`) keep their static seed.
  
  Go applies such a default in `NewXxxProps` when the runtime evaluator can compute it (`'abc'.length`, `'x'.toUpperCase()`, `join`, `Math.max`, a template literal); an optional scalar prop with such a default now has `interface{}` `Input` / `Props` fields, as for a non-zero literal default, so an explicit `0` / `''` stays the caller's value. A default the evaluator can't compute (a callback such as `.filter((x) => …)`, a module const read) is still not applied on Go.
  
  Twig: a template literal used as an operand (`` t ?? `a-${x}` ``) is now parenthesised, so `??` no longer splits the concatenation (it rendered `a-22` for `` t ?? `a-${1 + 1}` ``).
- eebbf45: A string-literal ternary branch with an escape sequence in an attribute (`data-a={on ? 'a\nb' : 'c'}`, `` class={`k ${on ? "it's" : 'x'}`} ``) is now re-emitted as a valid string literal. The compiler printed the branch's decoded value between bare single quotes, so a `\n` became a raw newline (an unterminated string in the Hono TSX and the client JS) and a `'` or `\\` broke or changed the literal. Mojolicious and Xslate had the same unescaped spelling, and Go Template wrote the branch into the attribute without HTML escaping, so a `"` ended the attribute. Branches without such characters print as before.
- da92740: Internal refactor of the Go template adapter: the lowering of `{{if}}` conditions and of `.filter()` / `.find()` predicate bodies to Go-template pipelines moves out of `go-template-adapter.ts` into `expr/condition-expr.ts`. Generated templates and Go are unchanged for every fixture and component.
- a57dff1: Go runtime: `bf_div` / `bf.Div` is now IEEE division, so `/` over a zero divisor renders JavaScript's `Infinity`, `-Infinity` or `NaN` instead of `0` (#3692). This covers a `null` divisor (`2 / null` is `Infinity`), the `-0` remainder of a negative dividend (`1 / (-4 % 2)` is `-Infinity`) and a string index computed that way. A memo dividing by the literal `0` (`createMemo(() => count() / 0)`) now builds and computes through `bf.Div` like any other literal divisor, where it used to fail `go build`.
- e901977: An optional prop read only through a literal-key element access (`props['count']`, `props?.['count']`) now gets the same nillable field as a `props.count` read. Before, an omitted `count?: number` read that way rendered `data-s="0"` and text `0` where Hono omits the attribute and renders nothing, a present `0` fell back under `??`, and `props['s']?.length` / `props['n'] !== undefined` read an omitted prop as present.
- 217d2b5: Internal refactor of the Go template adapter: the emission of intrinsic-element attributes (the `style={{ … }}` object, boolean and presence attributes, ternary values including the `cond ? v : undefined` omission, template literals, registered `bf_attr` calls, the nil-guarded omission paths and `{...spread}` attributes) moves out of `go-template-adapter.ts` into `attr/element-attrs.ts`. Generated templates and Go are unchanged for every fixture and component.
- 8dc1d48: An omitted optional prop forwarded into a child's optional prop that the child reads with `??` (or another nil-sensitive read) now reaches the child as nil, so the child takes its fallback as in Hono instead of rendering `0` or `NaN`. This holds when the prop is forwarded directly (`props.x`, `props['x']`, a destructured `x`), through a const (`const c = props.x`) or through an identity memo (`createMemo(() => props.x)`), and whatever the order the components are declared in. A nillable `number` field no longer goes through `bf.Number`. A destructured prop with a default (`{ count = 0 }`, `false`, `''`, or a non-zero default) is still forwarded as its defaulted value.
- c22f110: A component nested in a named JSX prop's element (`header={<span><Badge /></span>}`) gets its `<Name>SlotN` field and constructor init on the parent's Props, so rendering no longer fails with a missing field. A static child's `key` is stamped as the child's `BfDataKey` (rendered as `data-key`; a quoted key keeps its exact string, so `key="001"` stays `001`) instead of an Input field the child does not have, and a literal child prop is written as an escaped Go string literal, so a backslash or quote in the value keeps its meaning (#3699).
- 0924cae: Go: an optional `string` / `number` / `boolean` prop with a destructure default other than its empty value (`{ tag = 'z' }`, `{ n = 2 }`, `{ on = true }`) now keeps an explicit `''` / `0` / `false` from the caller instead of rendering the default. Such a prop's `Input` and `Props` fields are now `interface{}`, so an absent prop (nil) is told apart from an empty one, and `NewXxxProps` applies the default to a nil field before anything reads it. Assigning a plain value to the field is unchanged; Go code that reads the field as a `string` / `float64` / `bool` needs a type assertion. The default now also reaches a signal seed, a memo and a child prop when the prop is absent, which used to read the empty value. A numeric default is stored as a `float64`, the same type a JSON-decoded caller number takes, so a default past int64 (`{ n = 1e20 }`) compiles; a nil-guarded attribute reading such a prop now spells the number as JS does (`1500000`, not `1.5e+06`).
- 981ce98: Internal refactor of the Go template adapter: the lowering of `.map()` loops to `{{range}}`, and of the per-row props of a child component nested in a loop row, moves out of `go-template-adapter.ts` into `loop/render-loop.ts`. Generated templates and Go are unchanged for every fixture and component.
- c3f22f4: Internal refactor (#3425): the Go adapter's member access, higher-order callback method and array/string method lowering moved to `expr/member-and-methods.ts`. The generated Go templates are unchanged.
- 205edd8: A memo that reads an optional prop with `??` (`createMemo(() => props.size ?? 'icon')`) now takes the fallback when the caller omits the prop. Before, the prop's Go field stayed a concrete `string` / `float64` when the `??` appeared only in a memo body, so the evaluator saw `""` or `0` and the memo rendered empty. A prop typed as a literal union (`size?: 'default' | 'icon'`, `level?: 1 | 2`) now gets the same nillable field as its primitive. A parent that forwards an omitted literal-union prop into a child reading it with `??` now hands the child nil too, so the child's fallback renders.
- 97dd8b0: A memo that reads a prop raw (`createMemo(() => props.b)`, `createMemo(() => props.n * 2)`, `n / 2`, `n + 1`, `props.f ?? false`) beside a signal seeded by `props.b ?? 'y'` now reads the prop itself. Before, its SSR value read the signal's hoisted fallback local, so an omitted prop rendered the signal's fallback. Arithmetic over an omitted optional number prop in a memo now gives `NaN` as JS does (the same `bf.Number` coercion the template path applies), and the destructured form (`({ n }) => … createMemo(() => n * 2)`) no longer emits `in.N * 2` over an `interface{}` field, which did not compile.
- 02aa371: Test-only: the conformance harness builds each throwaway render binary with `-ldflags=-s -w`, skipping the symbol table and DWARF that a binary run once and deleted never reads (one fixture's build went from ~0.37 s to ~0.28 s in the measurement on #3671). Generated templates and Go are unchanged.
- 335a656: A loop over a signal array whose row is a child component with forwarded JSX children (`rows().map((o) => <Chip key={o.id}><b>{o.id}</b></Chip>)`) now renders its rows at SSR. The constructor builds the rows from the signal's initial value (a literal, an array prop, a member of an object prop such as `initial.items`, or scalar values) and the wrapper carries the row's fields, where the loop used to render empty. A seed whose rows have no Go type the wrapper can carry (a computed `on ? items : []`) still builds no rows. A loop row whose forwarded children are static text or elements (`<Chip key={o.id}>fixed</Chip>`) now renders those children instead of dropping them, on a signal array and on a module-const array.
- 0070116: Internal refactor of the Go template adapter: the collection of static child-component instances (the `.<Name>SlotN` fields and constructor inits on a parent's Props struct, and the instances a loop-body component's wrapper struct carries) moves out of `go-template-adapter.ts` into `children/static-children.ts`. Generated templates and Go are unchanged for every fixture and component.
- 59cb78f: Escape line breaks, tabs and other control characters when a string value is spelled as a Go string literal. A module const holding a newline (a multiline template literal or a `'\n'` escape) no longer leaves a raw newline inside a `{{"..."}}` action or a generated Go constructor, which made the template panic with `unterminated quoted string` or the Go build fail.
- 655049c: Escape the literal segments of a template literal (outer and nested) where they land in markup outside a `{{…}}` action. A `"` in an attribute template literal such as `` className={`content-["x"] ${`a-["y"] ${tag}`} z`} `` no longer closes the attribute and fails the render, and a `<` in a text-position template literal no longer emits a tag.
- ee2c0b7: Internal refactor of the Go template adapter: the Go type-synthesis decisions (the struct inferred from an untyped object-literal array, the row type of a nested loop with no declared item type, and the per-compile local type tables seeded from a file's own and imported types) move out of `go-template-adapter.ts` into `type/type-synthesis.ts`. Generated templates and Go are unchanged for every fixture and component.
- 8b50d37: `JSON.stringify` of a negative zero now renders `0`, as in JS, on its own and at any depth inside an array or object (`JSON.stringify(-4 % 2)` is `0`, `JSON.stringify([-4 % 2, 1])` is `[0,1]`). ERB rendered `-0.0` and go-template rendered `-0`.
- 68efc3a: A server-rendered loop row whose binding is named `props` now reads its own members. In `rows.map((props) => <li>{props.label}</li>)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate templates read `props.label` as the component's prop `label`, which is empty when the component has no such prop. The same happened for a destructured `({ props }) => …` field and a row-local `const props`, and, on erb, Mojolicious and Xslate, for a `.filter((props) => …)` predicate. On a component that takes its props as one object named `props`, the Go template did the same. On every one of these adapters, a row's optional member read as an attribute (`data-tone={props.tone}`) on such a component was also dropped whenever the component's own prop of that name was absent. A `props.<name>` read under such a binding also no longer takes the string typing of the component prop of that name, so `props.n + 1` adds a row's number where it used to concatenate it as a string (Go and the template adapters above). A `props` that no binding shadows still reads the component's props. Every fixture whose source has no such binding renders as before.
- 6362c2b: Wire an event handler inside an inner loop of a loop-row child component's forwarded `children` (`rows().map(o => <Chip key={o.id}><ul>{o.tags.map(tag => <li key={tag}><button onClick={() => pick(o.id, tag)} /></li>)}</ul></Chip>)`). The handler was dropped, so the click did nothing. Each hydrated and client-built row of a signal-array loop, and each hydrated row of a static-array loop, now runs the same inner-loop setup as an element row, which claims the rendered inner rows and attaches the handler, including one inside a conditional of the inner row. That shared inner-loop setup also now reads the outermost row's item in a handler two loops down (it read the item accessor itself, so `o.id` was `undefined`), and keeps an inner `.filter()` / `.toSorted()` chain (it reconciled the unfiltered array and re-added the filtered-out rows after hydration). Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the updated fixture.
- 4395cf4: A component-scope const read inside a loop row or callback that binds a name the const resolves through now renders the value it holds on the server. In `const a = children; const b = a` read as `{b}` in `rows.map(a => …)`, or `const c = label` read in `rows.map(label => …)`, the Blade, erb, Jinja, MiniJinja, Mojolicious, Pebble, Twig, Xslate and Go templates rendered nothing (or failed to render on Go), because they read the const as a template variable that is never set. The const's initializer now resolves in the component scope: an intermediate const is replaced by its own initializer, and a destructured prop the row shadows is read through the component's props, with its destructure default. A const that reads a signal getter the row shadows (`const b = count()` read in `rows.map(count => …)`) still renders nothing and stays a tracked limitation.
- 20011d2: A `(props)`-arg component's body destructure binding whose default passes a callback (`const { b: local = ['y', ''].filter((x) => x !== '') } = props`), read through a memo or a signal seed, now takes its default when the prop is omitted (#3690). The client `template:` reads the memo body and signal seed with the same live prop read markup uses (`_p.b ?? (<default>)`), where it used to render empty. go-template applies the default to a memo it computes with the runtime evaluator (`createMemo(() => local.length)`), where it used to compute over the omitted prop.
- 3faa7f0: A boolean that reaches an output through `??`, `||`, `&&`, a ternary branch or a `boolean | string` prop now prints `true` / `false` as JS does. Mojolicious and Xslate printed a `false` prop or signal as `0` and `true` as `1` (`data-v={value ?? 'none'}` rendered `data-v="0"`); the fix covers attributes, text, string concatenation, loop rows and a child that prints the forwarded value. Go templates printed the fallback for `flag() ?? 'none'` when a `boolean | undefined` signal held `false`; it now tests the signal for nil only, as it already did for an optional prop.
- fd3a215: A raw `props.label` read beside a signal or memo derived from that same prop (`const [label] = createSignal(props.label ?? 'D')`) now renders the caller's value on the template adapters, empty when the caller omits it. They used to render the signal's value there (`D`). When the component reads the raw prop anywhere outside the binding's own initializer, including through a component-scope const or a literal element access (`props['label']`, `props?.['label']`; a computed key such as `props[k]` counts as reading every prop), the compiler now separates the binding from the prop before building IR, as it already did for a binding seeded from another prop. An untyped `props` parameter takes the same rule, with its `props.<name>` reads naming its props. A self-derived binding whose prop is read nowhere else keeps its name.
  
  Go: a number signal seeded through a component-scope const of an optional prop (`const mid = props.b; createSignal((mid ?? 1) * 2)`) now takes the `??` fallback when the caller omits the prop, instead of reading it as `0`.
- 933e436: The template adapters now leave out an attribute whose value is a method call that returns `undefined`, as Hono does (#3707). These calls are `.at(i)` with `i` out of range (`data-last={word.at(-1)}` with `word: ''`) and `.find()` / `.findLast()` with no match. They used to render `data-last=""`. `attrValueMayBeNullish` now counts these calls, so each adapter's existing nil guard covers them. A present value still renders, including `0` and `''`. On go-template, a memo over `.at(i)` (`createMemo(() => w().at(-1))`) was seeded `nil`, so an attribute bound to it was left out even when the value was present. The seed now calls the runtime's `bf.At`. The `undefined-method-result-attr` limitation and its `dataPointDivergences` pins are removed.
- @barefootjs/shared@0.40.1

## 0.40.0

### Patch Changes

- 9433987: Internal refactor of the Go template adapter: the lowering of a child component's props into its `New<Child>Props(<Child>Input{...})` literal (the `{...props}` spread plan, the per-kind value lowering, the loop-row refusal and the source-row fields of a bodyless prop-array loop) moves out of `go-template-adapter.ts` into `props/child-input-fields.ts`, and the constructor-time value helpers it uses move into `value/child-prop-value.ts`. Generated templates and Go are unchanged for every fixture and component.
- 2e2cc38: Test-only: the conformance harness now refuses to compile a fixture whose `@barefootjs/client` import does not resolve (an unbuilt `dist`), instead of compiling it with every reactive primitive typed `any`. That silent fallback made go-template output for the same fixture change between runs (`map-key-index` printed `{{bf_text .}}` instead of `{{.}}`, and `loop-row-scalar-member-length` failed with `can't evaluate field Length in type interface {}`), which looked like a dependence on compile order (#3637). A new go-template test pins that output does not depend on compile order. Generated templates and Go are unchanged for every fixture and component.
- 4e0c1cc: Preserve backslashes and control characters when serializing string-array props in the Go test renderer.
- 3db51d4: Avoid regex backtracking when classifying conditional branch HTML for root markers, preserving existing marker decisions.
- dc65a91: Keep literal template text separate from interpolation expressions in compiler IR, preserving escaped delimiters and lowering expressions without reparsing string placeholders.
  
  IR consumers must handle the new `expression` template-part variant (`expr`, optional `templateExpr`, and `parsed`). The `string` variant now contains only literal text and no longer has `templateValue`.
- @barefootjs/shared@0.40.0

## 0.39.9

### Patch Changes

- de32a2d: `/` renders JS's division on every DSL template adapter. `arithmeticHelper` in `@barefootjs/jsx` now routes `/` to the runtime's `div` helper, next to `%` and `mod`, and each adapter only spells the call (`bf.div`, `$bf->div`, and `divide` on the Perl runtime). Before, ERB, Go, Mojolicious and Xslate each routed `/` to their runtime on their own, and Blade, Twig and Jinja used the engine's `/`, which raises on a zero divisor in PHP and Python. Now `1 / 0` is `Infinity`, `-1 / 0` is `-Infinity` and `0 / 0` is `NaN` there too. The PHP runtime gains `div`, which reads a nil operand as `0` like PHP's `/` and keeps PHP's own quotient for two int operands and a non-zero divisor. The PHP runtime's `mod` now reads a nil operand as `0` too, so `null % 2` renders `0` on Blade and Twig instead of `NaN`. The Python runtime gains `div`, and the MiniJinja runtime `div` (`num::js_div`). ERB, Go, Mojolicious and Xslate emit the same templates as before.
- be55e43: On Go templates, a prop named like the plural of a bodyless loop row component now keeps its own field and type, and the rows go to a separate field. Before, `props.labels.map(l => <Label key={l} text={l} />)` typed the prop as the row slice `Labels []LabelInput`, so passing the real string array failed `go build`, and the object-row version failed with BF101. Now the Input carries `Labels []string`, and the constructor builds the rows from it into `LabelRows []LabelProps` (`json:"-"`). This matches what #3603 did for rows that forward children. The `bf-p` hydration payload carries the prop's own value, not the rebuilt rows.
  
  **Go caller migration.** If a handler filled the rows through the plural field, it now passes the prop's own data in that field. For example, `ToggleInput{ToggleItems: []ToggleItemInput{{Label: "a"}}}` becomes `ToggleInput{ToggleItems: []ToggleSetting{{Label: "a"}}}`, where `ToggleSetting` is the struct generated from the prop's element type. A TS type whose name ends in `Props` never becomes a Go struct, so an array of it stays `[]interface{}`, and the rows stay caller-supplied under the renamed field (`ToggleItemRows []ToggleItemInput`). Rename such a type to get a typed prop and constructor-built rows. The shared `Toggle` demo now uses `ToggleSetting` for this reason, and the chi/echo/gin/nethttp handlers are migrated.
- 417e1fe: Declare the BF101 refusal of a component loop row over an array prop that passes a child prop computed from the row (`label={n.toString()}`) and is keyed by a computed expression of the row that no child prop carries (`key={n.toString()}`) against the new `caller-rows-computed-key` limitation, with a `/* @client */` escape fixture.
- a500cb2: Stamp `data-key` on component loop rows the constructor builds from an array prop when the key is the index (`key={i}`) or an expression of the row and index: `String(x)`, `x.toString()`, a template literal, or `+` with operands of known type (`r.id + '-' + i`, `r.n + i`). Before, these rows rendered with no `data-key`. A row key the constructor can't lower, such as one reading outer state (`key={props.prefix + n}`), is now refused with BF101 instead of rendering the rows without their key. Inside a `/* @client */` loop, whose rows never render at SSR, no key is refused, including on rows built from caller-supplied Input values. The row loop now binds `item` only when the key or a child prop actually reads the row, so a key such as `` `item-${i}` `` no longer leaves an unused `item` that fails `go build`.
- 268b5e7: Internal refactor of the Go template adapter: the `New<Name>Props` constructor's prop, signal and memo field initializers (the hoisted `props.X ?? N` locals, sibling-memo hoisting, the prop-field defaults and memo-fallback folds, and the signal and memo seeds) move out of `generateNewPropsFunction` into `props/ctor-field-inits.ts`. Generated templates and Go are unchanged for every fixture and component.
- 9840b8b: On Go templates, a memo's SSR seed and its field type now come from one classification: the boxed-arithmetic shapes (`bf.Add` / `bf.Sub` / `bf.Mul` / `bf.Div` seeds, memo chains over them included) are decided once, and both the memo field's Go type and the constructor seed read that decision. `memoInitialFromParsedBody` becomes an ordered list of small per-shape arms; generated Go is unchanged for every existing fixture and component. A selection memo (`tab() === 'a'`) over a double-quoted or escaped string seed (`createSignal("a")`, `createSignal('it\'s')`) now folds to a `true` / `false` constant, read off the seed's parsed tree, as a single-quoted seed already did, instead of computing the same value through `bf.EvalExpr`.
- 9d81367: On Go templates, a TS `number` is now a `float64` everywhere: props, signals, memos, context values, and the fields of named and synthesized structs (loop rows included). It used to be an `int` unless a fractional literal, `.toFixed()` or a fractional caller said otherwise, so an integer literal decided the type: `createSignal(props.b ?? 2)` with `b: 1.5` rendered `1` and a memo `v() * 3` rendered `3` instead of `1.5` and `4.5`; a `{ n = 2 }` default or a prop used only under `%` could not take `7.5` at all (the Go caller did not compile). A `number` read in text or an attribute now prints through `bf_string`, so an integral value prints as JS does (`3`, `1500000`, `1700000000000`), not as `3.0` or `1.5e+06`. A memo whose body is an integer whatever its inputs (`items().length`, `xs()?.length ?? 0`) keeps its `int` field. The runtime helpers that take a JS integer argument (`Slice`, `At`, `Repeat`, `PadStart`, `PadEnd`, `ToFixed`, `Split`'s limit, `StartsWith` / `EndsWith`'s position) now take `any` and read it as `ToIntegerOrInfinity`, so a `float64` field passes through a template call. Go code that builds an `…Input` from an `int` variable needs a `float64(…)` conversion; integer constants assign as before. In `@barefootjs/jsx`, a `BindingScope` row binding now carries its row's type and accessor path (`ScopeBinding.row`), which a backend can give a richer type through `LoopBindingSource.rowType`.
- 88922f0: A child component loop over a `number[]` prop that passes the row itself as a number prop (`values.map(n => <Num key={n} value={n} />)`) now builds on the Go template adapter. A `number[]` prop is `[]interface{}` in Go, so each row arrives boxed, and the constructor assigned it to the child's `float64` field as is, which `go build` rejected. The constructor now unboxes the row with `bf.ToFloat64` (#3625).
- 643fd28: Give each child-component loop site its own rows field. Two loops whose row is the same component (`<Chip>`) no longer share one `Chips` slice, so the second loop renders its own rows from `ChipRows` instead of the first loop's rows. A loop whose row forwards children over a prop named like the row's plural (`props.groups.map(g => <Group key={g}>…</Group>)`) now keeps the prop's own `Groups []string` field and builds its rows into `GroupRows`. Before, the rows field took over `Groups` as caller-supplied `[]GroupInput`, so the prop had no Go field and the component failed to build with its real data. A bodyless row over such a prop keeps the existing caller-supplied rows field.
- f39eadb: Read a member of a plain scalar loop row as a read of the row value (`props.words.map(g => <li>{g.length}</li>)`). Before, `g.length` lowered to a `.Length` field that a string does not have, and the render failed. It now lowers to `bf_length .` in text, attributes, conditions, preamble locals, child props and fused `.filter()` predicates. A condition's `.length` on a scalar row, including an enclosing row read from an inner loop, counts UTF-16 code units as JS does, not bytes. A row's Phase 1 scalar type is also used when the array's declared element type can't be read (`(string | null)[]`).
- bd68efb: Render a loop row over a string, number or boolean array prop whose row component forwards children (`props.picks.map(g => <Tag key={g}><i>{g}</i></Tag>)`). The constructor now builds the wrapper rows from the prop with the row value on `BfLoopItem`, as it already did for a primitive-literal array; before, nothing filled them and the loop rendered no rows. On such a scalar row, every read of the row at the call site (a prop, a member such as `g.length`, a preamble local, a fused `.filter()` predicate, the range variable) now reads the value rather than the row wrapper, and forwarded children can read the loop index.
- cbb0010: Count a string's `.length` in a condition as JS does (UTF-16 code units), not as Go's `len` does (UTF-8 bytes). `{props.word.length > 3 ? 'long' : 'short'}` with `word: '日本語'` rendered `long`; it now renders `short`, as Hono does. Every condition `.length` now lowers to `bf_length` (props, signals, memos, locals, loop rows, and receivers of unknown type). Only a receiver whose declared type is an array keeps `len`, which gives the same element count.
- e615fa5: Keep an `undefined` element when baking a signal's inline array seed (`createSignal(['a', undefined, 'c'])`). Before, the element made the whole seed defer to `nil`, so the loop rendered no rows; it now bakes as `nil` and renders an empty row, as `null` does. A `key: undefined` property of an object element is treated as an absent key, so the field keeps its Go zero value instead of dropping the seed.
- 3b86d57: Bind the calling row's own variable in a forwarded-children define of a loop-row child when the children read it from a nested loop, such as a `.filter()` predicate that compares against the outer row (`o.tags.filter(t => t !== o.label)`). The template used to read an unbound `$o` and fail to parse.
- 29e8dca: Decide which calling-row variables a forwarded-children define rebinds from scope resolution instead of a regex over the rendered template. A string literal that spells `$name` no longer adds a dead rebinding.
- 3bdc578: Wire an event handler on an element forwarded as a loop-row child component's own `children` (`rows().map(o => <Chip key={o.id}><button onClick={() => pick(o.id)} /></Chip>)`). The handler was collected but never emitted, so the click was dropped. Each hydrated and client-built row of a signal-array loop now attaches it, reading the row item and index through their accessors, and each hydrated row of a static-array loop attaches it with the plain item and index. Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the new fixture.
- afccfff: Run a `ref` callback on an element forwarded as a loop-row child component's own `children` (`rows().map(o => <Chip key={o.id}><input ref={el => register(o.id, el)} /></Chip>)`). The callback was resolved into the loop plan but never emitted, so it never ran. Each hydrated and client-built row of a signal-array loop now invokes it against its own element, reading the row item and index through their accessors. A static-array loop already invoked it. Go-template declares its existing no-rows gap for a signal-array loop with forwarded children on the new fixture.
- dc96e3d: A renamed body destructure binding whose default passes a callback to a call (`const { b: local = ['y', ''].filter((x) => x !== '') } = props`) now renders its value in the client template. The template reads it as the prop with its default (`_p.b ?? (…)`), the same read the parameter form `function C({ b: local = … })` gets, in text, attributes, conditions, loop sources and child props. Before, a pure client-side mount rendered an empty value, a missing attribute, the wrong branch or no loop rows. A child component whose prop is such a read (renamed or not) now renders in the client template instead of being deferred to init. A body destructure binding that is reassigned or mutated after its declaration (`let { b: local = null } = props; local = ['changed']`), renamed or not, is no longer read as the prop: the client template leaves its read empty and defers a child that receives it to init, instead of rendering the child with the prop's value. Two gaps remain and are recorded as limitations: a read only through a memo (`destructure-default-callback-memo-read`), and, on every template adapter but the Hono reference (Blade, erb, Go, Jinja, MiniJinja, Mojolicious, Pebble, Twig and Xslate), a callback default that reads no earlier prop, which they render without its default (`destructure-default-callback-unseeded`).
- e153d4e: `.indexOf`, `.lastIndexOf` and `.at` on a string now work in the template runtimes, counting positions in UTF-16 code units as JS does (#3613). They used to handle only arrays, so a string rendered `-1`, `-1` and an empty value: `'日本語'.indexOf('本')` rendered `-1` instead of `1`, and `'日本語'.at(-1)` rendered nothing instead of `語`. An astral character counts as two units, so `'a😀b'.indexOf('b')` is `3`. The position argument of `.startsWith` / `.endsWith` is now a UTF-16 position too: Go read it as a byte offset, and Perl, Python, Ruby, PHP and Rust read it as a code point offset. An index or position is read with `ToIntegerOrInfinity`, so `'abc'.at(NaN)` is `'a'` and `at(Infinity)` is empty instead of throwing (Python raised `ValueError`, Ruby `FloatDomainError`) or, on PHP, reading `Infinity` as `0`. When `.at` lands on half of a surrogate pair, JS returns a lone surrogate; these runtimes return U+FFFD instead, which differs from JS when the result is compared or concatenated (`${w.at(1)}${w.at(2)}` renders `��`, not the emoji). That gap is declared as the `string-at-lone-surrogate` limitation on every adapter except Pebble. Pebble's runtime already used Java's native UTF-16 strings and needed no change. A separate gap that shows up when the value is empty is now declared on every template adapter (`dataPointDivergences`, limitation `undefined-method-result-attr`): an attribute bound to a method call that returns `undefined`, such as `data-last={word.at(-1)}` with `word: ''`, renders `data-last=""` where JS omits the attribute. `@barefootjs/xslate` now exports `dataPointDivergences` like the other adapters.
- @barefootjs/shared@0.39.9

## 0.39.8

### Patch Changes

- 096715d: A read of the component's own `children` prop through another binding is now treated as the children prop, the same as `{children}`. This covers a binding renamed in the parameter destructure (`function Box({ children: kids })`), a const alias of it (`const c = children`, `const d = c`), and a `.children` read through a const alias of the props object (`const p = props; p.children`). In the client template these reads used to escape present children into visible `&lt;span&gt;` text, either through a reactive text slot (the renamed binding and the props-object alias) or through the escaped-text path (the const alias of the children prop); they are now spliced as markup, and only a `??` / `||` fallback is escaped. A fragment root that only passes such a read through (`<>{kids}</>`) is transparent like `<>{children}</>`. On Go templates, the renamed binding reads the `Children` field that the parent's children fill, where it used to read a separate `Kids` field that was never set, so present children were dropped. The SSR output of a renamed children read no longer carries text-slot markers. A local named `children` that binds another prop (`{ label: children }`) is now read as that prop. An alias resolves where it was declared, so a loop row that shadows a name its initializer reads (`rows.map(props => …{c}…)` for `const { children: c } = props`) no longer turns the children into escaped text. On Go templates, a local named `children` that binds another prop is held in that prop's own field (`Label` for `{ label: children }`), so it no longer shares the `Children` field with the children prop; a `props.<key>` read takes the field of the prop with that key, not of a body local named like the key; and a `key` (or other attribute) that reads a loop row named like a nillable prop no longer tests the prop's field inside the row. An optional attribute's omission guard now tests the same field the attribute's value reads, so `title={children}` for `{ label: children }` is gated on `Label`, not on the children payload.
- d7307ef: A read of the component's own `children` prop with a text fallback keeps present children as markup. In the client template, `{children ?? 'fallback'}` and `{(children ?? '<b>x</b>') ?? ''}` used to escape the whole read, so passed children rendered as visible `&lt;span&gt;` text; now the children are spliced as markup and only the fallback is escaped. `{children || 'fallback'}` gets the same treatment in the client template and in ERB, which escaped present children the same way. On Go templates, a fixture for a children prop renamed in the parameter destructure (`{ children: kids }`) is pinned as a known divergence: present children are dropped there.
- 9307206: A `{...props}` spread onto a child component now merges like a JS object spread on every template adapter. A param the caller omits no longer erases an earlier explicit prop of the same key (`<Tag size="s" {...props} />` keeps `size="s"`), and the Go template adapter passes the spread to the child instead of dropping it, including a closed `{...rest}` spread. The shared plan (`planComponentProps`) decides which keys the spread carries (`propsSpreadParam`). A key the child neither declares nor collects in a rest bag is left off the Go child's Input. A backend reads an explicit `undefined`/`null` prop the same as an omitted one, so that prop keeps the earlier value; this is tracked as the `props-spread-explicit-null-override` limitation. When the Go constructor can't merge a call soundly, for example because the call also spreads an object whose keys are only known at render time, the build fails with BF101.
- 7d6b164: A props destructure default that reads an earlier binding of the same pattern (`{ off = false, on = off }`, `{ a = 'x', b = a, c = b }`, `{ off = false, on = !off }`, or the body form `const { off = false, on = off } = props`) now gives an omitted prop the value it has in JS. The client JS reads the earlier prop live (`_p.on ?? (_p.off ?? false)`) instead of naming an undeclared `off`, the template adapters re-bind the prop in-template from the earlier prop's variable through a new `origin: 'prop'` step of the SSR seed plan, and Go applies such a default to the props constructor's input before anything reads it (a renamed body binding that shares its prop with a raw `props.b` read computes it on its own instead, leaving the raw read and hydration with the caller's value) (a scalar prop's field becomes nillable for it, a slice already is), so a signal seed, a memo, a child prop or the props field reads the resolved value, a scalar one converted to its destination's type, and a passed value, an array included, is kept as passed; a default Go can't apply there is refused with BF101. The in-template re-binds follow the defaults' reads, not the props type's member order. The client-JS `template:` lambda now applies a destructure default where a signal seed or memo body reads the prop (`createSignal(tag)` with `{ tag = 'z' }` reads `_p.tag ?? 'z'`), as every other live read already did. Before, the server rendered the omitted prop empty (or its zero value) and the client JS threw a `ReferenceError` when it read the omitted prop.
- 90d32c5: A signal seeded by a call or a member read over a prop (`(props.label ?? 'x').toUpperCase()`, `(props.label ?? '').length`, `Math.max(props.n ?? 0, 1)`, `[props.n ?? 0].length`) now starts at the expression's value: it is seeded by the runtime evaluator. Before, the first seeded the bare prop and the rest seeded their type's zero value. An optional prop read under `??` in an evaluated seed reaches the evaluator as `nil` when absent, so the `??` default applies; a destructured prop reaches it with its destructure default rather than a sibling signal's fallback. A fractional evaluated seed forwarded to a child's number prop widens the child's field to `float64`.
- 2a09c8e: A signal seeded by a `??` whose fallback reads another prop (`createSignal(props.b ?? props.a)`, `createSignal(props.c ?? props.b ?? 'z')`) now falls through to that prop when the first one is omitted or `null`: the seed is evaluated by the runtime evaluator. Before, it seeded the first prop alone. A hoisted `props.X ?? <literal>` fallback local now seeds only a signal whose own fallback is that literal; a sibling seed with another fallback, such as a renamed body-destructure default (`const { b: local = 'x' } = props`), is evaluated with its own, and a bare `createSignal(props.b)` read through a memo is the prop itself. The prop's own field keeps the caller's value unless a signal shares it, so a template read such as `props.b ?? 'd'` or a bare `props.b` no longer sees a signal's fallback. A hoisted local is declared only when the seed that hoists it reads it, so a seed evaluated over a dependent destructure default (`{ a = 'a', b = a }` with `createSignal(b ?? 'x')`) no longer leaves an unused Go variable that fails the build.
- 85fd64a: The `test-render` harness builds each render program with `go build -o` into its temporary directory and runs the binary from there, instead of `go run .`. Since Go 1.24, `go run` keeps every linked executable in the Go build cache, so a full conformance run filled `GOCACHE` with several GB of binaries that are never reused. Rendered output is unchanged.
- 4d97a92: An expression that reaches the Go emitter with no template lowering now fails the build with BF101 instead of writing `[UNSUPPORTED: …]` text into the template, which `html/template` could only reject at render time.
- 6c350c9: The IR's JS source-text fields (`IRExpression.expr`, `MemoInfo.computation`, `SignalInfo.initialValue`, `IREvent.handler`, a loop's `array` and `key`, …) are typed `JsSourceText`, a flavor of `string` exported from `@barefootjs/jsx`. A plain string is still assignable, so no caller changes. Types only; no output changes.
- d3db34c: A `.filter(pred).map(…)` loop whose predicate has no template form (a conditional, a template literal, an object literal, a standalone arrow or regex) now fails with BF101 on every template adapter. Before, the loop filter stood a truthy constant in for the predicate and rendered every row. Add `/* @client */` to evaluate such a filter in the browser.
- c86bfca: Arithmetic over an omitted optional number prop (`props.n * 2`, `n + 1`, `-n` with `n?: number`) now renders `NaN` on the template adapters, as Hono does, instead of reading the omitted prop as `0`. The shared arithmetic lowering reads the prop's nil from its declared type: a prop that can only be absent reads it as `undefined` (`NaN`), a `number | null` prop keeps reading it as `null` (`0`), and a present value, `0` included, is unchanged. Unary minus now goes through the same coercion as binary `-`, so `-n` gives `NaN` for an omitted prop and `0` for a `null` one. On Go such a prop takes a nillable `interface{}` field so the absence reaches the template.
- 173a327: `%` renders JS's remainder on every template adapter. The result takes the sign of the dividend (`-7 % 2` is `-1`, `7 % -2` is `1`), keeps a fraction (`7.5 % 2` is `1.5`), and is `NaN` for a zero divisor or a `NaN` dividend. Before, ERB, Jinja, Mojolicious, Xslate and MiniJinja took the divisor's sign, Blade, Twig, Xslate and Go truncated the operands to integers, and an integer zero divisor raised on Pebble and MiniJinja and gave `0` on Go. `@barefootjs/jsx` exports `arithmeticHelper`, which routes `%` to the runtime's `mod` helper; each adapter only spells the call. The Ruby runtime gains `bf.mod` and the Perl runtime `mod`, both shared with their evaluator's `%`. Go's `bf_mod` computes the JS remainder and keeps an `int` result for two `int` operands, and the Python runtime's `mod` keeps an `int` result for two `int` operands. A zero remainder of a negative dividend is JS's `-0`, so `1 / (-4 % 2)` is `-Infinity`: Ruby and Go give the float `-0.0` there, which still indexes a list as `0` and prints `0`, and the Python runtime an `int` `0` that converts to `-0.0`. The PHP runtime's `mod` gives the `int` `0` for a zero remainder of two `int` operands, since Blade's `data_get` reads the float `-0.0` as the key `"-0"`; that keeps the index and drops the sign. The Python and PHP evaluators sign an infinity by a negative-zero divisor (`1 / -0` is `-Infinity`).
- 76ece88: An attribute bound to a signal seeded from an absent optional prop (`createSignal(props.label)`, `createSignal(wide ? props.label : 'narrow')`) is now omitted on the template adapters, as Hono omits it, instead of rendering `name=""`. On Go the prop the seed reads takes a nillable `interface{}` field, so the absence reaches the signal; an explicit `''` still renders `name=""`.
- 701978e: `TypeDefinition.stringLiteralUnion` records the members of a string-literal union alias. The Go adapter reads it instead of matching the definition text, so an exported alias, a multi-line union with a leading `|`, and a double-quoted union now become a Go `string` alias instead of `interface{}`, and a union mixing in a non-string member (`'auto' | number`) is no longer typed `string`.
- 67a875e: Two decisions no longer scan text. The Xslate adapter decides whether a derived memo's seed reads its own name (#2679) from the Kolon variables the expression emitter reads, instead of matching `$<name>` in the rendered Kolon. The Go adapter matches a memo's `props.X ?? <literal>` fallback on the memo's parsed tree, instead of a regex over its body text. Compiled output is unchanged.
- 411d137: A `style={{ … }}` object is lowered once from the IR's parsed object literal (`planStyleObject` in `@barefootjs/jsx/adapters`) instead of each template adapter re-parsing the attribute text. A shorthand property (`style={{ color, padding }}`) now renders as a CSS string on every adapter instead of failing with BF101. `parseStyleObjectEntries` is removed from `@barefootjs/jsx`.
- a5c518b: Unary minus over a compound operand keeps its grouping on every template adapter. `-(n + 1)` rendered `-n + 1` on Blade, Twig, Jinja, MiniJinja and Pebble, and Go emitted `bf_neg bf_add .N 1`, which fails to parse; a negated negation `-(-n)` became `--n`, a decrement in PHP and Perl. `@barefootjs/jsx` exports `groupUnaryOperand`, which every adapter now applies to the operand of unary minus.
- c1e6c55: A signal seeded through a zero-param local helper call (`const isWide = () => props.mode === 'wide'; createSignal(isWide() ? props.label : 'narrow')`) now starts at its value on every adapter and in the CSR template. Before, the template adapters and CSR rendered it empty. Only a synchronous helper whose body is a pure value expression is read through; an async or generator helper, or one whose body mutates state, keeps its call.
- @barefootjs/shared@0.39.8

## 0.39.7

### Patch Changes

- 57f2337: A component-scope const computed from props or signals (`const cls = 'btn ' + props.variant`, `const label = props.label ?? 'Default'`) now reads as its initializer wherever a template uses it: text, attributes, conditions, loop rows and memo bodies (Go). Every template adapter used to read it as a template variable nothing defines, so it rendered empty, rendered a same-named prop without the const's default, or failed the Go render. A const whose initializer has no template lowering (`Object.keys(labels)`) now refuses with BF101 instead of rendering an empty value. `ui/xyflow`'s `Flow` reads such a const (`createFlowStore(props)`) as its Provider value and now refuses on the template adapters (see #3502, #3503).
- 2ebd9cf: The element markup every template adapter writes the same way (`renderElementShell`, `renderElementAttributes`), the fragment scope wrap (`renderFragmentScope`), the `dangerouslySetInnerHTML` children (`renderDangerousInnerHtml`), the unsupported-attribute BF101 (`unsupportedAttrExpressionError`) and the context-consumer seed (`contextConsumerSeed`) live once in `@barefootjs/jsx`; each adapter supplies only its template spelling. The compiled templates are unchanged.
- 785a604: A numeric index on an array (`pair[1]`, `groups[0][1]`, or a loop row typed as an array, `entries[0]`) now reads the element through `bf_get` on Go instead of a `.Field0` struct field, which html/template failed to render; a condition such as `entries[1] === 'b'` no longer emits the unparsable `.1`. On every template adapter, an attribute filled by an index or computed-key read is omitted when the read is out of range or absent, as Hono omits an `undefined` attribute.
- ce6bf3d: An untyped memo is typed `bool` only when its parsed body yields a boolean. A comparison in a ternary's test (`props.sel === 'b' ? props.items.length : n()`) no longer makes the memo `bool` and render `false`.
- 0a1d342: A child component prop computed from a component-scope const (`const shown = props.label ?? 'd'` then `<Badge text={shown} />`) is now seeded on Go through the const's value. A const that shadows the prop no longer reads the bare prop and drops its default.
- 166e63c: A signal seeded by a computed expression over a prop (`createSignal(props.label || 'none')`, `createSignal(props.flag && 'on')`, `createSignal(props.n * 2)`) now starts at the expression's value: it is seeded by the runtime evaluator, as a memo body is. Before, `||` seeded the bare prop and dropped its fallback, and other shapes seeded `nil`.
- 9377094: An attribute ternary with an `undefined` alternate (`aria-current={props.item?.active ? 'page' : undefined}`) now lowers its parsed test. The test used to be cut at the first `?` of the source text, which broke on `?.`, `??` and a `?` inside a string.
- 749eac8: A memo whose callback is a `function` expression or a parenthesized arrow (`createMemo(function () { return count() * 10 })`) now renders its value in the CSR template and in Go SSR. The analyzer records the memo's value expression from the callback node (`MemoInfo.bodyExpr`), and consumers no longer match `() =>` in the callback text.
- 48ea4c0: A method call with arguments that no template lowers, outside a higher-order callback (`s().localeCompare('m')`), now refuses with BF101 (`/* @client */` or a precomputed prop) on every template adapter. It used to render a read of the method name, dropping the call and its arguments; on Go it emitted a method call on a plain field.
- @barefootjs/shared@0.39.7

## 0.39.6

### Patch Changes

- 722fb34: A template expression whose `.map` / `.filter` / `.reduce` (or other higher-order) callback reads its index or array parameter, such as `items.map((x, i) => i)`, now fails with BF101 on the DSL adapters. Before, the index was read from an unrelated template variable of the same name, or left undefined. Add `/* @client */` to evaluate it on the client. A `.map` / `.filter` nested inside another callback keeps its index where the runtime evaluator runs that callback (`rows.map(r => r.map((x, i) => i).join(','))`).
  
  The DSL adapters lower higher-order callbacks through one shared chain in `@barefootjs/jsx` (`lowerCallbackMethod`). Its BF101 messages now read the same on every adapter apart from the adapter's name. ERB and Mojolicious used different wording, and the Rust adapter called itself "Jinja".
- b0de815: `.length` on a loop item's field inside a `.filter()` predicate (`items().filter(i => i.name.length > 2)`, `i.tags.length > 0`) now reads the field's length instead of matching nothing. A signal seeded with an object literal that holds an empty array field (`{ name: 'a', tags: [] }`) is no longer baked as `nil` as a whole.
- 307e8e4: A child component's `number` prop that a caller in the same file passes a fractional value (a literal `value={2.25}`, a signal seeded with a fraction, an object signal's fractional field, a division, a loop row's fractional field) is now typed `float64`. It defaulted to `int`, so a literal failed `go run` and an evaluated value truncated (`2.5` rendered `2`). A prop that only receives integers keeps `int`.
- b9a3da2: A `number` field of a named object type that a signal seed gives a fractional literal (`createSignal<User>({ age: 2.5 })`, an array element's `price: 1.25`) is now typed `float64`, so the generated constructor compiles and renders `2.5`. The field defaulted to `int`; integer-only fields keep it. A `number` memo computed by the runtime evaluator over such a field (`u().age! * 3`) now keeps its fraction (`7.5`) instead of truncating into an `int` field; a memo whose body is structurally an integer (a `.length` read) stays `int`.
- 8771f1d: A `ref`-callback portal element inside a loop row now renders at the `{{.Portals.Render}}` outlet with `bf-po` and its row key, matching the other adapters, instead of inline in its row. The element renders through a companion define (`bf_tmpl` + `bf_portal_scope`) that receives the row, the loop variables it reads and the root.
- 7f27c57: A child prop bound to an object signal's field (`<Child name={u().name!} age={u().age!} />`) now receives the field's SSR value instead of being left out of the child's Input. A child prop value inside the evaluator's surface is computed by `bf.EvalExpr` over the parent's seeds and converted to the child field's Go type, which unboxes a field typed `interface{}` for a concrete child prop. The same conversion now gives an `int`-typed memo its evaluated value.
- 71d82c4: A memo computed from an object signal's field (`createMemo(() => u().name ?? 'x')`, `(u().age ?? 0) + 1`, `u().name!.toUpperCase()`) now bakes its SSR value. The constructor matched memo bodies against a fixed set of shapes and baked `nil` for any other; a body inside the evaluator's surface is now computed by `bf.EvalExpr` over the seeds of the signals, memos and props it reads.
- c5e87b7: An object signal's missing optional field read where `undefined` is observable (`data-name={user()?.name}`, `user().name ?? 'x'`) now omits the attribute or takes the fallback, instead of rendering the field's zero value. Such fields are now `interface{}` with `omitempty`.
- fc58732: An omitted optional scalar prop read through an optional chain (`props.text?.length`) now renders empty instead of `0`, and the hydration payload omits it. Such props are now typed `interface{}`, so the nil guard sees the absent value.
- fb45d18: A parenthesized computed-const loop source (`(entries).map(…)`) is refused with BF101 like the bare one. The computed-const gate now reads the loop source from its parsed tree, so the parentheses no longer hide the const, and Go Template and ERB stop compiling a loop over a variable the template never binds. The BF101 message names the const rather than the source text.
- 4bb31ff: An optional-chained method call (`props.n?.toFixed(2)`, `props.s?.toUpperCase()`) on an absent value now renders empty on every adapter, alone and under a `??` fallback. A present `0` or `''` still calls the method, and `''` survives the `??`.
  
  - The parser lowers the call to a `recv === null || recv === undefined ? undefined : recv.m(...)` guard.
  - Mojolicious emits `x === null` / `x === undefined` as `!defined(x)`; the numeric `== undef` it emitted before also matched `0`.
  - Twig tests a conditional left operand of `??` with `is null`, because its native `??` only accepts a variable.
  - Go: an optional prop that is the receiver of such a call becomes nillable, an equality against `undefined` lowers to a nil test, the guard under `??` goes through `bf_nullish`, and a `.toFixed()` receiver written `props.x` is typed `float64`. The runtime's string helpers (`bf_upper`, `bf_trim`, …) accept any receiver, because a template pipeline also evaluates the discarded branch on a nil receiver.
- @barefootjs/shared@0.39.6

## 0.39.5

### Patch Changes

- ff8fdb2: A `.filter()` predicate inside a nested loop now reads an enclosing row's item param, index or destructure binding, instead of lowering it to a root-scope field that the Props struct does not have (#3396).
- f2c539c: An attribute bound to a nullable signal seeded from an optional member of an object prop is now omitted when the caller leaves the member out, as Hono does (#3323). An example is `createSignal<string | undefined>(initial.label)` with `initial` = `{}`. The member's generated struct field becomes `interface{}`, with `omitempty`, so the absent value stays `nil` instead of reading as `""` / `0`. This applies to both named and inline object types, and every component in a file that shares the type emits it the same way.
- 0926458: `??` over an optional array prop now keeps a present empty array (#3362). It lowered to html/template's truthiness-based `or`, which treats an empty slice as falsy, so `(props.c ?? props.a).length` with `c = []` read `a`. A slice-typed prop now takes the `bf_nullish` path, which falls back only on a nil (absent or null) slice.
- 0017d98: Arithmetic over a signal whose SSR value is `undefined` now renders `NaN` on every template adapter, as JavaScript does (#3390). This covers `createSignal(undefined)`, a zero-arg `createSignal()`, and a memo over either. The template engines hold `undefined` and `null` as the same nil, so the operand used to throw (ERB, Jinja, Pebble, MiniJinja) or read as `0`. The compiler now recognises such an operand (`arithmeticOperandIsUndefined`) and routes it through the runtime's JS `Number()`, which maps nil to `NaN`. Pebble spells the NaN out, and Go seeds such a memo with `bf.Number(nil)`.
- @barefootjs/shared@0.39.5

## 0.39.4

### Patch Changes

- 5e32b6b: Attribute values holding an arithmetic result, a ternary with an arithmetic branch, or a boxed numeric memo now print with the JavaScript number spelling (`data-sum="1234567890.5"`), as text position already did, instead of Go's exponent form (`1.2345678905e+09`).
- 5d4cde2: A dynamic value on a `data-` attribute that Go's `html/template` classifies as a URL, CSS or srcset attribute (`data-src`, `data-url`, `data-uri`, `data-image-url`, `data-href`, `data-style`, `data-srcset`, …) now renders as plain attribute text, as on Hono, instead of being percent-normalized (`a%20b`) or replaced with `#ZgotmplZ`. These names now go through `bf_attr_name`, the mechanism `data-on…` names already use (#3309). A real `href` / `src` / `style` attribute keeps its contextual escaping, and a `data-*` name the engine already treats as plain (`data-state`, `data-key`) is unchanged.
- 266c577: Comparisons (`===`, `!==`, `<`, `<=`, `>`, `>=`) now follow JavaScript numeric semantics on go-template. They used to lower to `html/template`'s builtin `eq` / `ne` / `lt` / `le` / `gt` / `ge`, which refuse mixed basic kinds, so comparing a fractional `number[]` element (`float64`) with an integer literal, such as `value > 0` with `1.5`, failed at render time with `incompatible types for comparison`. They now go through new `bf_eq` / `bf_ne` / `bf_lt` / `bf_le` / `bf_gt` / `bf_ge` runtime helpers, which compare numbers of any Go kind by value, keep an absent optional object (a nil pointer, map or slice) equal to `null`, and convert a string operand of a relational comparison with JS `StringToNumber`.
- e743307: A memo that divides a number prop, a destructured number prop or a getter by an integer literal (`createMemo(() => props.value / 8)`) now renders the JavaScript quotient (`154320986.25`) through the shared `bf.Div` runtime helper, instead of Go's truncating integer division (`154320986`).
- 1ecfaf9: A memo concatenating a string signal with literals (`createMemo(() => s() + '!')`), or concatenating another such memo, now renders its value on SSR instead of an empty slot. The signal's constructor value joins the Go string chain through `bf.String`. A signal is treated as a plain string when it is declared `string`, seeded with a string literal, or seeded from a required `string` prop.
- 2a349e4: Bake an object-literal signal seed into the Props constructor when the signal is typed as a nullable union of an object type or is untyped (#3353). Such a field was seeded `nil`, so every read of a present member, such as `data-name=""` or `data-age="0"`, rendered as absent. The literal now bakes as a map keyed by the source property names: members read as on Hono, an omitted optional member stays absent, and `JSON.stringify` keeps the source keys.
- ac5983d: A prop whose name starts with `_` (such as `_value` or `__bf_root_value`) now renders on go-template. The leading underscore used to survive into the generated struct field, which made it unexported, so `html/template` failed at render time. Such a prop now gets an `X`-prefixed exported field (`__bf_root_value` → `X__bf_root_value`) on the Input and Props types, in the constructor and in template reads. The serialized prop key keeps its original spelling. Two props that map to the same Go field (for example `x_a` and `_a`) are now refused at compile time with BF101 instead of producing Go that does not compile.
- ae55e03: An inner `.map()` index, item param or preamble local named like an outer row's binding now shadows it only inside the inner row (#3392). go-template no longer resolves the name to the outer destructure accessor. Xslate binds the inner local under a renamed Kolon local, because Kolon refuses a `my` or `for` target that redeclares an enclosing one.
- 9a00178: An optional-chained `.length` (`{props.items?.length}`) over an absent or `null` receiver now renders empty, as JavaScript reads `undefined`. It used to render `0`, the length of an empty array. An empty array or string still renders `0`, and a `?? 0` fallback still takes over for an absent receiver. On go-template, an absent optional string prop still reads as `""` (and so `0`), because its struct field is a plain `string`.
- @barefootjs/shared@0.39.4

## 0.39.3

### Patch Changes

- f844105: A `.map()` loop whose callback destructures its row param and whose row is a component (`shown().map(({ id, tone }) => <Mark key={id} tone={tone} />)`) now keeps each row's key and values. The client JS row factory read the destructured name where it isn't bound (`get tone() { return tone }`), so hydrating or creating a row threw a `ReferenceError`. It now reads `__bfItem().tone`. On Go, a destructured binding now resolves to its row field for the row's `data-key` and for props re-applied in the row's forwarded children, and those children read a destructured name off the row they render instead of the calling template's `{{range}}` variable. A row wrapper now carries every field of the row's datum struct, including a quoted source key (`'data-priority'` → `DataPriority`), so such a key can be destructured and read there too. The new `lib/loop-row-path.ts` resolves a plain or destructured row read to its Go field path for every one of these sites.
- 744255f: A dynamic value on a `data-on…` attribute (`<div data-on={mode()}>`) now renders as plain attribute text on the Go adapter, as Hono renders it. `html/template` strips a leading `data-` before classifying an attribute, so it escaped `data-on…` as an event-handler attribute and rendered the value as a quoted JS string (`data-on="&#34;x&#34;"`). Such names are now emitted through a new `bf_attr_name` runtime helper (`template.HTMLAttr`), which `html/template` does not classify, so the value keeps its ordinary form and plain HTML escaping.
- e49fcd4: A bare value used as a ternary or `if` test (`{tags() ? 'has tags' : 'no tags'}`, `{r.tags ? … : …}`) now takes JS truthiness on Go, as Hono does. Go's `{{if}}` reads an empty slice or map as false, so an empty array or empty object rendered the second branch; the test now goes through `bf_truthy`, which keeps an absent value falsy and an empty array or object truthy. A test that is already a boolean expression (a comparison, `!x`) is unchanged, and the value-position ternary test shares the same decision (`lowerJsTruthyTest`).
- d2d0df6: A `.map()` loop whose row is a child component with forwarded children now delivers the row's index and callback-body locals to what those children render, as Hono does. Before, the forwarded children rendered as a separate template that couldn't see the calling `{{range}}`'s variables: a nested component's prop reading the index or a local (`opts.map((o, i) => <Chip><Mark pos={i}>…</Mark></Chip>)`, `const t = o.tone` → `<Mark tone={t}>`) rendered every row with the prop's zero value, and reading either as text inside a nested component's children (`<Mark>{i}</Mark>`), or a destructured row name there (`({ label }) => <Box><Mark>{label}</Mark></Box>`), failed the whole template. The generated row wrapper struct (`<Parent><Child>L<n>Ctx`) gains a `BfRowVars map[string]interface{}` field; the call site fills it per row with the variables the forwarded children read, and each define they render through rebinds them. A nested prop that reads the index together with the parent's own state (`checked={selected()[index]}`) still keeps the shared instance's value, since the row wrapper carries no field for that state.
- eab7827: A `.map()` over an array prop whose row is a child component with no forwarded children (`props.items.map(item => <Badge key={item.id} label={item.label} />)`) now keys each row by the source row, as Hono does. Before, the generated `NewXxxProps` read the key off each row's `<Child>Input`, so a key field the child takes no prop for failed to build (`BadgeInput has no field or method ID`), a same-named child prop passed a different field set `data-key` from that prop (`key={item.id} id={item.slug}` rendered `data-key` from `slug`), and a scalar row's own value (`names.map(n => <Mark key={n} label={n} />)`) rendered no `data-key` at all. `NewXxxProps` now builds these rows from the array prop's own `Input` field (`in.Items`, `in.Names`), each child's props and its `data-key` read off the row. The `Input` struct no longer has the `<Child>s []<Child>Input` field for such a loop, so Go code that set it no longer compiles; pass the array prop instead. A loop whose child props can't be read off the row (a computed value, a field the row's Go type lacks, or a row value whose Go type isn't the child field's own, such as a whole row or an object field passed to an object-shaped prop) keeps the caller-supplied `<Child>s` rows, and takes its `data-key` only from a declared child prop passed the same row read as the key (a rest-bag attribute doesn't count); a row-read key no child prop carries is now refused with BF101 instead of failing to build or rendering the wrong key. One shared `loopKeyToGoRowExpr` (`lib/loop-row-path.ts`) now answers the key for every constructor path that ranges over source rows, including a scalar row keyed by its own value.
- 8602c13: A memo that reads the length of a signal seeded from an array prop (`const [items] = createSignal(props.items)`, `createMemo(() => items().length)`) now renders the array's length at SSR on Go instead of `0`. This includes a `createQuery` value (`posts()?.length ?? 0`, seeded from `initial`). The constructor bakes the memo as `bf.Length(<seeded value>)`, the runtime helper the template-position `.length` already uses, so an absent prop yields `0` without a panic. A length read also composes with a literal (`items().length * 2`, `+`, `-`) and with another number-typed memo (`items().length + count()`). A prop receiver (`props.items.length`, or a destructured `items.length`) is handled the same way.
- 8ca4994: JS `!x` now follows JS truthiness on Go. It used to lower to Go's built-in `not`, which treats an empty slice or map as false, so `!tags()` on `[]` took the wrong branch (e.g. `createQuery`'s mode B rendered the skeleton for an empty result instead of the empty list). Every `!` emitter (value, condition and filter-predicate positions) now goes through one decision, `lowerJsNot`: an operand that is already a Go bool keeps `not`, and anything else lowers to `not (bf_truthy x)`. A memo whose body is a negation (`createMemo(() => !open())`) is now computed at SSR as `!bf.Truthy(...)` instead of keeping the Go zero value `false`.
  
  The runtime's `bf.Truthy` (`isTruthy`) now reads every Go nil as JS null/undefined: a typed nil slice, map, pointer or interface (an absent optional prop) is falsy, while a non-nil empty slice or map (`[]`, `{}`) stays truthy, and a non-nil pointer reads through to its value. `bf.Filter` returns an empty slice rather than nil when nothing matches, since its result is a JS array.
- 8d9c1bc: A `number[]` prop or signal on the Go adapter can now hold fractional values (`[1.5, -2.5]`), which render as Hono renders them. Its generated Go field type changes from `[]int` to `[]interface{}`; `[]int` rejected a fractional element at compile time (`cannot use 1.5 … as int value`). Integer elements still arrive as Go ints, so integer data renders and compares as before. Go code that builds a component's `Input` with a `[]int{…}` literal for such a field needs a `[]interface{}{…}` literal instead. Comparing a fractional element against an integer literal inside a row (`value > 0`) still fails at render time on Go; it is tracked as `fractional-number-compare-int-literal`.
- d615922: An arithmetic result rendered as text (`{props.value + 0.5}`, `{n() / 4}`, a template-literal interpolation of one) now uses the JavaScript number spelling on the Go adapter, as Hono renders it (`1234567890.5`). The `bf_add`/`bf_sub`/`bf_mul`/`bf_div` result is a boxed `float64`, which `html/template` printed with Go's `%v` (`1.2345678905e+09`); such a text value now prints through `bf_string`, whose number formatting follows JavaScript's decimal/exponent thresholds.
- 70faf64: A `.map()` over an array prop whose row is a child component with forwarded JSX children (`props.items.map(item => <Badge key={item.id}>{item.label}</Badge>)`) now renders every row on the Go adapter, as Hono does. Before, the loop rendered empty with no diagnostic. The generated `NewXxxProps` now builds the rows from the array prop's own `Input` field (`in.Items`), and each row wrapper carries the row's fields for the forwarded children to read (`item.meta.label` included). The `Input` struct no longer has the unused `<Child>s []<Child>Input` field for such a loop, so Go code that set it no longer compiles; pass the array prop instead. A row that also passes a row field as the component's own prop (`<Tag key={item.id} tone={item.shade}>…</Tag>`) now delivers that value per row. Before, the prop was dropped unless a row field happened to share its name. This applies to every component loop row with forwarded children, including rows over a const array.
- e6311ad: A nullable signal seeded from an optional, default-less prop (`createSignal<string | undefined>(props.initial)`) now keeps the prop's absence on Go: the prop's Input/Props field and the signal's field are `interface{}`, so an omitted prop leaves the signal `nil` and an attribute bound to it (`title={label()}`) is omitted, as on Hono, while a supplied `''` / `0` still renders. Go code that set such a prop's Input field passes the value as before (plain literals assign into `interface{}`); code that read it as a `string` / `float64` type-asserts instead.
- b4060e4: A component loop whose child's plural is the Go field name of a different array prop no longer takes that prop's field. Next to `props.items.map(row => <Badge …>…</Badge>)`, a sibling `props.other.map(row => <Item … />)` named its rows field `Items` — the `items` prop's own field — so the `items` loop rendered empty (or the generated Go failed to build), and the `items` hydration prop was overwritten with the `<Item>` rows. A loop's rows field is now `<Child>Rows` (`ItemRows`) when a different prop already owns the plural; a loop over the very prop that owns its plural (`tags.map(t => <Tag …/>)`) keeps it. Go code that set such a loop's caller-supplied rows field directly sets `<Child>Rows` instead.
- 0645ba9: A `const` initialized with a boolean literal (`const on = true`), at module or component-function scope, now selects the right branch when read as a conditional's test on every template adapter, as Hono renders it. Each adapter used to carry its own copy of the literal-const lookup, matching numbers and strings by regex but not booleans, so the const read as an unset template variable: the falsy branch rendered, or the template failed at render time. Go also missed a function-scope string const. The lookup is now one shared helper, `lookupLiteralConst` in `@barefootjs/jsx`, reading the analyzer's structured literal (boolean, number, string or `null`); each adapter only renders the result in its own syntax. A module `null` const no longer fails Mojolicious's `strict` compile, and on Go a bare `null` const in text renders empty instead of failing with `nil is not a command`.
- eda0c33: An attribute whose value is `undefined` / `null` through a memo (`title={label()}`), an optional member read (`data-name={user()?.name}`) or a ternary branch (`data-choice={on() ? s() : 'x'}`) is now omitted on the template adapters, as on Hono, instead of rendering `attr=""`. Present values, including `''` and `0`, still render. The shared `attrValueMayBeNullish` (`@barefootjs/jsx`) decides which values are guarded. On Go, a memo over an `undefined`-initialized signal is now seeded `nil` in the Props constructor instead of `0`.
- 1f41bc2: An attribute bound directly to a signal whose value is `undefined` or `null` at SSR (`title={s()}`) is now omitted on every template adapter, as Hono omits it. Before, the template adapters rendered it empty (`title=""`). A signal counts as nullable when its type admits `undefined`/`null` (including a zero-arg `createSignal<T>()`) or when it is untyped and its initial value is a literal `undefined`/`null`. The new shared helpers `collectNullableSignalGetters` and `nullableSignalAttrGetter` in `@barefootjs/jsx` make that decision for every adapter.
- d1d079f: `createSignal()` with no argument now type-checks and compiles on every path. A new overload, `createSignal<T>(): Signal<T | undefined>`, makes the zero-argument call legal: the signal starts as `undefined`, and its type is widened to include it. Before, `createSignal<string | undefined>()` failed with TS2554. The compiler now records a missing initial value as `undefined` and widens the signal's type to `T | undefined`, so a zero-argument call compiles exactly like `createSignal<T | undefined>(undefined)`. Before, the Hono SSR module emitted `const v = () =>  as string | undefined`, which does not parse.
  
  The Go adapter now seeds a nullable signal whose initial value is `undefined` or `null` as `nil`. Before, it seeded the zero value of the non-nullish type (`""`, `0`), so a child's rest bag received `tag=""` where Hono omits the attribute.
- @barefootjs/shared@0.39.3

## 0.39.2

### Patch Changes

- 5ddcc51: Fix an optional-chained member read from an object prop used in a condition. The Go template adapter now lowers `props.meta?.count` through `bf_get`, matching value-position behavior and correctly reading JSON-decoded map keys instead of silently testing an empty `.Meta.Count` field (#3275).
- c650faf: Fix a `??` expression used as an operand inside a condition (a ternary/`&&` test that lowers to `{{if …}}`), either as a comparison operand or underneath `.length`, emitting unparenthesised into the enclosing Go template call (`gt (len or .Todos bf_arr) 0`, `gt or .Count 0 0`, #3249). `html/template` parsed the bare `or`/`bf_nullish` call as extra sibling arguments of `gt`/`eq`/`len`, so the template compiled without error but panicked at render time ("wrong number of args").
  
  `renderConditionExpr`'s `binary` arm gated parens with `needsParensInGoTemplate`, an AST-kind check (`member.length` / arithmetic `binary` / unary negation) that never recognized a `logical` (`??`) operand, and its `member`/`.length` arm didn't wrap its object operand at all. Both now use `wrapIfMultiToken` on the rendered operand string, matching the sibling `logical`/`unary`/`index-access` arms in the same function.
- f8bf1c4: Preserve string addition in nested loop rows using scoped item-type information. Restore enclosing loop values after shadowing callbacks in Blade.
- 2f65656: Render literal computed members through index/key lookup, preserving optional numeric indices and punctuation-containing object keys in values, conditions, and filter predicates. Keep absent optional nested Go objects distinct from present zero-valued objects, and prevent Mojolicious strict literal comparisons from matching an absent lookup to false or zero. Graduate the corresponding silent limitations while retaining their conformance fixtures as regression coverage.
- a0ca4f5: Keep literal-seeded signals independent from same-named bare props by separating their lexical bindings before building IR. Preserve object keys, shadowed callback bindings, caller-facing prop names, and build-supplied type information including custom module/type resolutions. Compute Go numeric memos over distinct signal and required prop values instead of silently seeding zero or truncating fractional results, and render direct/interpolated numeric memo text using JS's decimal/exponent notation. Seed getter aliases after memo recomputation so template backends preserve their live values. Graduate the signal/prop name-collision limitation and retain its fixture as a regression test.
- @barefootjs/shared@0.39.2

## 0.39.1

### Patch Changes

- fa57bd2: Fix the value-elided form of an async reactive factory declaration (`const [, save] = createMutation(...)`, `const [, fetchItems] = createQuery(...)`, #3245) leaking its synthesized internal getter name (`__bfGet_<action>`, analyzer.ts's `collectFactorySignal`) into server-facing output. Since nothing in the source ever references that name (it exists only so getter-keyed consumers like substitution env and SSR seeding stay total), it should never appear anywhere a backend author or the hydration wire format would see it — but it was still baked into the Hono/Test SSR module's getter stub, every template-stash adapter's SSR-defaults manifest and seed plan, and the Go adapter's generated props struct/constructor.
  
  Each of those four sites now skips a signal whose value binding is both a `factory` and `getterElided`, matching the `bf debug graph` precedent already established for this shape (#3227's `debug.ts` filter). The action's own SSR stub (`Object.assign(() => {}, { isPending: () => false, error: () => undefined })`) is unaffected and still emitted whenever the source references it.
- 6a54915: Fix the Go template adapter leaking a stray newline between text and an immediately-following rendered child component. Every compiled `.tmpl`/`.gotmpl` file wraps its body in `{{define "ComponentName"}}\n...\n{{end}}\n` for source readability; Go's `text/template` has no environment-level auto-trim option (unlike Jinja's `trim_blocks`/`lstrip_blocks`), so those template-source newlines rendered literally. A child rendered via `{{template "Child" ...}}` therefore returned output starting (and ending) with a literal `\n`. Normally invisible (it collapses away between two HTML tags), it surfaced as a real newline the moment the preceding sibling was text rather than a tag — e.g. an `AccordionTrigger`'s label text immediately followed by its `ChevronDownIcon`, exposed once #3237's JSX-whitespace fix stopped Hono from emitting its own (incorrect) trailing space in that same spot. `GoTemplateAdapter.generate()` and `generateScriptRegistrations()` now use explicit `{{define "X" -}}` / `{{- end}}` / `{{end -}}` trim markers to strip the compiler's own template-formatting whitespace around the define body without touching interpolated values or literal HTML/text content.
- 298e42d: Fix a closed-type `{...rest}`-forwarded attribute that starts absent (the caller never passed that key) rendering as `attr=""` instead of being omitted, on every template-string adapter (ERB, Jinja, minijinja, Mojolicious, Twig, Blade, Xslate, Pebble, Go template). Each adapter's "bare optional prop" nullish-omission guard only recognized a `props.<key>`-shaped expression, not the `rest.<key>`-shaped expression `{...rest}`'s per-key expansion produces (#3057), so the guard never fired for a rest-forwarded key and it always rendered unconditionally.
  
  The Go template adapter's own reactive-omission guard used the same fix, plus a Go-specific `bf_get`-vs-nil check for the rest bag (a `map[string]any` field, not a Props-struct field like other optional props). A separate, unrelated gap remains on Go: a signal declared `T | undefined` and seeded with a literal `undefined` still bakes to the empty string instead of `nil` when forwarded this way — tracked as the `go-undefined-signal-seed-not-nil` known limitation, with the affected fixture pinned there rather than fixed here.
- @barefootjs/shared@0.39.1

## 0.39.0

### Minor Changes

- 562ce5d: A signal seeded from a member of an object-typed prop (`createSignal(initial.label)`, `createSignal(initial.items)`, `createSignal(props.initial.address.city)`) now renders its seed on go-template, matching Hono. Before, the Go adapter refused this shape with `BF101`. The constructor bakes the Input field path the member lives at (`Items: in.Initial.Items`), and the signal's own Props field takes that field's Go type (`Items []Item`), so the value reaches text, conditionals, keyed loops and child component props.
  
  The prop's type must lower to a generated Go struct: an inline object type, or a same-file `interface` / `type X = { … }` object type. An optional object prop, an imported type, or a member of a non-object prop (`name.length`) still refuses with `BF101`, and the message now says which hop has no struct field. A prop member read inside a larger seed expression (`createSignal(initial.count + 1)`, `createSignal(initial?.label ?? 'none')`) now also refuses with `BF101`, even on a required prop. Before, Go silently baked the type's zero value there.
  
  The analyzer now resolves a destructured prop typed by a same-file object type referenced by name (`{ initial }: { initial: State }`, `{ rows }: { rows: Item[] }`) the same way the `props`-object form already did. Before, it declined such a member to `unknown`. A generic, an `extends` clause, a non-property member, a union or function leaf, a recursive reference, or a name declared more than once (interface declaration merging) still declines.

### Patch Changes

- e44b74e: `createProgramForFile` takes an optional third argument, `{ currentDirectory }`, which sets the directory a relative `filePath` resolves against and the Program's `getCurrentDirectory()`. When it is omitted, behaviour is unchanged. The `test-render` harnesses use it through `@barefootjs/adapter-tests`' `compileFixtureJSX`. Before this change, whether a fixture's `@barefootjs/*` imports resolved to real types or to `any` depended on the directory the tests were started from. The fixture filenames, and so the file-scope ids derived from them, are unchanged.
- 135a074: The `test-render` harnesses now import `compileFixtureJSX` from the narrow `@barefootjs/adapter-tests/harness-program` subpath instead of the package barrel. This removes a module cycle between each adapter's `test-render` and `@barefootjs/adapter-tests`, and stops every `test-render` from loading the full fixture corpus.
- a720468: The `vite` peer range of `@barefootjs/vite` and of every adapter's `/vite` builder is now `^6.0.0 || ^7.0.0 || ^8.0.0`. Installing on Vite 7 or 8 no longer reports an unmet peer. The plugin imports only Vite's types. CI now runs every adapter builder's `vite build` tests and the `integrations/csr` E2E suite against each of these majors.
- Updated dependencies [e8ff400]
  - @barefootjs/shared@0.39.0

## 0.38.0

### Patch Changes

- Drop the `combobox` and `select` render-divergence declarations. Both fixtures now render byte-identical to the Hono reference on every template adapter: `data-placeholder` / `data-selected` render at SSR from the new `showPlaceholder` / `defaultSelected` props, the `ComboboxValue` / `SelectValue` text slot keeps its SSR markers, and the SSR portal content renders in the same place as the reference.
- 9b4802b: A client-interactive component whose entire JSX return is a single child-component call (no wrapping element) now renders the parent's `<!--bf-scope:...-->` / `<!--bf-/scope:...-->` comment marker pair on every adapter, so the parent hydrates and its forwarded handlers and reactive props reach the child. The decision (`IRComponent.needsScopeComment`) is now computed once in `@barefootjs/jsx`, right after client-JS analysis runs, instead of being re-derived per adapter: Hono reads it instead of its own local check, the eight DSL adapters gained the wrap they never had, and go-template's existing partial support now also emits the closing marker (previously missing, which could leak sibling content into the scope's query range).
- 5855b4d: An `ssrPortalOwnerScope`-flagged element (the `ref`-callback SSR-portal pattern the dialog-style primitives use — `DialogOverlay`/`DialogContent`, `DropdownMenuContent`, `PopoverContent`, and the `<Portal>` component) now stamps `bf-po` on its own tag and renders at a `{{.Portals.Render}}` outlet instead of inline at its source position — matching the Hono reference adapter's `<BfPortals />` contract, so hydration no longer moves the DOM after the fact. Verified against real `go run` output for the `dialog`, `dropdown-menu`, `popover`, and `portal` fixtures, matching Hono's `bf-po` values exactly.
  
  Two prerequisite fixes land alongside it, both real (if previously untested) gaps: `Portals *bf.PortalCollector` was never emitted on any generated `Props` struct, so the pre-existing explicit `<Portal>` component's `.Portals.Add` referenced a field that didn't exist; and portal-collector propagation to nested "use client" children (`PropagatePortals`, `runtime/bf.go`) now recurses through the WHOLE component tree instead of stopping at direct children — needed because the portal-owning primitives are themselves nested two "use client" boundaries below the page root (e.g. `DialogContent` lives inside `Dialog`, itself a child of the page's own demo component).
  
  Graduates the `dialog`/`dropdown-menu`/`popover`/`portal` fixtures off this adapter's `ref-callback-portal-content-inline-at-ssr` render-divergence pins (the shared known-limitation entry stays open for the other adapters that still exhibit it).
- 988106f: `@barefootjs/client`'s `formatDate` is now documentation-tier `@internal` and no longer appears in `docs/core/advanced/api-reference.md` or the API comparison table — it is compiler ABI (the lowering target of the `.toLocaleDateString(locale, { timeZone, ... })` sugar), not an authored API. This is a breaking behaviour change for anyone who imported it directly: **an authored `formatDate(...)` call in a template position now fails to compile with BF056**, on every adapter including Hono. Fix it by switching to `date.toLocaleDateString(locale, { timeZone, ... })` with literal options (compiles to the same `format_date` helper), or by deferring the whole read to the client with `/* @client */`.
  
  `@barefootjs/jsx` no longer registers a lowering plugin for authored `formatDate(...)` calls (`formatDatePlugin` removed) and instead refuses them with the new BF056 diagnostic, fired once in the shared IR-build phase ahead of every adapter's `generate()`. The `.toLocaleDateString()` sugar's own lowering is unaffected.
  
  Each of the nine template-language adapters (plus Hono) pins the new `format-date` conformance fixture's BF056 refusal in its own `conformance-pins.ts`.
- 4c6f395: A component whose multi-return `if`/`else` chain has a branch wrapped in a bare JSX fragment (`return <>…</>`, no wrapping element) now refuses to compile with `BF029` whenever that branch hydrates, which is when the component is `'use client'` or the fragment branch renders a child component the parent must initialize. This replaces silently shipping a branch whose events never bind after hydrating existing server HTML. `ComponentDef`'s comment-scope flags are decided once per component, not per branch, so the client can't tell which branch needs the comment-scope boundary; SSR and a fresh client mount were already correct, only claiming existing SSR markup during hydration missed it. Wrap the branch in a real element instead of a bare fragment, or add `/* @client */` immediately before the fragment to compile it anyway and accept the known hydration gap.
- dc68efb: A static `.map()` loop row that calls a child component, forwarding JSX `children` that read an OUTER signal or memo (not just the row's own item), now refuses with `BF101` at build time. It used to compile clean and silently drop the whole loop from SSR, because the row's forwarded children render through a per-row companion template (`bf_tmpl`/`ExecuteTemplate`) with no path back to the parent component's own state. The same refusal covers a scalar-item row (`['a', 'b'].map(...)`) whose forwarded children nest a component. Mark the loop `/* @client */`, or pass the outer value into the loop-body component as its own prop.
- 2890079: A static `.map()` loop whose body calls a child component with forwarded JSX `children` now bakes its source array into the constructor the same way whether the array is a module-scope const or local to the component function body — the lookup used to accept module scope only, so a function-body-local array (`const opts = [...]` inside the component) baked nothing and the whole loop silently dropped from SSR with no diagnostic. `scalarLiteralLoopGoType` resolves a named array reference through the same const lookup, so a scalar-item loop (`opts.map(opt => …)`, no per-item object fields) also gets its synthetic `BfLoopItem` wired correctly regardless of scope.
  
  Separately, when such a loop's forwarded children read an OUTER signal or memo (not just the row's own item), the adapter now detects it and leaves the loop unbaked rather than emit Go source that crashes `go run` at template-execute time — that shape's forwarded children render through an independent companion-template invocation with no path back to the parent's reactive fields, a capability gap this change does not attempt to close. `loop-row-child-children-attrs` (the one fixture combining both shapes) still renders an empty loop on Go and stays pinned in `render-divergences.ts` under `loop-row-child-children-attrs-frozen`, whose description now reflects the verified root cause.
- cea163f: Declare the `loop-row-child-children-attrs-frozen` render divergence for `@barefootjs/go-template`: a `.map()` loop row whose call to a child component forwards a JSX element as `children` renders SSR with the whole loop silently missing when the loop's source array is a function-body-local `const` — `NewXxxProps`'s constructor never populates the generated loop-array slice field for that shape. No lowering change yet; the fixture is skipped in `go-template-adapter.test.ts`'s conformance suite via the divergence declaration.
- 6271d4c: A component inside a `.map()` loop row whose body is a single child component now gets its signal- and memo-derived props at SSR, whether it is nested in that component's forwarded children (`<Chip><Mark on={highlight()}>…</Mark></Chip>`) or is the row component itself over a memo-derived list (`<Chip on={highlight()}>`). These props used to be dropped from the generated constructor, so the component rendered with the prop's zero value (for example, an attribute guarded by the prop went missing), with no diagnostic. A component nested in the forwarded children also receives props that read the row item (`<Mark tone={o.tone}>`) per row instead of the zero value.
  
  A `/* @client */` prop on a component inside a loop row — nested in a row component's forwarded children or in an element row (`<li><Mark tone={/* @client */ o.tone} /></li>`) — is now rendered at SSR whenever it can be lowered, as it already was outside a loop, instead of being dropped. One that can't be lowered is still left to the client without a diagnostic.
  
  A row-independent prop on either component that still cannot be lowered to a Go value now refuses with `BF101` instead of being dropped silently — but only when it is SSR data the component should have received: a prop whose name maps to a Go field, or a hyphenated one (`data-x`) that the component collects through a `...rest` spread. The following stay out of the constructor without a diagnostic, as they do outside a loop: a `/* @client */` prop that can't be lowered (the escape; one that can is now rendered at SSR instead of being dropped), `children` (delivered through the forwarded-children template), `ref`, event handlers (`on` followed by an uppercase letter), any other function-valued prop (an inline arrow or function, a signal setter, a local function or a const holding one), a hyphenated name on a component with no rest bag, and an imported value (`import { formatTone } from './format'`, a default import, or a member of a namespace import such as `utils.formatTone`) unless the component declares that prop as a primitive or an array, which can't hold a function. Props named like `only` or `once` are data, not event handlers: they are lowered, delivered per row, or refused like any other prop.
- 40067f6: A per-row prop routed into a child component's `{...rest}` bag inside a composite loop row (`<li><Badge title={row.label} /></li>` with `Badge` capturing `title` only through its rest binding) is now delivered on every row. Each component registers its own child shape from `generate()` (a same-file child previously had no `childComponentShapes` entry, so every prop on it fell onto the named-field path and was swallowed by the unknown-field passthrough), `loopRowChildPropOverrides` routes a rest-bag prop through `bf_with_bag` per row, and both `bf_with_bag` call sites patch every render-consulted bag field (`Rest` and any `Spread_N` an element spread of the same binding renders from). The `loop-row-rest-bag-prop-override` known-limitation entry and its render-divergence pin are removed; the `composite-row-child-rest-bag-prop` fixture is the regression test.
- 1a5096f: A child component prop whose value is a negation (`showPlaceholder={!value()}`, `{!open()}`, `{!props.v}`) now reaches the child at SSR. It used to be dropped from the generated constructor, so the child saw `false` regardless of the real value (for example, `SelectTrigger`/`ComboboxTrigger` never rendered `data-placeholder`), with no diagnostic. A negated form that still cannot be lowered now refuses with `BF101` instead of being dropped silently.
- 0b6e50d: A signal declared with a nullable type argument and a literal initial value (`createSignal<string | undefined>('one')`) now seeds its Props field from the literal at SSR. `convertInitialValue` unwraps a two-member `T | undefined` / `T | null` union to its non-nullish primitive for the literal-baking decision (the field stays `interface{}`-typed), so `title="one"` and the text `one` render on the server as on every other adapter instead of `nil`. The `optional-typed-signal-initial-value-dropped` known-limitation entry and its render-divergence pin are removed; the `signal-optional-init` fixture is the regression test.
- 7b8bab3: Declare the `signal-optional-init` conformance fixture as a known render divergence (`optional-typed-signal-initial-value-dropped`): a signal declared with a union type such as `createSignal<string | undefined>('one')` is typed `interface{}` and seeded `nil` in the generated Go props, so the server render drops the literal initial value. Declared, not fixed.
- 3efec55: A child-component prop written as a ternary with an `undefined` / `null` alternate (`tag={shown() ? tag() : undefined}`) that the child captures only through its `{...rest}` spread is now delivered: `emitChildField` bakes it as a constructor-time `interface{}` IIFE (`func() interface{} { if <test> { return <consequent> }; return nil }()`), so the server renders `tag="one"` while the branch is taken and no attribute otherwise, as every other adapter does, instead of `tag=""` on every branch. Scoped to rest-bag destinations (a named, concretely typed field keeps its existing lowering). The `child-prop-undefined-alternate-dropped` known-limitation entry and its render-divergence pin are removed; the `child-prop-rest-forward` fixture is the regression test.
- e089e98: Make the go-template BF101 for an untyped object-literal loop array name every cause it covers. When the rows share their keys, a field whose value type differs between rows is refused the same way as a nested object, a `null` or a non-identifier key. The message now says so, and its suggestion no longer tells you to use plain literals when they already are plain literals of different types. Both shapes (different keys, and an untypeable field) are now registered as `untyped-loop-array-no-row-struct` with pinned conformance fixtures.
- 2ca3aad: A static `.map()` loop over an untyped module-scope object-literal array (`const opts = [{ id: 'a', label: 'A' }, ...]`, with no `Opt[]` annotation), whose rows call a child component with forwarded JSX `children`, now renders at SSR. It used to render an empty loop with no diagnostic. When every row is an object literal with the same keys and scalar fields, the adapter synthesizes a Go struct for the row shape, the same way it already does for an untyped object-array signal. Otherwise the loop now refuses with exactly one `BF101` instead of rendering empty: rows whose keys differ are reported as not sharing one shape, and a field the adapter can't type (a nested object, a non-identifier key) is reported as such. A row with a spread, a shorthand property or a function value keeps its existing "computed value" `BF101`.
- 737ce71: Known limitations now live in an in-repo registry (`packages/adapter-tests/limitations/<id>.ts`) instead of the `known-limitation` GitHub label. `ConformancePin.issue` is replaced by the required `limitation` id, `unescapable` becomes a bare `true`, and `RenderDivergences` values cite a limitation id instead of a prose reason. Every adapter's `conformancePins` cites the registry accordingly.
- 4cec822: Register two more go-template limitations in the known-limitation registry, each with a reproducing conformance fixture: `client-only-loop-in-static-loop` (a `/* @client */` nested `.map()` inside a static outer loop row is refused with BF101; escape twins provided) and `loop-row-rest-bag-prop-override` (a per-row prop routed into a child's rest bag inside a composite loop row is silently dropped; declared as a render divergence).
- bcd37a7: A signal seeded through a member chain of a prop, at any depth (`createSignal(initial.label)`, `createSignal(initial.address.city)`, `createSignal(props.initial.items)`), now refuses to compile with `BF101` instead of silently baking a `nil` seed — text reads used to render empty, a conditional took its falsy branch, a loop rendered no rows, and forwarding the value to a child's typed prop made the generated Go fail to build, all with no diagnostic. Pass the value as its own top-level prop instead of reading it through another prop. Hono and the other eight DSL adapters already rendered this shape correctly and are unaffected.
- ffb1026: A component-body local bound to an opaque call (`const label = makeLabel(); {label()}`, or a library-returned accessor like `const posts = createQuery(...)`) invoked in text position now refuses to compile with `BF101` on every non-JS-runtime adapter, instead of silently lowering to a bare template-variable lookup with no backing value (an empty or failing render, with no diagnostic). Hono's real JS runtime keeps evaluating this shape correctly and is unaffected. Add `/* @client */` before the call to defer it to the client, or pre-compute the value in the backend.
- f68d4a4: Fix the `ref-callback-portal-content-inline-at-ssr` known limitation on the Hono adapter: a `ref` callback whose body calls `createPortal(el, document.body, { ownerScope })` (the pattern `dialog`/`dropdown-menu`/`popover`/`portal` use) is now recognized structurally by the compiler and the flagged element renders at its portal outlet (`<BfPortals />`) during SSR, matching where hydration's `createPortal` places it — so hydration is a structural no-op instead of a relocation. The client `isSSRPortal` guard also recognizes `bf-po` set directly on the element, not only a `bf-pi` wrapper ancestor. Every other template adapter still renders the flagged element inline (no SSR portal outlet yet) and is pinned with a `render-divergences.ts` entry citing the registry limitation.
- @barefootjs/shared@0.38.0

## 0.37.1

### Patch Changes

- 35208e3: Fix #2992: Go-template's cross-file type resolution no longer depends on file discovery/compile order. `GoTemplateAdapter.buildLocalTypeTables` previously populated its cross-file type registry only as a side effect of compiling the type's defining file, so a consumer resolved a borrowed type only when the definer had already compiled first — but `@barefootjs/vite`'s discovery pipeline sorts files alphabetically, not by import graph, so an unfavorably-named consumer (e.g. `App.tsx` importing from `Zebra.tsx`) silently fell back to `interface{}`/`nil`. A new `ensureCrossFileTypes` pre-pass resolves a not-yet-registered relative import by reading and analyzing the definer file directly (`resolveRelativeImportToFile`, newly exported from `@barefootjs/jsx`) before a consumer's own resolution runs, so resolution now depends only on the import existing on disk.
- ec766fa: Re-point stale closed-issue citations in `conformancePins` (#3030): the module-scope-helper-call refusal family's `unescapable`/`issue` fields formerly cited closed #2994/#3012 (and Go's closed #2266) now cite #3032, the issue tracking the still-missing corpus escape twin; Pebble's `module-const-loop-source-computed` pin now cites the open #2321 instead of closed #2946, matching every sibling adapter's pin for the identical fixture. Doc-only — no behavior change.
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
- f55e64d: Refuse a bare-name call to a module-scope helper (a `const` arrow or `function` declaration, or any other unregistered JS-only callee) in template position with a loud `BF101` diagnostic, instead of silently emitting broken template output. Previously this shape compiled clean and either rendered the slot empty and dropped every argument (ERB, Jinja, minijinja, Twig, Blade, Text::Xslate) or crashed template execution at render time (Go `html/template`, Mojolicious under Perl `strict`) — a real JS runtime (Hono SSR, CSR) is required to execute an arbitrary JS function reference, and none of these eight non-JS "Marked Template" adapters have one.
- Updated dependencies [231688e]
  - @barefootjs/shared@0.36.0

## 0.35.8

### Patch Changes

- 5186bd7: Fixes #2984: a client component importing both a child component and the child's own object-shaped prop type — then using that imported type as `createSignal<T>`'s type argument and passing the called getter to the child — compiled clean, but the generated parent lost the signal's Go type: `Data interface{}` seeded to `nil`, and the nested child was constructed with `Data: nil`, crashing on any field access (`nil pointer evaluating interface {}.Items`).
  
  Root cause: `typeInfoToGo`'s named-type ('interface') case only resolves a type name against `state.localStructFields`/`localTypeAliases`, which `buildLocalTypeTables` populates from `ir.metadata.typeDefinitions` — the CONSUMER file's own type declarations. A type the consumer only imports (never declares), like a child component's own exported prop-shape type, was never in that list and fell to the `interface{}`/`nil` external-reference fallback regardless of how many other components' shapes had already registered against the adapter (`registerChildComponentShape`).
  
  `GoTemplateAdapter` now keeps a small cross-file type registry (`crossFileTypeAliases` / `crossFileStructFields` / `crossFileTypeDefinitions`), populated as a side effect of `buildLocalTypeTables` for every component compiled so far in the build. When a consumer's own type table can't resolve a name locally, `buildLocalTypeTables` now also checks whether a RELATIVE import brought in a type another already-compiled component (most often a child component module, compiled first per the existing `registerChildComponentShape` ordering) registered under that name, and if so resolves the field to the real backed Go type instead of the external-reference fallback.
  
  This is scoped, not general: the registry only resolves a type once its DEFINING file has already compiled, which the real `@barefootjs/vite` pipeline does not guarantee — `discoverComponentFiles` walks the components dir and sorts filenames alphabetically, not by import graph, so a consumer whose filename sorts before its type's definer (e.g. `App.tsx` importing `Dashboard` from `Zebra.tsx`) still hits the original `interface{}`/`nil` fallback. Added a docstring pointer at the cross-file resolution loop and a pinned regression fixture (`packages/vite/src/__tests__/plugin.test.ts`'s `#2992: cross-file type resolution depends on file discovery order` describe block, driving the real `writeBundle` eager-compile pass rather than approximating file-discovery order by hand) asserting the current, incomplete output. Tracked as a `known-limitation` + `bug` in #2992.
- 06c3c4b: Fixes #2925: a local signal/memo getter passed to a plain child component's prop (`<Display value={count} />`, and identically `<Display value={{ v: count }} />`) compiled clean but rendered the field as Go's zero value — `NewCounterProps`'s constructor-time build of the nested `DisplayInput{...}` literal silently omitted `Value` instead of baking `5`.
  
  Root cause: the static constructor baker (`resolveDynamicPropValue`) only recognized the *called* getter form (`count()`); a bare, uncalled getter name matched no branch and the field was dropped. The object-literal-wrapped shape had a second, independent gap: `ChildComponentShape` only tracked *optional* object-typed child params for the map-literal bake path, but a *required* anonymous-object prop (`value: { v: () => number }`) lowers to a synthesized Go struct (#2674), not a map.
  
  Both shapes now resolve through the same constructor-time seeding a signal/memo's own top-level field already uses, and a required object-typed child param's struct-vs-map target is resolved from a shared naming decision (`planSynthPropStructs`) instead of guessed.
- bc23ee3: Repoints the `module-const-loop-source-computed` conformance pin's `issue` URL from #2946 (fixed, closed) to #2321 (the still-open "computed const as loop source can't be evaluated at SSR" design gap this fixture actually tracks). No behavior change — the BF101 refusal for a module-scope const computed via a function call is unchanged; only the tracking-issue attribution is corrected, per the `compat-issue-freshness` automation flagging the dangling link to a closed issue (#2967).
- @barefootjs/shared@0.35.8

## 0.35.7

### Patch Changes

- @barefootjs/shared@0.35.7

## 0.35.6

### Patch Changes

- e8cf360: Fixes #2943: a BODY-destructured prop's default (`function Foo(props: Props) { const { label = 'none' } = props; ... }`, renamed or not) now renders correctly on SSR across every backend, matching the parameter-destructured form (`function Foo({ label = 'none' })`). Previously `extractPropsFromTypeMembers` built `propsParams` purely from the TYPE annotation, with no notion of a body destructure's own default — every template-based adapter's presence-guard classification (`collectNullableOptionalProps` and its per-language equivalents) treated the prop as defaultless and OMITTED the attribute entirely when the caller didn't pass it, instead of falling back to the default the way Hono's real JS destructuring naturally does. A RENAMED default (`const { label: text = 'none' } = props`) was worse: it had no `propsParams` entry at all, so Jinja/Xslate/ERB/Blade/Twig/Rust read an undefined template variable unconditionally, Mojolicious fataled under Perl strict mode, and Go's Input struct had no field mapping for it — a `go run` compile error, not a soft divergence.
  
  Fixed at the source: the analyzer now overlays a body-destructure default directly onto `ir.metadata.propsParams` (an unrenamed default overlays the existing type-member entry; a renamed one ADDS a second entry carrying `sourceName`, so the original un-renamed prop stays correctly classified too) — the same shared `ParamInfo` every consumer (each adapter's SSR classification, `extractSsrDefaults`'s stash seed, the CSR-fresh-mount `template:` lambda) already reads for a parameter-destructured default. A previous, narrower workaround in `jsx-to-ir.ts` (`_destructuredPropInfoByName`'s overlay, added for #2934) is removed as redundant now that the default lives on `propsParams` itself.
  
  Two adapter-specific fixes were needed for the renamed+default shape: Hono's hydration-payload serialization now reads `props[sourceName ?? name]` instead of `props[name]` (a renamed synthesized entry has no real property under its local name), and Go's generated Input struct de-duplicates fields that share a caller-facing name, with an `interface{}`-safe fallback extraction for the case where the SAME underlying prop is also read bare elsewhere in the same component (which independently flips that field to a nillable `interface{}` type).
  
  Graduates the `body-destructured-props-live` fixture on all 8 non-Hono adapters (their `renderDivergences` pins are removed) and adds `body-destructured-prop-default-renamed`, a new fixture covering the renamed+default shape across all 9 adapters.
- 5c551d6: Pins a newly-discovered divergence on the `component-prop-bare-getter` conformance fixture (#2760): a plain (non-Context) child-component prop whose value is a local signal/memo getter compiles clean but renders empty on Go's real backend — `NewCounterProps`'s constructor-time build of the nested child's `Input` struct silently omits the field. Predates #2760 and reproduces identically with the object-literal-wrapped form; tracked at #2925.
- 0e30eb3: Fixes #2946: a `'use client'` component that declares a static array at MODULE scope and `.map()`s it directly — no `createSignal` wrapper in between — now renders its rows correctly on every adapter. Previously ERB, Jinja, Twig, Blade, Xslate, Rust (minijinja), and Mojolicious silently rendered the loop body empty, and Go template raised an execution-time `can't evaluate field ... in type ...Props` error; only Hono (the reference adapter) rendered correctly.
  
  Root cause: `resolveStaticLoopSource` (`packages/jsx/src/static-literal.ts`) — the one shared resolver every adapter's `renderLoop` consults to inline a `.map()` loop's array source as a native literal — deliberately excluded module-scope consts, on the theory that a separate seeding path (`ssr-defaults.ts` / Go's `convertInitialValue`) already handled them. That path only ever sees a module const through a `createSignal(...)` argument, never a bare `.map()` with no signal in between, so a directly-mapped module array was left completely unresolved.
  
  Fixed at the source: `resolveStaticLoopSource` now resolves a bare identifier bound to a local const's static initializer regardless of whether it's declared at module or function scope — the only remaining exclusions are a name shadowed by the enclosing loop scope, a non-literal (runtime-computed) initializer, and a const flagged `mutatedAfterDeclaration` (#2910 — its initializer would otherwise bake a stale snapshot). Each adapter's own "unresolvable local const" BF101 diagnostic is widened the same way, so a module-scope const computed via a function call (e.g. `const items = buildItems()`) now refuses loudly and uniformly instead of only being caught when declared inside the component.
  
  Adds `module-const-loop-source` (plain-element loop body) and `module-const-loop-source-child-component` (child-component loop body, exercising Go's per-item bake path) as new passing fixtures across all 9 adapters, plus `module-const-loop-source-computed` (BF101-pinned on the 8 non-Hono adapters) with its `/* @client */` escape twin `module-const-loop-source-computed-client`.
- @barefootjs/shared@0.35.6

## 0.35.5

### Patch Changes

- 94f4b3c: The Go template adapter now delivers a dynamic (non-bakeable) named jsx-children prop into a child component's rest bag — a prop the child only reads via its `{ ...rest }` binding rather than a declared param (e.g. `function Card({ children, ...rest }) { ... rest.header ... }`) — instead of refusing with a loud BF101. A new runtime helper (`WithBagEntry`/`bf_with_bag`, `runtime/bf.go`) sets one entry in the rest bag's `map[string]any` field on a per-call-site copy of the child's props, mirroring `WithProps`/`bf_with_props`'s existing per-declared-field delivery. The rest-bag field is also now emitted on both the child's Input and Props structs whenever the component destructures a rest binding at all, not only when it's also spread onto an element — a prerequisite gap the static bake path had too (#2805).
- 3772797: Follow-up to #2898's static-loop-conditional fix, found during code review: `elementAttrEmitter`'s boolean-HTML-attribute path (`disabled`, `checked`, `hidden`, etc.) also routes through the same `convertConditionToGo` method #2898 taught to consult `staticLoopItemStack` — so an item-bound boolean attribute (`disabled={item.disabled}`) inside a Go template adapter's per-item unrolled static loop row, previously a silent divergence with no test coverage, is now also fixed and pinned with a regression fixture (`static-loop-item-boolean-attr`). That fixture surfaces the same pre-existing Mojolicious/Xslate boolean-in-static-array limitation #2911 already tracks, pinned identically to `static-loop-item-conditional`.
- 16a23d1: The Go template adapter's static-array per-item unroll (`analyzeBakeableStaticElementLoop`, #2224) no longer refuses a `.map()` row that contains a conditional (`{cond ? <a/> : <b/>}`) alongside static siblings. A conditional whose branches are themselves foldable now bakes: an item-bound condition (e.g. `item.active ? ... : ...`) resolves to a per-item Go literal, and an item-independent condition (e.g. a signal call like `flag()`) falls through to the adapter's normal reactive lowering unchanged. Previously this shape fell through to a generic BF101 "computed loop array" refusal (#2898).
- 8dcbf3b: The Go template adapter's static-array per-item unroll (`analyzeBakeableStaticElementLoop`, #2224) no longer refuses a `.map()` row that contains a nested `.map()` over a per-item array (e.g. `item.children.map(child => ...)`). The analysis now recurses into a nested static loop, accumulating each level's item binding so arbitrarily deep static nesting bakes — previously this shape fell through to a generic BF101 "computed loop array" refusal (#2893).
- @barefootjs/shared@0.35.5

## 0.35.4

### Patch Changes

- @barefootjs/shared@0.35.4

## 0.35.3

### Patch Changes

- f57ae4c: Fix #2894 (go-template sibling of #2883): a `+` concat against a bare-props-form BODY-destructured, RENAMED prop (`const { fallbackLabel: skipLabel } = props`, the #2788 alias family) lowered to Go's numeric `bf_add` instead of `bf_concat_str`, because `collectStringValueNames`'s string-typed-name witness had no notion of this alias family. `bf_add` coerces both operands through `toFloat64`, so the string operand silently evaluated to `0` instead of concatenating. `collectStringValueNames` now also resolves this alias family via the shared `resolveBodyDestructuredPropAliases` helper, mirroring the fix already shipped for the Mojolicious adapter.
- @barefootjs/shared@0.35.3

## 0.35.2

### Patch Changes

- ecbf8b7: Fix #2857: a `.filter()` predicate that referenced a root-scope value through an alias — a signal-getter alias (`const items__alias = items`, #2813's family) or a bare-props-form body-destructured renamed prop (`const { children: kids } = props`, #2788's family) — emitted a Go struct field derived from the raw local/alias name (e.g. `.Kids`) instead of the field the aliased entity actually seeds (`.Children`). That field was never populated by `New<Component>Props`, so `html/template` panicked at render time with `can't evaluate field ... in type ...`.
  
  `renderFilterExprNode`'s `identifier` and `call` arms called `rootFieldRef` only for its BF101 registration side effect, then re-derived the emitted field name from the raw identifier instead of using `rootFieldRef`'s alias-resolved name. Both arms (and `rootFieldRef` itself) now share one alias-resolution helper (`resolveRootFieldAlias`).
  
  Fixing this also surfaced a second, adjacent bug in the same `identifier` arm: a bare (non-alias, non-signal) root-scope reference inside a filter predicate — a memo, a plain derived const, or a renamed prop destructure — emitted a bare `.Field` instead of the `$.Field` every `.filter().map()` loop's `{{range}}{{if}}` gate requires to escape the current loop item and reach the root struct. That's now fixed too, since it blocked this same fix's own regression fixture from passing on real `go run`.
- 9b90f35: Fix #2879: a `.filter()`/`.find()`/etc. predicate reading a bare-props-form prop DIRECTLY as a member access (`props.hiddenId`, no local destructure) compiled to a Go template that panicked at render time (`can't evaluate field Props in type ...`) instead of rendering. `renderFilterExprNode`'s `member` arm had no `propsObjectName` branch — unlike its sibling `renderConditionExpr`, which already flattens `props.x` onto the correct root-scope field — so `props.hiddenId` fell through to the generic "nested member access" recursion, which rendered `props` itself as an ordinary root-scope identifier (`$.Props`) and appended `.HiddenId`, reaching for a field the flattened Props struct never has (the real field is `$.HiddenId`).
  
  Fixed by mirroring `renderConditionExpr`'s `propsObjectName` branch in `renderFilterExprNode`'s `member` arm. Also extracted a shared `filterRootFieldRef` helper (the unconditional-`$.`-prefix + alias-resolution pattern already duplicated three times in this method for the `identifier`/signal/`call` cases, #2857) so the new branch reuses it rather than adding a fourth copy.
  
  The same gap exists in every other DSL adapter's filter `member()` emitter (mojolicious, erb, jinja, twig, blade, xslate, rust) — tracked separately as #2886 and pinned per-adapter in each `render-divergences.ts` against the new shared `filter-predicate-props-member` conformance fixture.
- 1863d7e: Fix #2862: a signal seeded from a bare identifier referencing a module-level const whose value is an array-of-objects or object literal (`const INITIAL: Row[] = [...]; createSignal(INITIAL)`) baked to `nil` (or the struct zero value for a scalar object const) in the generated `New<Component>Props` constructor instead of the const's actual literal value — real `go run` SSR rendered an empty list where Hono renders every row. Same family as #2794 (string/numeric module consts) and #2815 (boolean module consts), fixed by PR #2816, but neither of those per-type resolvers ever covered an array/object literal.
  
  Replaced the three separate per-type text-matching resolvers (`resolveModuleStringConst`'s numeric/boolean siblings) with one structural resolver, `resolveModuleConstAsGo`, dispatched off the const's `ConstantInfo.parsed` tree through the same `parsedLiteralToGo` door an inline `createSignal([...])`/`createSignal({...})` seed already takes — so a composite literal bakes through the identical, already-tested path regardless of whether it arrives directly or via a module-const alias hop. `resolveModuleStringConst` itself is unchanged (its fixed-point text resolution still covers a composed template-literal const that has no single structural literal to bake).
- 688ef61: Fix #2873: `%` (modulo) inside a ternary/`&&`/`||` condition (e.g. `class={i % 2 === 0 ? 'even' : 'odd'}`) compiled to a Go template that panicked at render time (`unexpected "%" in operand`) instead of rendering. `renderConditionExpr`'s binary-operator switch had no `%` case — unlike the general (non-condition) binary emitter, which already lowers `%` to the existing `bf_mod` runtime helper — so the `default` arm emitted a literal ` % ` into the generated template text, which `html/template` can't parse. The `.filter()`/`.find()`/etc. predicate emitter (`renderFilterExprNode`'s binary case) had the identical gap and is fixed the same way, mirroring the general emitter's `bf_mod` case in both places.
  
  Also fixed, surfaced while adding a `.filter()`-position regression fixture (pullfrog review, PR #2882): `renderFilterExprNode`'s binary case never parenthesized a compound operand (a nested binary result like `bf_mod .N 2`), unlike the general binary emitter's `wrapIfMultiToken` wrapping — so `.filter(row => row.n % 2 === 0)` emitted `eq bf_mod .N 2 0`, which `html/template` parses as `eq` called with 4 args including the bare function name `bf_mod` (invoked with 0 args instead of nested), panicking with `wrong number of args for bf_mod: want 2 got 0`. This was a pre-existing gap for `-`/`*`/`/` too, not just the new `%` case; now wrapped consistently for every arithmetic and comparison operator in that switch, mirroring the general emitter's pattern.
- @barefootjs/shared@0.35.2

## 0.35.1

### Patch Changes

- 09ac5a2: Drop the `issue:` citation on the `jsx-element-prop-ternary` / `jsx-element-prop-array` (BF021) and `namespace-import-primitive` (BF013) conformance pins. Both refusals were tracked by #2667 and #2771, which are now closed — the loud refusal is confirmed to be the permanent, intended behavior for both (not a tracked capability gap), so the stale closed-issue links no longer serve a purpose. No behavior change; comment/metadata only.
- 177bdb4: Fix #2863: a ternary (or `+`/`||`/`??` operand, or a `queryHref`-style helper argument) whose branch was a multi-part template literal (e.g. `` event.endTime ? `${event.time}–${event.endTime}` : event.time ``) emitted invalid Go template syntax — nested `{{…}}` action delimiters inside another action's pipeline argument list (`(bf_ternary … {{.Time}}–{{.EndTime}} …)`). `bf build` succeeded, but the generated `.tmpl` file failed `html/template.Parse` at Go application startup with `unexpected "{" in operand`.
  
  The Go adapter's ternary/operand lowering now folds a template literal used in this VALUE position into a single Go pipeline value via a left-folded `bf_concat_str` chain (the same runtime helper already used for JS string-concatenation `+`), instead of routing it through the TEXT-position `templateLiteral()` emitter (mixed literal text plus `{{…}}` action wraps), which is only safe when spliced directly into markup. A per-row child-component prop reading a multi-part template literal — previously refused outright with `BF101` — now lowers faithfully through the same path instead.
- @barefootjs/shared@0.35.1

## 0.35.0

### Patch Changes

- b1cfe57: Fix #2813: a `.map()` loop whose source is a local `const` alias of a signal getter (`const items__alias = items`) now renders correctly on every adapter, not just Hono. `ssr-defaults.ts` seeds the template stash under the alias name too (reusing `resolveGetterAliases`, the alias-hop walker #2778 introduced), and the Go adapter's `rootFieldRef` resolves a bare identifier/call through the same alias map before capitalizing it into a struct field.
- 9a794f9: Fix #2788: a bare-props-form component (`function Foo(props: Props)`) whose body destructures a prop under a different local name (`const { children: kids } = props`) now reaches SSR correctly on Mojolicious and Go instead of dying/failing template execution. Added `resolveBodyDestructuredPropAliases` (`props-binding.ts`), which recognizes the analyzer's `props.<key>` member-read shape for such a destructure and seeds/routes the local name alongside the caller-facing key.
- 3688ac9: Fix #2758 fallout: the Go adapter's `!` (unary not) lowering didn't parenthesize a multi-token argument the way `&&`/`||` already do, so negating a compiled `||` chain (e.g. `!(a || b)`, the new controlled-`<select>` no-match placeholder's `selected` condition) emitted `not or a b` — a Go `html/template` prefix call, which parses as `not` given 3 sibling args instead of 1 and fails with "wrong number of args for not: want 1 got 3". Both `!` emitters (the general expression emitter and the `{{if}}`-condition emitter) now wrap a multi-token operand in parens, matching the existing `&&`/`||`/comparison emitters' own convention.
- 728bb10: Fix the SSR-side twin of #2795's client-JS anchor-comment escape gap: the whole-item-conditional loop's `<!--bf-loop-i:KEY-->` anchor (#1665) spliced its user-controlled key raw into every adapter's own `comment(text)`/`bfComment` runtime primitive (`<!--bf-${text}-->`, no escaping of its own), so a key containing `-->` could close the comment early on initial server render, not just in the hydration template. The identical gap existed independently in all 7 distinct runtimes behind these 11 packages (PHP is shared by Blade + Twig; Perl is shared by Mojolicious + Xslate). Each gets a new `escape_comment_key` helper (Hono: `escapeCommentKey`) that stringifies the key with the runtime's existing JS-`String()`-equivalent and replaces every `-` with the visually-similar U+2010, the same reasoning and the same lossy, no-decode-needed substitution as the client-side `escapeCommentText` this PR's earlier commit added — nothing reads the key back out of the DOM on the SSR side either. Proven end-to-end: `loop-item-conditional`'s conformance fixture now uses a hyphenated key, with `expectedHtml` verified against the Hono reference adapter's actual (now-escaped) output.
- @barefootjs/shared@0.35.0

## 0.34.0

### Patch Changes

- 2dbffc8: Fix #2842: a registered lowering (`queryHref`, or any userland plugin) reached through a nested position — the `undefined`-alternate ternary attribute shape (`cond ? queryHref(...) : undefined`), a template-literal interpolation, or a nested ternary branch — now renders correctly instead of emitting invalid Go template syntax with no diagnostic. The shared ParsedExpr `call()` dispatcher now consults the lowering-plugin registry (the same registry the top-level attribute path already used), and the `undefined`-alternate omission shape additionally routes a `queryHref`-shaped consequent through the `bf_attr` whole-attribute bypass (#2743/#2841) inside its `{{if}}` wrapper, so it gets the same URL-context-escaping parity with the reference as every other `queryHref` position.
- 5528726: Fix #2743: `<a href={queryHref(base, {…})}>` on the Go adapter no longer diverges from the JS reference (Hono) when `base` contains non-URL-safe or multibyte bytes. `html/template` infers a URL context from the attribute name and percent-encodes the whole value there; the reference only HTML-escapes. A `queryHref`-produced (`query` guard-list) attribute value now emits the whole attribute via a new `bf_attr` runtime helper (`template.HTMLAttr`), the same technique `bf_spread_attrs`/`bfHydrationAttrs` already use to bypass html/template's contextual auto-escaping — keyed on the neutral `helper === 'query'` fact rather than the attribute name, so any URL-context attribute (`src`, `title`, …), not just `href`, gets the same byte parity.
- @barefootjs/shared@0.34.0

## 0.33.6

### Patch Changes

- 33a195f: Fix #2724: a bare `const x = y` alias hop between a prop and a keyed `.map()` of a child component (`const toggleItems__alias = toggleItems; toggleItems__alias.map(...)`) made the loop's array look, to `isArrayExprDirectPropRef` (jsx-to-ir.ts), like a local constant with no prop/signal origin. The loop was then misclassified `isStaticArray: true` and compiled to the static `qsaChildScopes`-based init path instead of `mapArray`. That static path's `renderChild()` calls carry no `bf-h`/`bf-m` scope-relationship attributes on a pure CSR mount (no existing SSR markup to hydrate against), so the row's child component never got `initChild`ed — its own signals and event listeners never wired up on the CSR-mount leg, even though hydration worked correctly.
  
  `isArrayExprDirectPropRef` now resolves a bare-identifier array expression through its alias-hop chain via the existing shared `resolveAliasOrigin` walker (`props-binding.ts`, already used for the rest/props-spread alias case), recognizing each hop as a direct prop binding either by name or by a `<propsObjName>.<key>` member access read off the constant's structured shape. Kept structural rather than switching to a regex-based check, since the same boolean also feeds `IRLoop.isPropDerivedArray`, which the Go adapter reads to decide whether a nested component's field is literally the loop's prop-sourced data.
  
  Found by the #2481 mutation sweep's `alias-props` mutation against the `toggle-shared` shared fixture.
- d32e897: Fix #2835: for a whole, non-destructured `(props: Props)` parameter, `isArrayExprDirectPropRef`'s same-name terminal check (`isDirectPropBindingName`, jsx-to-ir.ts) read `ctx.patterns.props`, which includes every one of `Props`'s type-member names regardless of whether that name is bound to anything in the current component. An unrelated module or local identifier that happened to share a name with a `Props` member (e.g. a module `const base = [...]` alongside `type Props = { base: T[] }`) was misclassified prop-derived by that name collision alone — reproduces with zero aliasing involved, and pre-dates #2724.
  
  `isDirectPropBindingName` now checks a new `ctx.boundPropNames` set (`boundPropLocalNames`, `props-binding.ts`) — the names the props parameter actually binds locally, empty for a whole `(props: Props)` parameter since its `propsParams` there are type-member names, not bindings. `ctx.patterns.props` itself is unchanged: it stays the wider set `isPropsReference`'s regex matching needs for `props.<key>` detection.
- @barefootjs/shared@0.33.6

## 0.33.5

### Patch Changes

- 651659a: Fix #2822: on every DSL (non-JSX-runtime) adapter, a client component referenced under an import alias (`import { Foo as Bar } from './Foo'`, `<Bar/>`) compiled with no diagnostics, but the SSR cross-template/partial call was built from the caller-LOCAL alias name (`Bar`) instead of the child's own DECLARED/exported name (`Foo`, what the child's own module registers its template under). This broke the call at runtime — confirmed on real Ruby ERB, Python Jinja2, Perl Mojolicious, PHP Twig, PHP Blade, Perl/Text::Xslate (which silently DROPPED the child, the worst variant), Rust minijinja, and Go `html/template`.
  
  This is the SSR-side counterpart of #2777 (fixed for the client-JS registry key in a prior PR): `initChild`/`renderChild`/`@bf-child:` emission was already correct, but each DSL adapter's own cross-template-call-name builder (`toTemplateName`-equivalent) was not.
  
  Exports `buildImportAliasMap` (local alias -> declared name, built from `ir.metadata.imports`) from `@barefootjs/jsx`'s public API — previously internal to the client-JS generator (`ir-to-client-js/component-scope.ts`) — so every DSL adapter package can build one alias map per compile and resolve `aliasMap.get(comp.name) ?? comp.name` at each cross-template-call-name site, rather than each adapter growing its own alias-resolution implementation (`CLAUDE.md`'s "one decision, two implementations" rule).
  
  The Go template adapter needed the widest set of fixes since `IRComponent.name` (the caller-local alias) also drives the parent-side `New<Name>Props`/`<Name>Input` constructor call, several cross-file shape lookups (`childComponentShapes`, `childContextConsumers`, `childDerivedFieldDeps`, `childPropFieldNames`, `childRepropsReady`), and the static-child struct field's Go TYPE (as opposed to its field NAME, which stays keyed by the alias — that field is parent-private and self-consistent). The adapter's own real-Go-backend test harness (`test-render.ts`) also had a latent bug in `collectImportedComponentNames`, which computed the "reachable child" set from the caller-local alias instead of the declared name — an aliased import's compiled artifact was silently excluded from the combined build even once the adapter itself emitted the correct declared-name reference.
  
  Graduates the `aliased-import-child-component` shared-corpus fixture (added alongside #2777) on all eight DSL adapters, each verified against its real backend (Ruby, Python, Perl, PHP x2, Rust/cargo, Go), closing #2822.
- 27f0378: Fix #2794: a signal seeded from a bare identifier referencing a module-level const (`const PAYLOAD = 'hello'; createSignal(PAYLOAD)`) baked to `nil` in the generated `New<Component>Props` constructor instead of the const's literal value — the analyzer types this signal `unknown` (it never chases an identifier to its declaration), so none of `convertInitialValue`'s typed branches ever saw it. `resolveModuleStringConst` already existed on the adapter for exactly this resolution (used by `template-interp.ts` for live template expressions) but wasn't wired into the signal-baking path; it's now checked in `convertInitialValue`'s bare-identifier branch, after the destructured-prop lookup so a same-named prop still shadows the const.
  
  Also fixes the same gap for numeric (`resolveModuleNumericConst`, which existed but wasn't exposed on the adapter's emit-context seam) and boolean (`resolveModuleBooleanConst`, newly added) module consts — the identical resolver-not-wired shape on two more literal kinds, filed and fixed together as #2815 rather than left as a follow-up. The three-way `.find(` lookup they'd otherwise each need is shared through one `findModuleConst` helper, keeping `binding-scope-ratchet.test.ts`'s shrink-only floor for this file flat.
  
  Graduates the `textarea-row-breakout` render-divergence pin.
- 43af9e7: Fix #2800: a signal seeded from an untyped array-of-objects literal only synthesized a Go struct when every property was scalar (`synthesizeStructFromSignal`) — a property that was itself an array of object literals (`children: [{ id: 10, label: 'Alpha-child' }]`) made the whole synthesis bail, so the signal baked to `nil` and the nested loop over it (`row.children.map(...)`) read a Go zero value on real Go instead of the seeded rows.
  
  `synthesizeStructFromSignal` is now a thin validation wrapper around a new recursive `synthesizeStructsFromElements`, which classifies each property across all rows as scalar or nested-array-of-objects, recurses on the flat concatenation of a nested-array property's elements to synthesize that level's struct first, and returns the full nested-first list of structs (each pushed through the same `registerSynthStruct` door #2674 uses for anonymous-object synthesis) — so `structPropertyType` (`parsed-literal-to-go.ts`) can resolve a nested array field's declared element type and `parsedLiteralToGo` bakes it as a properly-typed nested slice literal instead of deferring. Recursion has no depth limit; a shape inconsistency at any level (mixed scalar/nested-array across rows, a differing key set, an empty array) still bails the WHOLE synthesis to `nil`, same as before — partial synthesis buys nothing since `parsedLiteralToGo`'s array branch already defers the entire array on any one element's failure.
  
  Graduates the `nested-loop-ref-const` render-divergence pin.
- 5cc2562: Fix #2700: a `derived`-classified signal seeded from an object literal that references a live prop/signal (`createSignal({ ...base, done: true })`) silently kept the field's Go zero value in the SSR template whenever the constructor-time baker (`convertInitialValue`) couldn't reproduce it — that baker is static-only (identifier/member/call operands defer, `parsed-literal-to-go.ts`'s own docstring), so `merged().id` / `merged().done` reads on real Go always saw the zero value with no diagnostic at all.
  
  The adapter now refuses this shape loudly with `BF101` instead: `rootFieldRef` (the single door every SSR template read of a root-scope field passes through) records which fields the template actually reads, and `generateNewPropsFunction`'s signal loop consults that record — after `generate()` has rendered the template — to fire only when the deferred bake is ACTUALLY read (a signal that only feeds a JSX spread bag, which bakes through its own `.Spread_<slot>` route, is unaffected) and only for a `derived` step with a non-empty free set (a fully-static object literal is a separate, untracked silent-divergence shape left for its own issue, not silently widened into this fix). A verified-working `/* @client */` escape twin (`signal-object-spread-init-client`) exists, so the refusal is `/* @client */`-escapable per policy.
  
  No memo-side counterpart: the analyzer deliberately never attaches a structured `parsed` tree to an object-returning memo body, so there's no structural handle to reach this check for a memo without re-parsing source text, which the repo's own conventions rule out — #2700's own reproduction and fixture are signal-only.
  
  Reclassifies #2700 from `bug` to `enhancement` (the divergence is now a loud, escapable refusal rather than a silent wrong render) and graduates the `signal-object-spread-init` render-divergence pin.
- @barefootjs/shared@0.33.5

## 0.33.4

### Patch Changes

- 64167d2: Fix #2746/#2703: a named jsx-children prop (a JSX-valued prop other than the reserved `children`, e.g. `header={<strong>Title</strong>}`) whose value contained a template action that couldn't be baked into a static Go string was silently dropped — no struct field, no diagnostic. The bake chain (`extractTextChildren` → `extractHtmlChildren` → `extractScopedHtmlChildren`) now raises `BF101` when all three attempts fail, since named jsx-children props have no dynamic-delivery route on this adapter yet (only the reserved `children` slot does).
- 8687fe3: Fix #2703: a named jsx-children prop (a JSX-valued prop other than the reserved `children`, e.g. `header={<strong>Title</strong>}`) whose value couldn't be baked into a static Go string now renders correctly instead of refusing with `BF101` — the dynamic-delivery route the reserved `children` slot already had (`bf_with_props` + `bf_tmpl` companion defines) is extended to named props.
- c8b598d: Fix two review-caught gaps in the named-prop dynamic-delivery route added for #2703: `bf_with_props` now targets the child's LOCAL destructured field name instead of the bare JSX attribute name (a child that aliases the prop, e.g. `function Card({ header: h })`, would otherwise silently drop the dynamic value), and a prop routed into the child's rest bag (no declared param at all) now refuses loudly with `BF101` instead of silently no-op'ing through `bf_with_props`'s unmatched-field passthrough (tracked as a capability gap in #2805).
- 12a3b3b: Fix a latent SSR-emission bug in the per-item start marker for multi-root Fragment loop bodies (#1212): both adapters called `bfComment('bf-loop-i')` / `` {{bfComment "bf-loop-i"}} `` even though `bfComment` itself already prepends `bf-`, doubling the prefix to `<!--bf-bf-loop-i-->` instead of the correct `<!--bf-loop-i-->` the client runtime and every other adapter's whole-item-conditional anchor (`bf-loop-i:KEY`) already use. No prior fixture exercised `bodyIsMultiRoot` on either adapter, so this went unexercised until #2763's fragment-bodied-keyed-loop fixture was the first to combine a multi-root Fragment row with an SSR render on these adapters, surfacing it as a byte-for-byte `expectedHtml` mismatch.
- @barefootjs/shared@0.33.4

## 0.33.3

### Patch Changes

- da77d25: Collapse the row-key attribute (`data-key` / `data-key-N`) onto one IR-resolved field, `IRElement.keyAttr`, fixing #2753's two measured shapes: the client runtime stamping a positional-index `data-key` onto an unkeyed loop's rows that SSR never emits (Shape A), and the client stamping a second, plain `data-key` alongside SSR's depth-suffixed `data-key-N` on a nested loop's rows (Shape B).
  
  `IRElement.keyAttr` replaces the `carriesDataKey` boolean (#2732/#2744) and is now the single decision every adapter and the client runtime reads, resolved once in `jsx-to-ir.ts`:
  
  - Mechanism 1 (`applyLoopKeyAttr`): an element directly inside a `.map()` this component compiles inline gets `{ name: keyAttrName(loop.depth), value: <the key expression> }` — absent entirely for an unkeyed loop.
  - Mechanism 2 (`resolveRootKeyAttr` + the existing `markDataKeyCarrier`): one of this component's own possible render roots (a plain element/if-statement-branch root, or a `needsScopeComment` fragment's first eligible element) gets `{ name: 'data-key' }` (no local value) to relay a key its OWN caller supplies at runtime.
  
  All 9 SSR adapters now emit from `element.keyAttr` alone. Deleted per-adapter duplication this replaces: Hono's `loopKeyStack` (a mutated stack of loop keys) and its parallel `carriesDataKey`/`__dataKey` branch; every one of the other 8 adapters' `currentLoopKeyDepth` field (Go template: `loopKeyDepthStack`) and their `attr.name === 'key'` rewrite in `renderAttributes`; and the `rootScopeNodes`/`collectRootScopeNodes` duplication (byte-identical across 8 `lib/ir-scope.ts` copies) that fed each adapter's own `carriesDataKey` gate — that walk now lives once, in `jsx-to-ir.ts`'s `resolveRootKeyAttr`.
  
  On the client runtime side (`map-array.ts`, `map-array-lazy.ts`, `component.ts`), every `data-key` stamp is now gated on the loop actually being keyed (`getKey` non-null) and reads/writes the SAME compiler-resolved attribute NAME (a new `keyAttrName` parameter, defaulting to `'data-key'` so every depth-0 call site is unchanged) instead of a hardcoded `BF_KEY`. An unkeyed loop's rows are never touched at all — `mapArray` keeps positional identity in its own `scopes` Map. The stale hydration-detection check this replaced (`!existingRanges[0]?.primaryEl.hasAttribute('data-key') || scopes.size === 0`) was already vacuous (`scopes` is always empty the one time that line runs); the new signal is simply `existingRanges.length > 0`.
- 82c3b11: Restore the caller-key relay (`IRElement.keyAttr`, #2753's "mechanism 2") on components whose root is a `<Ctx.Provider>`.
  
  `resolveRootKeyAttr` looked for the component's render root by walking down from the IR root through `element` / `if-statement` / `fragment` and stopping at anything else. A provider is none of those, but `transformProviderElement` passes `ctx.isRoot` through to its children — so the element under the provider IS a render root, carries `needsScope`/`bf-s`, and the walk never reached it. Every adapter then emitted that root without the relay, and a caller rendering such a component as a keyed loop row got a row with no key attribute for `mapArray` to reconcile against.
  
  The relay is now resolved by testing `needsScope` throughout the tree rather than by an enumeration of the constructs `ctx.isRoot` passes through, which is the same predicate the reference adapter applied at emit time before the decision moved into the IR, and matches the client runtime's own CSR half (`renderChild` / `materializeComponent` splice `data-key` onto the rendered markup's first element whatever wrapper nodes sit above it).
  
  Affects every provider-rooted component, including `select`, `popover`, `accordion`, `carousel`, `combobox`, `command`, `dropdown-menu` and `radio-group`. The DSL adapters had never emitted the relay for this shape; Hono had, and regressed when the decision was centralized.
- Updated dependencies [da77d25]
  - @barefootjs/shared@0.33.3

## 0.33.2

### Patch Changes

- c44edaf: Honour `IRElement.carriesDataKey` in the eight non-Hono adapters. The #2732 fix taught the compiler to mark the element a fragment root's `data-key` belongs on, but only `hono-adapter.ts` read the flag; every other adapter still gated `data-key` purely on `rootScopeNodes.has(element) && element.needsScope`, which is false for a fragment root's wrapped child by construction. A fragment-rooted keyed loop row therefore lost its key in eight of the nine backends — the same silent divergence #2732 fixed for Hono, left in place everywhere else.
  
  `carriesDataKey` is an independent reason to emit, not a refinement of the root-scope test, so the condition is widened rather than replaced.
  
  go-template needs one extra guard the other adapters do not. It bakes a hoisted children value into a static Go string, and `extractScopedHtmlChildren` rejects any surviving `{{` action as "genuinely dynamic" — so a `{{if .BfDataKey}}` emission there made the bake return `null`, whereupon the caller dropped the field silently (#2746). A `bakingStaticChildren` flag suppresses only the `carriesDataKey` emission during that bake: `data-key` is a keyed-loop-row contract, and a value baked into a caller's props at compile time is by construction not a loop row.
- @barefootjs/shared@0.33.2

## 0.33.1

### Patch Changes

- @barefootjs/shared@0.33.1

## 0.33.0

### Patch Changes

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
- @barefootjs/shared@0.33.0

## 0.32.0

### Patch Changes

- 648be50: The `bf-p` hydration-props attribute now carries only what the caller actually passed, matching the reference (Hono) adapter, instead of every declared prop at its zero/defaulted value.
  
  Every generated `<Name>Props` struct now has a `BfCallerProps map[string]interface{}` field (`json:"-"`), populated by `New<Name>Props` with exactly the caller-supplied, caller-facing keys and their RAW (undefaulted) values: a required prop is always included; an optional prop whose Go type is nillable (`interface{}`, `map[string]interface{}`, or a slice) is included only when the caller actually supplied it (`in.X != nil`). The runtime's `BfPropsAttr` and `ScopeComment` (fragment-rooted scopes) now marshal this map instead of the whole struct when it's present, falling back to the old whole-struct marshal for hand-built `Props` values or code generated before this field existed.
  
  This closes three previously-silent divergence classes:
  
  1. **Baked author default.** `function C(props: { x?: number }) { createSignal(props.x ?? 7) }` called with no `x` used to serialize `{"x":7}` — the author's fallback, indistinguishable from a caller who explicitly passed `7`. Now: `{}`.
  2. **`null` for an omitted optional.** An optional prop with no default (`label?: string` used only in a text position) used to serialize `"label":null` for every render, present or not. Now: the key is absent unless supplied.
  3. **Zero value for a required prop.** Already correct for required scalars in isolation, but co-mingled with (1) and (2) made every bf-p payload noisy — every declared prop showed up, supplied or not.
  
  Verified against the `hydration-props-inventory` oracle (`packages/adapter-tests/src/hydration-props-inventory.ts`, reference = Hono) across the full 334-fixture JSX corpus, run for real against Go 1.25.6: `value-mismatch` divergences (a paired bf-p occurrence with differing content) dropped from 22 to 15, and fully-matching occurrences rose from 147/316 to 154/316 compared. No fixture that matched before this change lost a key the reference carries. Every fixture named in #2684's original measurements (`signal-default-from-jsx`, `nullish-coalescing-jsx`, `toggle`) now lands on its reference payload, modulo the pre-existing, separately-declared `children` exclusion (#1952).
  
  The residual 15 `value-mismatch` fixtures split into five named, documented buckets — none chased further in this change:
  
  - **`children` exclusion (#1952, a separately-declared position):** `button`, `toggle`, `label`, `kbd`.
  - **Concrete-typed optional props:** `conditional-return-button`, `switch`, `checkbox`, `textarea`, `branch-local-filter-join`. A prop declared optional in TypeScript but never consumed in a shape `resolvePropGoType` flips to a nillable Go type (a string-union alias, a boolean/string used only inside a class-composition helper or a spread-conditional attribute, or a type inherited through an unresolved external `extends` clause, e.g. `textarea`'s `rows`/`describedBy` via `TextareaHTMLAttributes`) has no Go-level way to distinguish "omitted" from "explicitly the zero value" — it's included unconditionally, same as a required prop.
  - **Nested Props-struct arrays:** `toggle-shared`. A static or prop-derived child-component loop whose reshaped array field keeps a real `bf-p` tag (most commonly when the array field's Go name collides with its own driving prop's, `toggleItems` → `ToggleItems`) still marshals each item via the OLD whole-struct path: the sidecar substitution above is a single-level `BfPropsAttr`/`ScopeComment` reflection, not a recursive rewrite of `encoding/json`'s struct marshaling, so an item's own baked defaults/nulls/zero-values are unaffected. Recursing into this would need either a generated `MarshalJSON` per `Props` type or a runtime array-flattening helper — out of scope here.
  - **NEW defect found, not part of this issue — prop type widened by a signal derivation bakes an extra field into the hydration payload:** `todo-app`, `todo-app-ssr`. `createSignal((props.initialTodos ?? []).map(t => ({...t, editing: false})))` makes `buildPropTypeOverrides` widen the PROP's own Go type (not just the signal's) to the signal's shape-widened element type, so `initialTodos`'s Input/Props field itself gains the signal's extra `editing` field — baking `"editing":false` into every item regardless of what the caller passed. Reported, not fixed here; this is a type-resolution issue upstream of `emitCallerPropsInit`, in `buildPropTypeOverrides`.
  - **NEW defect found, not part of this issue — nested loop-datum objects lose their camelCase json tags:** `nested-loop-outer-binding`, `nested-loop-triple-depth`, `nested-loop-tail-content`. These embed as untagged Go struct fields (`Name`, `Items`, …) that marshal under their raw PascalCase identifiers instead of the camelCase keys the reference uses (`name`, `items`, …) — a pre-existing tagging gap in the loop-datum-field codegen path, unrelated to caller-vs-defaulted value selection.
  
  A separate, pre-existing architectural difference (not introduced or fixed by this change, and not gated on emptiness deliberately — see `BfPropsAttr`'s doc comment): go-template emits `bf-p` unconditionally for every root component, while Hono only does so for a client-interactive root component with at least one client-tracked prop declared, so a component with zero declared props (or none read by client init code) still renders a literal `bf-p="{}"` on go-template where Hono renders no attribute at all. Functionally equivalent at hydration time (`parseProps(null)` and `parseProps("{}")` both resolve to `{}`), but a real byte-level difference worth tracking separately.
- bbfa931: Fixed a silent SSR/CSR divergence (#2683): a signal initialized from a non-idempotent derivation of a prop with the same name (`const [count, setCount] = createSignal((props.count ?? 1) * 2)`) used to render the RAW caller-supplied prop instead of the derived value.
  
  The props-struct emitter (`generateNewPropsFunction` in `go-template-adapter.ts`) shares a single Go struct field between a prop and a same-named signal — the signal's own initializer loop is skipped once a field of that name has already been emitted as a prop field. That skip was keyed purely on the NAME collision, never on whether the presence-check fold (`extractPropFallback`, which only recognizes `props.X ?? <literal>` at the top level) actually matched the signal's initializer. For a derivation like `(props.count ?? 1) * 2` the top level is `*`, not `??`, so the fold correctly declined — but the skip fired anyway, leaving the shared field holding the unmodified `in.Count`. Caller passes `count: 5`; SSR rendered `5`; the correct value is `10`.
  
  The fix composes two lowerings that already exist rather than adding a third: when a signal's field name collides with its prop's, and the signal's (seed-plan-resolved) initializer is `(props.X ?? <literal>) <op> <int>`, the embedded `props.X ?? <literal>` subtree is folded via the SAME presence-check pattern the idempotent case already emits (`var count int = 1; if in.Count != nil { count = bf.ToInt(in.Count) }`), and the surrounding arithmetic — the same `<ref> <op> <N>` shape the memo-computation emitter already supports for a bare `props.X <op> N` — is composed back on top for the shared field's assignment (`Count: count * 2`). The collision also flips the field to the established nillable `interface{}` representation (#2248), the same flip an ordinary `??`-consumed optional prop gets, so an absent prop (`nil`) stays distinguishable from an explicit `0` — both boundary cases now render correctly (absent → `2`; `count: 0` → `0`). `BfCallerProps` (#2684) is untouched and keeps carrying the raw caller-supplied value, never the derived one.
  
  Deliberately narrow: only the exact composed shape (`(props.X ?? <literal>) <op> <int>`, non-negative integer operand) is lowered this way — anything else keeps today's raw-passthrough behavior. A differently-named signal deriving from the same prop (no field-name collision — its own dedicated field, not shared with the prop) is untouched, byte-for-byte, by this change; so is the idempotent-fold case and required-prop handling.
  
  Two previously-pinned `renderDivergences` fixtures graduate into regression tests: `signal-prop-same-name-derived` and `signal-prop-same-name-via-const-derived` (the latter reaching the same collision through a component-scope `const` hop, resolved via the #2685 SSR seed plan).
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
- f273996: The `bf-p` hydration-props attribute no longer co-boards component-internal state: signal fields, memo fields, `useContext` consumer fields, prop-derived nested-component-loop array fields, and top-level JSX-spread slot fields are now tagged `json:"-"` in the generated Go `Props` struct, so `encoding/json.Marshal` skips them the same way it already skips derived-const fields, static child instances, `children`, `SearchParams`, and `BfDataKey` (the `ScopeID` precedent from #2668).
  
  None of these categories have a client-runtime reader. Signals and memos are re-derived client-side from the same prop reads their own initializer/body performs (`createSignal(_p.x ?? 7)`, a memo closure) — never read back as `_p.<signalGetter>` or `_p.<memoName>`. Context-consumer fields are an SSR-only resolution of the enclosing `Provider`'s value; the client's own `useContext` re-resolves from the DOM-scoped provider registry at hydration, never from `_p.<contextField>`. A prop-derived dynamic loop's nested-array field (`props.items.map(item => <Child/>)`) is a reshaped COPY of the driving prop built for SSR's `{{range}}` — the client's `mapArray` re-derives every row straight from the real prop field (`_p.items`), which already carries a real json tag from the props loop. Spread-slot fields (`{...rest()}` on an intrinsic element) resolve the spread's attrs into the rendered HTML at SSR time; no client code reads `_p.Spread_<slotId>` back out.
  
  Two categories are deliberately left alone. A signal-backed dynamic loop (`nested.isDynamic && !nested.isPropDerived`, e.g. a `.map()` over a signal/memo array) already emitted `json:"-"` before this change and needed no further work. A **static** nested-component-loop array (`!nested.isDynamic`, e.g. a component-scope array that isn't a literal baked at compile time) keeps its real tag: unlike the prop-derived case, this data can be non-literal, request-time `Input` the caller supplies with no prop-field twin the client could fall back on. And declared PROPS themselves are never touched, even when a signal's default value happens to derive from one (`createSignal(props.x ?? 7)` still emits a real `x` field) — the client reads that field directly, so removing its tag would break hydration outright, not just trim the payload.
  
  One more carve-out inside the prop-derived-loop case, caught by the oracle rather than guessed up front: when the nested-array field's Go name collides with its own driving prop's Go name (a prop named `toggleItems` driving a `.map()` into `<ToggleItem>` both capitalize to `ToggleItems`), `emitPropsDataFields` already shadows the prop's own field entirely to avoid a Go redeclaration — so in that specific case the nested-array field is the ONLY struct field carrying that prop's data, and it keeps a real tag. The shadow check unions both the local and caller-facing (aliased) prop names, mirroring the existing `isNestedArrayShadowed` check the props loop itself runs.
  
  Verified against the `hydration-props-inventory` oracle (`packages/adapter-tests/src/hydration-props-inventory.ts`, reference = the Hono adapter) across the full 331-fixture JSX corpus, run for real against a downloaded Go 1.25.6 toolchain (`GOTOOLCHAIN=go1.25.6`, the escape hatch `test-render.ts` already documents for a host whose system Go is older — this sandbox's is 1.24.7): fixtures with a fully-matching `bf-p` payload against the Hono reference went from 98/313 to 121/313, and `value-mismatch` divergences (payload present on both sides but with different keys) dropped from 68 to 45. A key-level diff between the before/after inventories confirms every key removed by this change falls into one of the categories above, and — the property that actually matters — no fixture lost a key the reference carries in the final state (the `toggleItems` collision above was caught and fixed via exactly this check, before it could ship). The residual 45 `value-mismatch` fixtures are a separate, pre-existing defect: Go's generated `Props` struct always serializes every declared prop field with its zero value, while the JS reference only serializes props the caller actually passed — unrelated to internal-state co-boarding and out of scope here.
- ab7a159: Fix `go-template`'s props-struct field-default baking for a signal initialized through a component-scope `const` hop from a same-named prop:
  
  ```tsx
  'use client'
  import { createSignal } from '@barefootjs/client'
  export function C(props: { label?: string }) {
    const mid = props.label
    const [label, setLabel] = createSignal(mid ?? 'Default')
    return <span>{label()}</span>
  }
  ```
  
  An absent `label` prop rendered empty instead of falling back to `'Default'` — the direct form (`createSignal(props.label ?? 'Default')`) already worked (#2669/#2683), but the const hop defeated it on go-template specifically, even after `#2685`'s `computeSsrSeedPlan` fix (`resolveThroughLocalConsts` in `packages/jsx/src/ssr-seed-plan.ts`) taught the shared seed plan to see through the hop.
  
  The remaining gap was go-template-side: `extractPropFallbackFromParsed` (structural `props.X ?? <literal>` recognizer feeding the props-struct constructor's field-default baking) and `collectNullishConsumedPropNames`'s signal-seed loop (decides whether the field needs the `interface{}` nil-vs-zero-value flip, #2248) both matched against the signal's own best-effort `parsed` tree — `mid ?? 'Default'` — never the const-inlined form `computeSsrSeedPlan` already computes and attaches at `ir.metadata.ssrSeedPlan`. `mid` is a bare identifier, not `props.<name>`, so both matchers silently declined and the field kept Go's `""` zero value.
  
  Fixed by threading the seed plan's already-const-hop-inlined `ParsedExpr` (its `derived` step for the signal) through both matchers instead of the signal's raw `parsed` — a single shared `resolveSignalParsedThroughSeedPlan` helper (`packages/adapter-go-template/src/adapter/lib/compile-state.ts`) so the two matchers can't drift from each other again. Fixing only the fallback-var extraction and not the nullish-consumed classification left the two disagreeing on the const-hop shape: the field-default baked in correctly for an ABSENT prop, but the field stayed a concrete (non-`interface{}`) Go string, so the fallback's zero-value conflation (an accepted trade-off for the direct form's own field, where `interface{}` already made "absent" distinguishable from an explicit `""`) newly swallowed an EXPLICIT empty-string prop into the const's default too. Both matchers now resolve identically, so the const-hop shape gets the same nil-vs-zero-value handling as the direct form.
  
  The `-derived` (non-idempotent, self-referencing) sibling shapes stay pinned per #2683/#2684 — this fix is scoped to the idempotent const-hop fold only.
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

- 5b08e1f: The `bf-p` hydration-props attribute no longer includes the component's internal scope id (Go: the `ScopeID` struct field, previously serialised as `scopeID`; ERB/Jinja: a `scope_id` dict key). It has no client runtime consumer — the shared client runtime's only `bf-p` parser reads scope identity from the `bf-s`/`bf-h`/`bf-m` attributes, never from the JSON payload — so this was dead weight on every hydrated request and a payload shape that diverged from the reference Hono adapter. User-declared props in `bf-p` are unaffected.
- abe5d6f: Fixed the conformance test harnesses (`test-render.ts`) so every adapter now actually exercises `props_attr`'s `bf-p` hydration-props contract during SSR rendering, matching production's `Renderer.renderComponentInto` (Go) / `_props` accessor (ERB, Jinja, Mojolicious): previously none of these harnesses seeded the caller-facing props the way a real route handler does, so `bf-p` was silently absent from every rendered fixture regardless of what the adapter itself emitted. No adapter runtime behavior changed — only the harness code used by the test suite.
- 42d9cd4: Go adapter synthesizes named structs for anonymous object types instead of leaking Go-cased map keys into the hydration payload (#2674)

  Any object type with no name — an inline array-element type (`items: { id: number; tags: string[] }[]`) or an anonymous object property nested inside a named type (`type Row = { id: string; user: { name: string } }` → `Row.user`) — used to fall through `typeInfoToGo`'s `'object'` case to `map[string]interface{}`, and the adapter deliberately baked those map keys PascalCase (`bakeInlineObjectAsGoMap`, #2087/#1487: `html/template`'s dot access on a map does an exact-string `MapIndex`, so `.User.Name` only resolves against a literal `"Name"` key). SSR rendered correctly off that convention, but `BfPropsAttr`'s `json.Marshal` ships the SAME map, so the hydration payload carried Go casing — measured `{"users":[{"Name":"Ada"}]}` instead of the reference `{"users":[{"name":"Ada"}]}` — across dozens of fixtures in the bf-p inventory.

  A new pre-pass (`emitSynthPropStructs`) recursively walks every user `TypeDefinition`'s properties and every props param's own `TypeInfo` tree, synthesizing a deterministically-named, json-tagged struct for each anonymous object type it finds (`<Component><Prop>Item` for an array element, `<Parent><Prop>` for a nested property — chaining for further nesting), and registers it the same way a named type registers. `typeInfoToGo`'s `'object'` case now returns the synthesized struct's name instead of the map fallback, so the value bakes through the normal typed-struct-literal path and `json.Marshal` produces the correct camelCase payload. A synthesized name that collides with an existing local type gracefully falls back to the historical map convention for that one type — SSR stays correct, only the hydration-payload fix doesn't apply to it.

  **Compatibility**: an affected `Input` struct field's Go type changes from `map[string]interface{}` / `[]map[string]interface{}` to the synthesized struct / a slice of it. A hand-written Go caller using the previously undocumented PascalCase-map convention for one of these fields fails **at compile time** (a clear, loud signal), trading an undocumented broken-hydration contract for a typed one — the same tradeoff #2525's Input-struct caller-key fix made.

  Also fixes a latent gap the wider synthesis surfaced: a signal seeded from a props array via a shape-widening `.map()` transform (`createSignal<Todo[]>((props.initialTodos ?? []).map(t => ({ ...t, editing: false })))`, where `Todo` carries an extra field beyond the prop's own shape) could disagree with the prop's now-independently-resolved concrete type and fail to compile; `buildPropTypeOverrides` now reconciles a concrete-but-disagreeing prop/signal type pair the same way it already reconciled a generic one.

  - @barefootjs/shared@0.31.9

## 0.31.8

### Patch Changes

- @barefootjs/shared@0.31.8

## 0.31.7

### Patch Changes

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

- a2f0a84: Fixes a `Record<string, T>` prop compiling to an invalid Go slice field when its name pluralizes into a same-named `/* @client */` child-component loop (#2627, e.g. a `tags: Record<string, T>` prop alongside a `{/* @client */ entries.map(([id, t]) => <Tag .../>)}` loop, where `entries` is itself derived from `Object.entries(props.tags)`, not a direct prop reference).

  Root cause: the Input/Props/NewProps struct generation treated ANY same-named child-component loop as "subsumed" by the prop and dropped the prop's own field in favor of a synthesized `Tags []TagInput` array field — correct when the loop ranges directly over the prop (`props.rows.map(...)`), but wrong here, where the loop's array is a client-only-deferred computed local with no Go-side value to seed that field from at all. The result was either a duplicate Go struct field (compile error) or the prop's own field silently disappearing, so the caller-supplied `map[string]any` value had no matching field to assign into.

  Fix: the nested-array "shadow" now only applies when the loop is genuinely prop-derived, and a clientOnly loop whose array is neither a signal/memo nor a direct prop reference is excluded entirely from Input/Props/NewProps codegen — the SSR template never references it (`renderLoop`'s clientOnly branch emits only marker comments), so the client computes everything from the prop's own value, which now keeps its own field and type.

  Graduates the `static-array-from-props-with-component-client` render divergence and the matching `unescapable` pin on `static-array-from-props-with-component` — the escape is now verified working on go-template like every other adapter.

- 93f83cc: Removes the `unescapable` declaration from each adapter's `map-array-builder-body` / `map-array-builder-escaping` conformance pins (#2613). These two fixtures still refuse the imperative array-builder `.map()` body with BF021 on every DSL adapter, but the `/* @client */` escape is now verified with an executable twin (`map-array-builder-body-client`) rather than merely asserted in a docstring: it compiles clean and produces zero diagnostics on all 8 DSL adapters, and its CSR template renders the empty host correctly.

  No runtime or emission behavior changes — the BF021 refusal is unchanged; only the escape-coverage declaration is corrected from "owed but unverified" to "verified."

- 5ad9418: Removes the `unescapable` declaration from each adapter's `static-array-from-props` / `static-array-from-props-with-component` conformance pins (#2321). These two fixtures still refuse the props-derived, function-scope computed-const loop array with BF101 on every DSL adapter — no DSL template adapter can bind `Object.entries(props.x ?? {}).filter(...)` as a template variable, and that SSR capability gap is unchanged. The `/* @client */` escape is now verified with executable twins (`static-array-from-props-client`, `static-array-from-props-with-component-client`) rather than merely asserted: both are byte-for-byte copies of their bases (plus the one `/* @client */` insertion) that compile clean with zero diagnostics on all 8 DSL adapters, and their CSR templates render the empty host correctly with the loop deferred to the browser.

  No runtime or emission behavior changes — the BF101 refusal is unchanged; only the escape-coverage declaration is corrected from "owed but unverified" to "verified." #2321 stays open as the underlying SSR capability gap.

  - @barefootjs/shared@0.31.6

## 0.31.5

### Patch Changes

- c7ced1a: Migrate the Go `html/template` adapter onto `BindingScope` for loop-callback shadow guards and dot-vs-`$name` resolution (#2482 stage 3). The adapter's order-sensitive `loopParamStack` — checked in four different combinations at four sites, per the #2482 audit — is eliminated entirely and replaced by one threaded, immutable `this.scope: BindingScope`, entered via `enterLoopRow(loop)` in `renderLoop` / `renderUnrolledStaticElementLoop` and bracketing preamble conversion, children rendering, AND the key-anchor (`loopItemMarker`) conversion, mirroring the Stage 1a/1b `ctx.scope` precedent and the Stage 2 template-string-adapter migration. `IRLoop` already structurally satisfies `LoopBindingSource`, so most call sites pass the loop node straight through; a `.keys()`-shape loop (whose callback param is the range INDEX, not the row value — `BindingScope`'s generic `'item'` semantics assume dot-rebinding, which doesn't hold there) enters its scope with an overridden empty `param`, mirroring the historical empty-string push onto the old stack for the same shape.

  Two Go-specific structures stay, by design: `loopBindingStack` (destructured-binding name → Go accessor TEXT, e.g. `id` → `$__bf_item0.Id`) carries per-adapter rendering payload `BindingScope`'s `ScopeBinding` has no field for, so it remains the accessor source of truth, pushed/popped in lockstep with `scope`; and `getBakedStaticChildLoop`'s `isNameShadowed` guard keeps the coarse whole-component `staticLoopSourceBoundNames` Set because it's memoized across three call sites, two of which (`generateNewPropsFunction`'s Input-struct field list and constructor-generation pass) run OUTSIDE the live `renderLoop` tree walk with no live `scope` to consult — a genuinely-legitimate surviving pre-#2482 device, flagged for Stage 4. `renderLoop`'s OWN `analyzeBakeableStaticElementLoop` call, which runs entirely inside the live tree walk, switches from that coarse set to the position-accurate `scope.asShadowPredicate()`.

  `#2486` (destructured row bindings resolving to root scope in ternary CONDITION position) and `#2487` (`inLoop` clobbered — not restored — by a nested inner loop's exit) were found already fixed and closed on `main` before this stage started (mirroring the Stage 2 precedent where the audit's target issues had already been fixed) — `renderConditionExpr` already consulted `loopBindingStack` and `inLoop` was already save/restored around both loop-rendering paths. No pins remain in `packages/adapter-go-template` or `packages/adapter-tests` for either issue, so there is nothing to graduate here; this changeset is a pure mechanical migration.

  Verified zero regressions: `packages/jsx` (3015 pass), `packages/adapter-tests` (1891 pass), and `packages/adapter-go-template` (1599 pass, run against a working Go 1.25.6 toolchain so the `go run`-backed e2e cases execute for real) all match their unmodified-`main` baselines exactly — same pass/skip/fail counts, same `expect()` call counts — and `expectedHtml` / shared-component snapshot regeneration is byte-identical to what's already committed. The `binding-scope-ratchet.test.ts` allowlist shrinks accordingly: `loopParamStack` in `go-template-adapter.ts` goes to 0 (from 35), `staticLoopSourceBoundNames` there goes to 2 (from 3, for the one genuinely-legitimate surviving use).

- c8b0e95: #2482 Stage 4 (final): drive the binding-scope ratchet allowlist to its documented floor.

  Go adapter: `renderLoop`'s loop-array const lookup gains a `!this.scope.isBound(arrayName)` guard — an enclosing loop's own item param shadowing a same-named module const could previously misfire a false BF101 diagnostic. Narrow, real correctness fix.

  `@barefootjs/jsx`: internal only — `bf debug graph`'s `collectDomBindings` migrates its private loop-param Set onto `BindingScope` (18 occurrences, zero output change), and the internal `BindingEnvironment.loopParams` field (not part of the public surface) is renamed to `loopValueBoundNames` to say what it has actually carried since Stage 1a. Every remaining ratchet allowlist entry now carries a written FLOOR justification (no-live-scope prepasses, unrelated-domain `.find(` matches, accessor-payload structures), and the convention is documented in `spec/compiler.md` and `CLAUDE.md`.

  - @barefootjs/shared@0.31.5

## 0.31.4

### Patch Changes

- @barefootjs/shared@0.31.4

## 0.31.3

### Patch Changes

- @barefootjs/shared@0.31.3

## 0.31.2

### Patch Changes

- ea8a766: Go adapter's Input struct now keys an aliased destructured prop by its caller-facing name (#2525)

  `function Badge({ n: count }: { n: number })` used to name the generated
  `BadgeInput` struct field from the LOCAL destructure binding
  (`capitalizeFieldName(param.name)` → `Count`), so a caller-side composite
  literal keyed by the real prop name (`BadgeInput{N: 5}`) failed `go run`
  outright (`unknown field N in struct literal of type BadgeInput`) — the
  Go-specific residual of #2460 tracked by #2525 (`aliased-destructured-prop`
  render-divergence pin, now graduated).

  The Input/Props split is now:

  - `BadgeInput.<field>` (what a caller writes) is keyed CALLER-facing —
    `capitalizeFieldName(sourceName ?? name)`, so it's `N`.
  - `BadgeProps.<field>` (what `{{.X}}` in the template executes against)
    stays keyed LOCAL — `capitalizeFieldName(name)`, so it's `Count`, unchanged.
  - **`BadgeProps`'s json tag flips to the caller-facing key** — `json:"n"`
    instead of `json:"count"`. This is a **wire-format change**: the
    hydration payload (`bf-p`) key for an aliased prop is now `n`, matching
    the shared client JS (`@barefootjs/jsx`/`@barefootjs/client`, #2524) which
    already reads `_p.n`. Before this fix the two were already mismatched in
    the OTHER direction (Go emitted `json:"count"` while the client read
    `_p.n`) — hydration for an aliased prop was already broken on Go; this
    change makes the two sides agree instead of introducing a new mismatch.
  - `NewBadgeProps` bridges the two: `Count: in.N`.
  - The `bf.RegisterReprops` rebuilder (`#2448`, per-row composite-loop
    overrides) carries both fields again — the case label matches the parent's
    `bf_with_props`/`bf_reprops` call (Props field, unchanged), the assignment
    target is the Input field (now caller-facing). 437f822 (#2457) had
    collapsed this to one shared name when Input and Props were always
    identical; it's split again now that they aren't for an aliased prop.

  Every other constructor-context Go emission that reads `in.<Field>` off a
  possibly-aliased prop (memo/signal initial values, spread-bag lowering,
  `Record`-index lookups, derived-const folding) was audited and updated to
  resolve the caller-facing Input field — an un-aliased prop is unaffected
  (identity). The `props.<X>` member-access sites in the source-expression walk
  (e.g. `collectPropsReadByCtorInit`) were audited too and correctly **left
  alone**: they read the LOCAL destructure binding straight off the TSX source,
  which #2525 never touches — only the constructed Input struct's own field
  naming changed.

  Graduates the `aliased-destructured-prop` render-divergence pin for
  `go-template` — the fixture now renders on real Go and matches the Hono
  reference.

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

- 4139ce0: Add the `afterEmit` escape hatch, and `@barefootjs/go-template/vite`: a composed Vite plugin for Go

  Every adapter's `.tsx` compile can produce a `types` fragment alongside its
  template (e.g. Go's per-component Props struct) — but the fragment is
  incomplete on its own: Go's, for instance, calls `randomID(6)` without
  defining it, and per-component `package`/`import` headers need stripping
  and merging into ONE file Go's compiler will accept (`html/template`
  adapters don't get to just concatenate). The legacy CLI did this combining
  in each adapter's `barefoot.config.ts` `postBuild` hook; `@barefootjs/vite`
  had no equivalent, so an adapter migrating onto it lost the ability to
  produce a compilable backend output at all.

  `afterEmit` closes that gap with the narrowest context that can: `types`
  (a `Map<absolute source path, types content>`), `projectDir` /
  `templatesDir` / `outDir`, and `mode: 'build' | 'dev'` — fired once at the
  end of EITHER eager pass, not just `vite build`'s `writeBundle` (an
  adapter's derived output, like Go's `components.go`, has to exist for
  `go run .` to even compile in dev). It deliberately never carries emitted
  client JS: that's the one thing CLAUDE.md's "never add compiler
  options/hooks for tool-specific output rewriting" rule exists to keep off
  the table, and the type itself — not just convention — makes handing it
  over impossible.

  This option is aimed at an adapter's own `/vite` subpath (e.g.
  `@barefootjs/go-template/vite`, added in a follow-up commit on this same
  PR), which wires its own `afterEmit` internally to combine `types` into one
  backend-native file — not something most end users are expected to pass
  directly.

  ## `@barefootjs/go-template/vite`

  A new subpath exporting `barefoot` (named AND default, matching core's
  own `packages/vite/src/index.ts` shape exactly) — a Go-specific
  COMPOSITION of core's `barefoot()`, not a new plugin implementation:

  ```ts
  import { barefoot } from "@barefootjs/go-template/vite";

  export default defineConfig({
    base: "/static/build/",
    build: { outDir: "static/build" },
    plugins: [
      barefoot({
        components: ["src/components"],
        templates: "internal/views",
        packageName: "main",
        typesOutputFile: "components.go",
      }),
    ],
  });
  ```

  No `adapter` option — this constructs `GoTemplateAdapter` itself and wires
  its own `afterEmit` to combine every discovered file's `types` fragment
  into one compilable `components.go` via the EXISTING, already-pure
  `combineGoTypes` (`@barefootjs/go-template/build`) — reused, not
  reimplemented. Ports `packageName` / `typesOutputFile` (default
  `components.go`) / `manualTypes` / `transformTypes` from `./build`'s
  `createConfig`, plus its write-if-changed behavior (an unrelated eager
  pass touching `components.go`'s mtime would falsely trip a Go-side file
  watcher like `air`). `./build` and `createConfig` are NOT removed — both
  subpaths coexist until the legacy CLI itself is retired in a later PR.

  An additional `assets` option (+ `assetsOutputFile`, default
  `bf_assets.go`) resolves a hand-written, non-component script entry's
  Vite-bundled URL (dev origin, or build manifest hash) into a generated Go
  map — needed by `integrations/gin`'s blog router bootstrap script, which
  isn't a `.tsx` component so core's own discovery/`scriptAssets` never sees
  it. You still register the entry as a Rollup input yourself via stock
  `build.rollupOptions.input`; this option only resolves the URL, it doesn't
  request the bundling — same "bundling config is stock Vite config"
  boundary as everything else in this design.

  ## `integrations/gin` migrated to Vite (first non-JS-backend proof)

  `integrations/gin` is the first Go-backed BarefootJS app on this plugin —
  the whole point of this stack, and the first time BOTH engines had to work
  against real cross-component composition, not fixture-sized examples.
  Doing that surfaced three CORE bugs in `@barefootjs/vite` (not gin-specific
  workarounds — all three are fixed in `packages/vite/src/plugin.ts` and
  would affect any adapter):

  - **Missing `siblingTemplatesRegistered: true`.** Any component using a
    sibling-imported child inside a `.map()` loop (`TodoAppSSR` + `TodoItem`)
    hit BF103 (`Component <X> is imported from a sibling module and used
inside a loop`) — a real diagnostic for a real cross-template-lookup
    risk, but one this plugin's OWN design already satisfies unconditionally
    (the eager pass always writes every discovered template into the same
    `templates` dir for the app to register together — see `plugin.ts`'s
    docstring). The legacy CLI sets this flag unconditionally for the exact
    same reason; the Vite plugin's `compileJSX` calls now do too.
  - **The `@bf-child:<Name>` marker had no resolution story at all.** The
    compiler emits `import '/* @bf-child:ChildName */'` for every other
    component a `.tsx` file references (loop children, `initChild`-driven
    nested components); the legacy CLI's `combineParentChildClientJs`
    resolved it by physically inlining the child's JS. Fed to Rollup
    unresolved, the literal string fails outright
    (`UNRESOLVED_IMPORT`/`Rollup failed to resolve import`). Dropping it
    (resolving to an empty module) is SOMETIMES safe — an `initChild`-hydrated
    child is load-order-tolerant by design (`registry.ts`'s
    `pendingChildInits` queue) — but NOT for a purely client-rendered loop
    (`TodoApp`'s `.map()` over `initialTodos`, as opposed to `TodoAppSSR`'s
    server-rendered rows): `createComponent`'s registry lookup
    (`packages/client/src/runtime/component.ts`) has NO queueing and
    silently renders a placeholder forever if the child's script never
    loads. `resolveId` now resolves a `@bf-child:` marker to the named
    child's REAL `.tsx` file (via a name→path index built at
    `configResolved`) when discovery finds one, so Rollup wires a real
    entry-to-entry import — the SAME mechanism that already makes
    `@barefootjs/client` a shared chunk, just applied to sibling components
    too. Falls back to the empty no-op module for a name the simple
    one-component-per-file index can't cover, rather than failing the build.
  - **`rollupOptions.input`'s object key broke for `components` dirs outside
    the Vite root.** This repo's own real layouts already exercise that
    shape (`components` as a sibling of root, not a descendant — see the dev
    server's own docstring), but gin's TWO configured dirs
    (`../shared/components`, `../shared/blog`) are the first BUILD-time
    (not just dev-time) proof: the root-relative key Rollup uses as the
    `[name]` chunk-naming substitution came out `../`-prefixed, which Rollup
    rejects outright (`Invalid substitution "…" for placeholder "[name]"`).
    `safeRollupEntryName` falls back to the file's position under its
    configured `componentDir` for an out-of-root file — short and readable
    (`blog/LikeButton`), not the bare absolute filesystem path (which would
    also avoid the crash, but bakes the build machine's own directory
    structure into every output filename).

  None of these three would have been caught by PR01-03's own fixtures —
  none of them exercised a genuinely cross-component composition (a loop
  body rendering a sibling-imported child) or an out-of-root `components`
  dir at BUILD time. `integrations/gin`'s Playwright E2E suite (104 tests,
  covering every demo page plus the `@barefootjs/router` blog) passes
  end-to-end against the migrated build.

  One divergence NOT fixed here, reported rather than patched around: a
  `createMemo` computed directly from a destructured/accessed PROP (not a
  signal — e.g. `const displayValue = createMemo(() => props.value * 10)`)
  infers a less precise Go type (`interface{}` instead of `int`) than the
  legacy CLI's build, which passes a shared `ts.Program` across the whole
  project to `compileJSX` for full cross-file type-checking; this plugin
  does not build or share one. The value is still correct at runtime
  (`interface{}` holds and JSON-marshals it fine — the E2E suite's own
  `reactive-props` coverage of this exact component passes), so this is a
  codegen-precision gap, not a correctness bug, but it's real and worth its
  own follow-up (threading a shared `ts.Program` through the compile cache).

- c92097b: Remove the legacy build pipeline — `bf build`, `barefoot.config.ts`, and every adapter's `createConfig`

  The last PR of the Vite migration (7a resolved `bf`'s project config from
  `vite.config.ts`; 7b made every scaffold emit `vite.config.ts`). All
  nineteen integrations run on `@barefootjs/vite`, and nothing depends on the
  second implementation any more — this deletes it.

  This is a **breaking** change, shipped as one release with the rest of the
  migration. It is bumped as a MINOR, not a major: BarefootJS is pre-1.0
  (0.30.x), where a minor is the breaking-change slot under semver's §4, and
  1.0 is a stability commitment this release does not make. Read the "Removed"
  and "Moved" sections below as the upgrade checklist regardless of the
  version digit that moves.

  ## Removed

  - **`bf build` and `bf build --watch`** — the CLI command, its arg parsing,
    and its `--help` listing are gone. Compile through `vite build` /
    `vite dev` via `@barefootjs/vite`'s `barefoot()` plugin instead.
  - **`packages/cli/src/lib/build.ts`** (2469 lines) and everything that
    existed only to serve it: `runtime-treeshake.ts`, `build-cache.ts`,
    `emit-ledger.ts`, `config-loader.ts`, `assets-ignore.ts`. `resolve-imports.ts`
    is the one file on the original removal list that turned out to still be
    load-bearing — see "What surfaced" below — it stays.
  - **`barefoot.config.ts`** as a config source. `bf`'s project-context
    resolution (`context.ts`) now reads `vite.config.ts` only; the
    `barefoot.config.ts` fallback branch added in 7a (for a transition period
    where both files could exist) is pruned along with the types
    (`BarefootBuildConfig`, `defineConfig`) that only served it. The 19
    `integrations/*/barefoot.config.ts` files — unused since 7b, kept only so
    this PR could delete them cleanly — are gone.
  - **Every adapter's `createConfig` factory and `./build` export subpath**
    (`@barefootjs/hono/build`, `@barefootjs/go-template/build`, and the
    blade/erb/jinja/mojolicious/rust/twig/xslate/client equivalents). Configure
    the Vite plugin directly instead: `import { barefoot } from
'@barefootjs/<adapter>/vite'` in `vite.config.ts`.
  - **`@barefootjs/hono/dev`** (`dev.tsx`) — dead since `dev-worker.ts`
    superseded it; imported only by its own test.
  - **`addScriptCollection`** (Hono's regex/paren-counting rewrite of
    compiled TS, forbidden by CLAUDE.md's parsing convention) — superseded by
    `scriptAssets` codegen (#2509).

  ## Moved

  - **`CSRAdapter`** moves from `@barefootjs/client/build` to
    `@barefootjs/client/csr-adapter` — the adapter class itself was never
    legacy-pipeline-specific (it's the `TemplateAdapter` every CSR
    `vite.config.ts` passes to `barefoot({ adapter: new CSRAdapter() })`);
    only `createConfig`, which lived in the same file, was.
  - **Go's type-combination helpers** (`combineGoTypes`, `deduplicateGoTypes`,
    `stripGoPackageHeader`) move from `@barefootjs/go-template/build` to a new
    internal `go-types.ts` — still wired into `components.go` generation via
    `@barefootjs/go-template/vite`'s `afterEmit` hook, unchanged behavior.

  ## What surfaced

  Latent dependencies on the "second implementation," found by deleting and
  following the breakage rather than guessing:

  - **`packages/cli/src/lib/resolve-imports.ts` looked build-only and wasn't.**
    `site/ui/build.ts` and `site/core/build.ts` — the component-registry and
    marketing/docs sites' own hand-rolled compiler-invocation scripts, which
    predate the Vite migration and were never in its scope — call
    `resolveRelativeImports` directly to inline sibling `.ts` helper modules
    into their compiled client JS. It stays, now genuinely used only by those
    two site scripts (`bf build` itself is gone).
  - **The same two site scripts also imported `hasUseClientDirective`,
    `discoverComponentFiles`, `generateHash` from the deleted `build.ts`, and
    `addScriptCollection` from the deleted Hono `build.ts`.** These four are
    pure text/text-discovery helpers with no other live caller post-migration
    — copied to a new `site/shared/lib/site-build-helpers.ts` rather than
    resurrected as shared CLI/adapter infrastructure.
  - **The BarefootJS benchmark app** (`benchmarks/apps/barefoot/`, gated into
    CI by `.github/workflows/benchmark.yml` on `packages/client/**` /
    `benchmarks/**` changes) spawned `bf build` directly against its own
    `barefoot.config.ts`. Migrated to a `vite.config.ts` mirroring
    `integrations/csr`'s own CSR setup; `build.ts` now shells out to `vite
build` instead.

  ## Verified

  - Full-repo `bun run build` and `bun scripts/smoke-publish.mjs` (packs every
    publishable tarball, scaffolds a project from them with no workspace
    refs, and runs the full `bf` CLI surface plus `npm run build` / `npm test`
    against it) green.
  - `gin` (Go), `hono` (JS/Cloudflare Workers), and `csr` built explicitly
    (`bun run build`, since not every `playwright.config.ts` builds for you)
    with their E2E suites green: `gin` 104/104, `hono` 105/105, `csr` 78/79
    (the one failure — `ToggleItem` ScopeID format — is pre-existing and
    unrelated to this PR, reproduced identically against the legacy build
    per the CSR migration's own changeset).
  - Per-package `bun test`: `cli` 729/729, `client` 625/625, `go-template`
    1545/1545 (19 skipped — needs `GOTOOLCHAIN=go1.25.6` in this sandbox,
    which ships go1.24.7 by default), `hono` 1322/1323 (one 5s-timeout flake
    under concurrent load, passes in isolation), `blade` 1281/1281, `jinja`
    1260/1260 (21 skipped). `erb`'s 57 failures are a pre-existing sandbox
    gap (`LANG`/`LC_ALL` unset → Ruby's JSON parser defaults to US-ASCII,
    rejecting multibyte fixtures) — not introduced by this PR.
    `mojolicious`/`rust`/`twig`/`xslate` build clean; not run to completion
    given the identical, low-risk shape of their edits (package.json export
    removal + an orphaned `build.ts` deletion with no test file referencing
    it in any of the four) and the consistent clean/environment-only-failure
    pattern across the seven packages that were run to completion.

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

- 6919a87: Split the generated Go asset map across inverted build tags so `vite dev` no longer dirties a tracked file

  `@barefootjs/go-template/vite`'s `assets` option writes ONE file
  (`bf_assets.go`, tracked in `integrations/{echo,gin,chi,nethttp}`) on
  EVERY eager pass, dev or build. A `vite build` bakes content-hashed
  production URLs into it; running `vite dev` afterward (or before) baked in
  a dev-server-origin URL instead — same file, so either pass rewrote
  whatever the other left there, leaving `git status` permanently dirty
  after `vite dev` and racing `components.go` (which doesn't churn, because
  its content is mode-independent) for "why is this generated file never
  stable".

  Now split across two build-tagged files declaring the SAME `Assets`
  symbol, so exactly one compiles:

  | File                | Tag                      | Contents          | Tracked    |
  | ------------------- | ------------------------ | ----------------- | ---------- |
  | `bf_assets.go`      | `//go:build !production` | dev-server URLs   | committed  |
  | `bf_assets_prod.go` | `//go:build production`  | hashed build URLs | gitignored |

  The untagged default is DEV (inverted from the usual convention on
  purpose): dev URLs carry no content hash, so the dev-tagged file is
  stable — safe, and meant, to commit — while the hashed prod URLs churn
  every build, so THAT file is gitignored instead. This also means a fresh
  clone with no prior `vite build` still compiles (`go run .` "just
  works"); producing the tagged production binary is a deliberate `go build
-tags production .`.

  Inverting the tag inverts the accident it guards against: previously you
  could mistakenly ship a dev-tagged build; now you can forget `-tags
production` and ship one. Forgetting is the likelier mistake and fails
  silently (the binary compiles, starts, and serves everything except a
  `<script src="http://localhost:5173/...">` that 404s in front of real
  users), so `packages/adapter-go-template/runtime/bfdev`'s new
  `GuardAssets(Assets)` — called once at startup in each of the four Go
  integrations' `main()` — panics immediately if the process is NOT in dev
  (`bfdev.IsDevDefault()` false) but `Assets` still holds a dev-origin URL,
  the only way that combination can arise. A panic, not a logged error,
  because the alternative is silently serving a broken app indefinitely
  with no other symptom to catch it on; failing the deploy immediately is
  the "sound-or-loud" trade this whole split exists to enforce.

  Every call site that runs a Go integration in production shape (`APP_ENV`
  unset, template cache on) needed the tag added: all four
  `playwright.config.ts` `webServer.command`s and all four `Dockerfile`s'
  `go build`. The `docker-compose.yml` dev services and each `.air.toml`
  (both already set `APP_ENV=development`, both already build untagged) are
  correctly untouched — the untagged default IS their dev build now.

- 5b05b4b: Fix `./vite` entry points crashing on Node versions without native TypeScript stripping

  Every adapter's `./vite` subpath (and `@barefootjs/vite`'s own `.` entry)
  pointed at `.ts` source, e.g. `{"types": "./src/vite.ts", "import":
"./src/vite.ts"}`. That copied the shape of `./build` — which is only ever
  loaded by `bf build` running under bun, a runtime that reads `.ts`
  natively — but Vite's own config loader is a different kind of consumer:
  it externalizes bare imports like `import { barefoot } from
'@barefootjs/hono/vite'` and lets **Node**, not bun, resolve and load them.
  This only ever worked in a container whose Node happens to have native
  type-stripping on by default (22.18+); on any older Node it fails with
  `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".ts"` the
  moment a downstream app's `vite.config.ts` does `import { barefoot } from
'@barefootjs/<adapter>/vite'`.

  Fix, per package:

  - Every `./vite` subpath (`@barefootjs/blade`, `@barefootjs/erb`,
    `@barefootjs/go-template`, `@barefootjs/hono`, `@barefootjs/jinja`,
    `@barefootjs/mojolicious`, `@barefootjs/rust`, `@barefootjs/twig`,
    `@barefootjs/xslate`) now SPLITS its two conditions instead of pointing
    both at the same file: `{"types": "./src/vite.ts", "import":
"./dist/vite.js"}`. TypeScript reads `types`, Node reads `import` — they
    never had to be the same file, and keeping `types` on real source means
    every consumer that only ever needed to _type-check_ against this entry
    (an adapter's own `build:types`, a downstream app's `tsc`) keeps doing so
    straight from source, with nothing built, exactly as before. Only the
    condition Node's ESM loader actually resolves (`import`) needs to be
    built JS. `publishConfig` is untouched — it already swapped both
    conditions to `dist` at pack time, which is correct: nothing outside
    this workspace should type-check against source.
  - `@barefootjs/vite`'s own `.` entry gets the same split (top-level `types`
    → `./src/index.ts`, `import` → `./dist/index.js`; `publishConfig` keeps
    swapping both to dist at pack time, restored to its original shape).
  - Each adapter's `build:js` now bundles `src/vite.ts` in its own `bun
build` invocation, separate from the `index.ts`/`adapter/index.ts`/
    `build.ts` invocation those subpaths keep sharing. The `./vite` build
    does NOT externalize `@barefootjs/jsx` / `@barefootjs/shared` — Node
    would otherwise hit the exact same `.ts`-extension failure one hop
    later, resolving `@barefootjs/jsx`'s own (still src-pointing, unchanged)
    `.` export. `@barefootjs/vite`'s own build drops the same two externals
    for the same reason. Both keep `typescript` external (a real npm
    package, already Node-loadable) to avoid bundling the whole TS compiler
    into every adapter's `./vite` output.
  - `--target node` on both of the above: bun's default bundle target is
    `browser`, which polyfills `node:fs/promises` et al. into browser stubs
    — silently turning every `readFile`/`writeFile`/`mkdir` call into
    `undefined` at runtime (`TypeError: readFile is not a function`) instead
    of failing to build. Only surfaces once something (Vite's config loader)
    actually calls the plugin's manifest-reading code, so it hid behind the
    same "nothing loads dist under Node" gap as the `.ts`-extension bug.
  - `@barefootjs/client`'s `./build` entry (already dist-only on both
    conditions, unchanged by this PR — its consumers always needed it
    built) had the identical latent runtime bug one level removed:
    `CSRAdapter` (`csr-adapter.ts`) imports `BaseAdapter` from
    `@barefootjs/jsx` as a real value, and `build:js` externalized it — so
    `integrations/csr`'s `vite.config.ts` (`import { CSRAdapter } from
'@barefootjs/client/build'`) hit the same crash one hop further down the
    chain. Fixed the same way: stop externalizing `@barefootjs/jsx`, add
    `--target node`.
  - Root `build` script keeps `@barefootjs/vite` as an explicit early build
    step, before the `@barefootjs/hono` / `@barefootjs/go-template` /
    `@barefootjs/mojolicious` trio and the rest of `--filter '*'`. This is
    NOT for type resolution (the `types`/`import` split above already
    decouples that from build order — a scoped `build:types` run, e.g. `cd
packages/blade && bun run build`, never needs `@barefootjs/vite` built).
    It's for the RUNTIME resolution real `vite build`/`vite dev` invocations
    need: `--filter '*'` does not reliably build `@barefootjs/vite` before
    workspace packages whose OWN build step actually executes a Vite config
    that imports it (`integrations/nethttp`, `integrations/chi`, and any
    other integration whose `build` script runs `vite build` for real, not
    just type-checks) — confirmed by dropping this step and watching a
    clean `bun run build` fail with `ERR_MODULE_NOT_FOUND` resolving
    `@barefootjs/vite/dist/index.js` from `adapter-go-template/dist/vite.js`
    partway through `--filter '*'`.
  - `packages/vite/tsconfig.json` gains `DOM`/`DOM.Iterable` lib entries
    (every sibling adapter tsconfig already had them) — still needed
    independent of the above: `packages/vite`'s OWN `build:types` walks real
    (non-type-only) imports from `@barefootjs/jsx`, whose `html-types.ts`
    needs DOM lib to resolve `HTMLButtonElement` and friends. Confirmed by
    reverting just this file and rebuilding — `tsgo` fails the same way
    whether or not the root build ordering or the `types`/`import` split are
    in place.

  **DX cost**: every one of these packages' `./vite` (or `@barefootjs/vite`'s
  `.`) entry now needs `bun run build` before `vite dev` / `vite build` can
  actually load and run it — the `import` condition was always meant to be a
  build artifact, this just stops it accidentally working off raw source.
  Type-checking (`tsc`/`tsgo` against the `types` condition) needs no build
  step at all, in any of these packages, scoped or full — that's the whole
  point of the split. Running an integration's `vite dev`/`vite build`
  without building workspace packages first fails the same
  `ERR_UNKNOWN_FILE_EXTENSION` / `ERR_MODULE_NOT_FOUND` way it always would
  have on a stricter Node; the fix removes the accidental "works because
  dist happens to already exist from an unrelated build" case rather than
  adding a new requirement.

  Backstop: `__tests__/vite-entry-node-loadable.test.ts` reads every
  workspace package's manifest and fails if any `./vite` (or
  `@barefootjs/vite`'s `.`) export's `import`/`default` condition — the ones
  Node's ESM loader itself resolves — points at raw `.ts` source. `types` is
  deliberately exempt (see above); a `.d.ts` declaration file is fine on
  either condition. A future adapter that copies the old fully-`.ts`-pointing
  shape, or that regresses `import` back onto source, fails loudly here
  instead of silently depending on a new-enough Node.

  - @barefootjs/shared@0.31.0

## 0.30.6

### Patch Changes

- 307729e: Re-point render-divergence citations from the now-closed #2460 to its open per-adapter trackers (#2524/#2525)

  No behavior change — this only updates `renderDivergences` reason strings
  (published to `ui/compat.lock.json` and the docs compatibility matrix). The
  shared-layer defect these entries originally cited (#2460, an aliased
  destructured prop `{ n: count }` losing its rename) is now FIXED
  (b4f5075) for the shared compiler layer and the Hono reference adapter.
  The `aliased-destructured-prop` / `composite-row-child-aliased-prop`
  divergences remain live per-adapter:

  - The 7 template-string adapters (`blade`, `erb`, `jinja`, `mojolicious`,
    `rust`/minijinja, `twig`, `xslate`) still silently drop the rename in
    their emitted templates — tracked by #2524.
  - `go-template`'s generated Go fails `go run` outright (unknown Input
    struct field) — tracked by #2525.

  Each entry's docstring is rewritten to stop claiming Hono still emits the
  broken form (it doesn't) and to point at the correct open tracker.

  - @barefootjs/shared@0.30.6

## 0.30.5

### Patch Changes

- 2654bf9: Fix a dynamic-key element access on a loop row (`tone[k]`, #2491) that rendered empty on ERB/Go/Twig and threw a fatal `Not an ARRAY reference` on Mojolicious. All four adapters previously made a compile-time GUESS about whether the index was a string key or a numeric index — a guess the shared analyzer can't resolve for a destructured `.map()` param, since it types the binding `{kind:'unknown'}` — and each guess failed for a different reason (exact-case map lookup, symbol-vs-string key mismatch, wrong deref form). The fix routes every dynamic index access through a runtime-polymorphic accessor instead, mirroring the passing engines (Jinja/minijinja `[]`, Blade's `data_get()`, Xslate's native `[]`): Go's `indexAccess` now emits `bf_get`, and `getFieldValue` gained a slice/array/string branch so it's a strict superset of the `index` builtin; Twig's `indexAccess` emits the built-in `attribute()` function instead of `[]` (which is not polymorphic against a `stdClass` receiver, unlike `.`); ERB and Mojolicious each gained a new `get(collection, key)` runtime helper (`bf.get` / `bf->get`) that dispatches on the receiver's runtime type. The existing numeric-index case (`selected()[index]`, data-table) keeps working unchanged on every adapter.
- f503921: Fix a signal/memo initializer shaped as a `.map(cb).join(sep)` chain (or a `+`-concatenation over one, e.g. `title + ':' + items().map(t => t.a).join(',')`) not seeding on Go SSR (#2492). The shared analyzer's `inferTypeFromValue` heuristic didn't special-case a trailing `.join(...)` suffix, so a signal ending in `.join(...)` mistyped as `array` (from the leading `[`) instead of `string`, producing a `nil` Go slice that stringifies as `[]`; it now yields `string` before the array check runs, affecting every adapter's type inference. On the Go template adapter, `computeMemoInitialValueOrNull`'s hand-matched memo-shape catalogue had no arm for a `.map().join()` chain (or the fixture's composite `+`-concatenation over one), so it fell through to the Go zero value (`""`); a signal's own `.map().join()` initializer landed in `convertInitialValue`'s new `string` branch with the same gap. Both now lower through a new `mapJoinChainToGo`/`matchMapJoinChain` pair (`value-lowering.ts`) that emits `bf.Join(bf.MapEval(...))`, reusing the existing runtime evaluator functions — no new Go runtime code. Graduates the `callback-param-shadows-prop` pin in `render-divergences.ts`.
- be06312: Fix Go-template SSR mangling attribute NAMES (`id` → `-i-d`, `title` → `-title`, `data-kind` → `-data-kind`) when a `.map()` row object — or a field read off one (`{...row.extra}`) — is spread onto its row element, while the spread values were already correctly row-scoped. The row's dot context is necessarily keyed Go-style (`ID`/`Title`/`DataKind`) — the same field-access contract that makes `attrs.id` emit `{{.ID}}` — and that capitalization broke the shared `toAttrName` helper's camelCase→kebab conversion. The fix adds a new `bf_js_keys` runtime helper that un-cases keys back to their original JS names, applied at both the loop-row whole-item spread site AND the loop-row member-expression spread site (`{...row.extra}`) — the latter is a no-op when the field's keys already arrived JS-native and corrective when they arrived Go-cased, so the emission no longer has to guess which convention a `Record<string, string>` field was seeded with. `toAttrName`, `SpreadAttrs`, and `Omit` (all pinned for JS-runtime byte-parity / already-correct json-tag recovery) are untouched.
  - @barefootjs/shared@0.30.5

## 0.30.4

### Patch Changes

- 09ba123: Fix two loop-scope resolution bugs found by the #2482 audit. `renderConditionExpr` now checks `loopBindingStack` (innermost-first, before module-const inlining) so a destructured `.map()` param used as a row ternary condition resolves to the row-scoped field instead of a root-scope one (#2486). `inLoop` is now saved/restored around both loop-rendering paths instead of being unconditionally cleared, so a nested inner loop's exit no longer clobbers the outer loop's flag for its remaining tail content, e.g. a spread attribute after a nested loop no longer misroutes to the component-root slot mechanism (#2487).
  - @barefootjs/shared@0.30.4

## 0.30.2

### Patch Changes

- @barefootjs/shared@0.30.2

## 0.30.1

### Patch Changes

- ea054b9: Declare the render divergences found by probing the #2482 loop-scope audit's unguarded name-resolution sites: the Twig-family boolean-prop misroute for loop params (#2488) and the `emitSpread` local-const shadow (#2489); ERB's symbol-vs-string dynamic row-key lookup (#2491); and Go's condition-position destructured bindings (#2486), nested-loop `inLoop` clobber (#2487), row-spread attribute-name mangling (#2490), dynamic row-key lookup (#2491), and JS-computed initializer seeding (#2492). Each entry carries its issue URL and graduates when the fix lands.
  - @barefootjs/shared@0.30.1

## 0.30.0

### Minor Changes

- 79a7a99: Rebuild a loop-row child's props per row instead of refusing (#2448)

  #2456 made the Go adapter refuse with `BF101` when a per-row prop override
  would leave a child's constructor-derived field stale. This replaces the
  refusal with a fix: the child rebuilds itself per row.

  `bf_with_props` (#2445) patches fields on the child's already-constructed
  shared instance. It cannot re-run `New<Child>Props`, which is where a
  `createMemo` body and a `createSignal` initial value are both baked — so
  overriding `n` left `Dbl` at the one-shot value on every row. The blocker was
  that `html/template` has no expression language and can only call FuncMap
  entries, and `New<Child>Props` is not one.

  The compiler now emits a props **rebuilder** per affected component and
  registers it from the generated package's `init()`:

  ```go
  func init() {
  	bf.RegisterReprops("Badge", func(base interface{}, kv ...interface{}) (interface{}, error) {
  		b := base.(BadgeProps)
  		in := BadgeInput{ScopeID: b.ScopeID, BfParent: b.BfParent, BfMount: b.BfMount,
  			Text: b.Text, N: b.N}
  		// … apply the row's overrides …
  		p := NewBadgeProps(in)   // every derived field recomputes
  		p.Scripts = b.Scripts
  		return p, nil
  	})
  }
  ```

  and the row calls it through one new fixed FuncMap entry:

  ```gotemplate
  {{template "Badge" (bf_reprops "Badge" $.BadgeSlot0 "Text" .Label "N" .N)}}
  ```

  **No setup change.** `t.Funcs(bf.FuncMap())` is unchanged; `bf_reprops` is a
  fixed entry that looks the rebuilder up at template EXECUTE time. That
  deferral is load-bearing: Go initializes a package's variables before its
  `init()` functions, so an app that builds its template set in a package-level
  var calls `FuncMap()` while the registry is still empty. Merging the
  constructors into `FuncMap()`'s return value would fail such an app at parse
  time with `function "bf_new_Badge" not defined`; one fixed entry resolved at
  execute time cannot. Pinned by `TestRepropsResolvesAtExecuteTimeNotFuncsTime`.

  Identity is carried from the base instance, never re-derived — `New<Child>Props`
  mints a random `ScopeID` when handed an empty one, and a per-row scope would
  break hydration. `bf_with_children` still composes on the outside, so per-row
  children are applied to the rebuilt value.

  Blast radius is deliberately zero for everything else: only a child with a
  constructor-derived field gets a rebuilder, and only an override that actually
  feeds one of those fields switches helpers. A plain passthrough override stays
  on `bf_with_props`, byte-identical.

  `BF101` remains for shapes the rebuilder declines — a `...rest` bag, a spread
  slot, context consumers, or nested child Inputs add Input fields with no Props
  counterpart, so the Input can't be reconstructed. Refusing still beats emitting
  silently-stale output.

  `bf_with_props` stays exported and registered: templates generated before this
  call it, and it remains the cheaper path when nothing is derived. Measured at
  100 rows, the two are within noise of each other (`bf_reprops` is ~3–5% slower
  per execution and allocates slightly less).

  Aliased destructures are handled correctly on the rebuild path. The generated
  override switch is keyed by the name the PARENT writes (`"N"`) and assigns to
  the child's own Input field (`in.Count`), which is where those two naming sides
  are reconciled. The `bf_with_props` path still has that mismatch when nothing
  is derived — tracked as #2457.

### Patch Changes

- 3da47f9: Fix per-row props for a child component nested inside a composite dynamic loop row (#2445)

  A child component nested inside a signal-driven `.map()` row whose root is a
  plain element (`<li><Badge text={row.label}/></li>`) got ONE hoisted
  `<Name>SlotN` props value, built once outside `{{range}}` — every row shared
  the same instance, so a prop that read the row (`text={row.label}`) rendered
  the same (always zero-value) content on every row instead of that row's own
  value.

  Fixed by reapplying a loop-dependent prop per row, at template-execution
  time, via a new `bf_with_props` runtime helper — the props-argument sibling
  of the existing `bf_with_children` helper, which already does this for
  per-row JSX children on the same shared instance. A prop that doesn't depend
  on the row is unaffected and stays on the constructor-only path. A per-row
  prop shaped as a ternary or single interpolation (`row.on ? "yes" : "no"`)
  is also supported; a prop that routes into the child's rest bag, or whose
  expression is otherwise unsupported, safely stays on the constructor-only
  path instead of emitting a broken pipeline argument.

  The `composite-row-child-component` conformance fixture's render divergence
  for this adapter is graduated (deleted from `render-divergences.ts`); the
  sibling scope-id divergence tracked in #2444 (every other template-string
  adapter) is unrelated and untouched.

  Known follow-up (#2448): `bf_with_props` overrides the child's
  already-constructed Props instance, so a field the child DERIVES from the
  overridden prop (a memo, or a prop-shadowing signal's initial value) still
  reflects the one-shot constructor's value, not the per-row one — only the
  directly-overridden field itself is correct per row.

- 07aecae: Declare render divergences for three new correct-output conformance fixtures (#2460, #2464, #2465)

  No behavior change — this adds `renderDivergences` entries (published to
  `ui/compat.lock.json` and the docs compatibility matrix) for gaps found in the
  onboarding TSX-fidelity exploration (PR #2461), all of which live in the shared
  compiler layer and affect every adapter including the Hono reference:

  - `aliased-destructured-prop` (#2460): an aliased destructured prop
    (`{ n: count }`) loses its rename — template vars, `ssrDefaults`, and the
    props bridge key off the local name (on Go, the caller-side Input struct
    literal fails `go run` outright with `unknown field N`).
  - `select-value-ssr` (#2464): controlled `<select>` SSRs an invalid `value`
    attribute instead of `selected` on the matching option.
  - `textarea-value-ssr` (#2465): controlled `<textarea>` SSRs a `value`
    attribute instead of element content.

  Each entry documents its graduation path: fix the shared emission, regenerate
  the fixture's `expectedHtml` from the fixed reference, delete the entry.

- 437f822: Fix a per-row prop override silently dropped for an aliased destructured child prop (#2457)

  A child nested inside a COMPOSITE dynamic loop row (`<li><Badge .../></li>`)
  whose props use an ALIASED destructure had its per-row override discarded
  with no diagnostic:

  ```tsx
  function Badge({ text, n: count }: { text: string; n: number }) {
    return (
      <span class="badge">
        {text}:{count}
      </span>
    );
  }
  // <li key={row.id}><Badge text={row.label} n={row.n} /></li>
  ```

  `generateInputStruct` / `emitPropsDataFields` name a child's Go field from
  its LOCAL binding — `n: count` becomes the struct field `Count`, not `N`.
  `loopRowChildPropOverrides` (the per-row override emitter) capitalized the
  JSX attribute name instead:

  ```gotemplate
  {{template "Badge" (bf_with_props $.BadgeSlot0 "Text" .Label "N" .N)}}
  ```

  `bf.WithProps` documents an unknown-field pair as a deliberate passthrough
  (`bf_with_props` patches named fields on an already-constructed instance),
  so `"N" .N` was silently dropped and `Count` kept the shared instance's
  constructor-time value (row 0's `n`) on every row.

  The fix resolves the child's own Go field name ONCE, at the parent's
  emission site — the only place that has both the JSX attribute name and the
  child's shape — instead of leaving the mismatch for the runtime helper to
  paper over:

  ```gotemplate
  {{template "Badge" (bf_with_props $.BadgeSlot0 "Text" .Label "Count" .N)}}
  ```

  A new `childPropFieldNames` map (JSX attribute name → child's own Go field
  name) is populated from the same two doors `childDerivedFieldDeps` already
  uses — `registerChildComponentShape` (the CLI's cross-file pre-pass) and
  `generate()`'s self-registration — so a same-file loop-row child (the only
  kind this bug reaches) always has an entry by the time
  `loopRowChildPropOverrides` looks.

  This also simplifies the `#2448` props-rebuilder (`bf_reprops`): its
  generated `switch` used to be keyed by the PARENT's name on the case label
  and the CHILD's field on the assignment target, reconciling the two sides
  right there. Now that the parent already emits the child's own field name,
  the switch is keyed by that one name on both sides — one place to get the
  naming right instead of two.

  For an un-aliased prop the JSX attribute name and the child's field name are
  the same string, so `childPropFieldNames` is an identity map and every
  currently-passing fixture's emitted template stays byte-identical.

  Verified end-to-end against the real Go runtime (`renderGoTemplateComponent`)
  for both an aliased child with no derived field and one with a `createMemo`
  depending on the aliased prop (the `#2448` rebuild path) — both now show the
  correct value on every row.

  No conformance fixture yet, and the reason is worth recording: building one
  surfaced the mirror-image bug in the REFERENCE adapter. Hono emits an aliased
  destructure as `{ text, count }` — the local binding used as the property key —
  against a props type that has `n`, so any aliased destructured prop reads as
  `undefined` there, independent of loops, `'use client'`, or this bug. Fixtures
  generate their `expectedHtml` from Hono, so a fixture for this shape would bake
  in the wrong reference value and measure every other adapter against it. Filed
  as #2460; the fixture lands with that fix.

- 8586a03: Refuse loudly when a per-row prop override would leave a derived child field stale (#2448)

  Follow-up to #2445. That fix re-applies a loop-dependent prop per row via the
  `bf_with_props` runtime helper, which overrides fields on the child's
  already-constructed shared instance. It cannot re-run `New<Child>Props`, which
  is where a memo body AND a signal's initial value are both computed:

  ```go
  func NewBadgeProps(in BadgeInput) BadgeProps {
  	return BadgeProps{ ..., N: in.N, Dbl: in.N * 2 }
  }
  ```

  So `N` became per-row correctly while `Dbl` kept the one-shot constructor's
  value (`in.N == 0` → `0`) on every row — silently wrong output, no diagnostic.

  The Go adapter now detects this and refuses with `BF101` naming the child, the
  overridden prop, and the field that would go stale, suggesting either
  `/* @client */` on the loop position or lifting the derived value into the
  parent. Two alternatives were evaluated and rejected: a per-row props slice
  (the `.TodoItems` wrapper shape) is populated by the route handler rather than
  the generated constructor, so extending it here would demand handler work for
  a component the user never named at a call site; and calling `New<Child>Props`
  at template-execution time would require the generated components package to
  register per-component constructors into the template FuncMap, a breaking
  setup change for every Go user. Both are worse than a loud refusal, and the
  behaviour being replaced is silently wrong output.

  Detection is a structural walk over the child's own constructor-evaluated
  `parsed` initializers — both `createMemo` bodies and `createSignal` initial
  values, since `New<Child>Props` bakes each of them once and `bf_with_props`
  re-runs neither (`const [dbl] = createSignal(props.n)` emits `Dbl: in.N` and
  goes stale under a per-row `n` override exactly as the memo form does) —
  collecting which input props each reads. It is best-effort by construction — a
  declaration with no resolvable parsed initializer is skipped — so its failure
  mode is a missed refusal (today's behaviour), never a wrong one. The walk
  carries an exhaustiveness pin so a new `ParsedExpr` kind cannot silently drop a
  dependency.

  Dependencies are keyed by the prop's canonical source name
  (`ParamInfo.sourceName ?? name`), so an aliased destructure
  (`function Badge({ n: count })`, whose memo reads `count` while the parent
  writes `n=`) refuses too rather than missing the lookup.

  New fixture `composite-row-child-derived-prop` pins the shape: `BF101` on Go,
  rendered correctly by every other adapter and CSR, which construct the child
  fresh per row and are unaffected.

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

- f96d0af: Declare the composite-loop-row nested-child render divergence

  A new conformance fixture (`composite-row-child-component`) covers a shape the
  corpus had no coverage for: a signal-driven `.map()` whose row root is a plain
  element and whose subtree contains a child component. Every one of these
  adapters diverges from the Hono reference on it, so each declares the
  divergence in its exported `renderDivergences`.

  No adapter behaviour changes — the divergences pre-date the fixture, which is
  why they had gone unrecorded. What changes is the published declaration, and
  with it the compatibility-matrix page, which now reports the gap instead of
  implying parity.

  Seven of the eight (blade, erb, jinja, mojolicious, rust, twig, xslate) share
  one cause: the nested child renders through the runtime's `render_child`, which
  mints its own `Badge_<random>` scope id instead of deriving the parent-scope +
  mount-slot id (`<parent>_s0`) Hono emits. Content is correct; only `bf-s`
  diverges. Tracked in
  https://github.com/piconic-ai/barefootjs/issues/2444.

  Go is a different, worse failure: one hoisted child-props field is built on the
  parent outside the loop with no per-row data and passed for every row, so every
  row renders the child with zero-value props. Tracked in
  https://github.com/piconic-ai/barefootjs/issues/2445.

  - @barefootjs/shared@0.29.0

## 0.28.1

### Patch Changes

- @barefootjs/shared@0.28.1

## 0.28.0

### Patch Changes

- @barefootjs/shared@0.28.0

## 0.27.0

### Patch Changes

- @barefootjs/shared@0.27.0

## 0.26.4

### Patch Changes

- @barefootjs/shared@0.26.4

## 0.26.3

### Patch Changes

- 87d5508: Adapter-gate the Phase-1 `BF021` refusal for off-subset `filter` predicates and `sort` comparators (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  An off-catalogue `filter` predicate or `sort` comparator (`typeof`, a function call, a nested higher-order method, …) previously raised `BF021` in Phase 1 — before any adapter was consulted — rejecting the code for every target, including JS runtimes whose template engine could run the callback verbatim. The refusal is now adapter-conditional via a new `acceptsCallbackBody` capability on `TemplateAdapter`:

  - JS-runtime adapters (`JsxAdapter` — Hono, CSR) accept any `filter`/`sort` callback body and run it as written.
  - DSL adapters keep the `BF021` refusal and the explicit `/* @client */` escape to defer the shape to client-only rendering.

  SSR/CSR parity is unchanged: per-backend fidelity means per-backend SSR coverage, with the browser as the common fully-faithful floor. Each DSL adapter declares the expected diagnostic for the new `filter-typeof-predicate` conformance fixture via its `conformancePins`.

- 30a5cfb: Fold `.map()` bodies with a leading `const`/`let` preamble, adapter-gated (callback-body fidelity, Stage 2 of `spec/callback-fidelity.md`).

  A `.map()` callback body with a leading `const` before an if/else-if chain or `switch` (`{ const label = fmt(it); if (it.on) return <b/>; return <span/> }`) now folds into a nested `IRConditional` with the declarations emitted once per iteration, so the local is in scope in every branch. Because a DSL backend can't carry a loop-local into a conditional branch template, the fold is adapter-gated like the off-subset filter/sort predicates: a JS-runtime adapter (Hono, CSR) folds and runs it, while a DSL adapter refuses with `BF021` + the `/* @client */` escape rather than rendering the local `undefined` (a silent divergence). Covered by the `map-preamble-branch-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the `map-multi-return-body` compiler-unit test (fold / refuse / `@client`-escape). A branch-local `const` (inside a branch block or case) and statement-level imperative nested loops remain unfolded — the latter is Stage 3's verbatim-JS territory.

- 06dc399: Close the latent `.fill()` gap and correct stale `reduce` documentation (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  `Array.prototype.fill(value)` had no template lowering on any DSL adapter but was reported "supported" by `isSupported`, so the DSL adapters emitted a raw `.fill(...)` method call with no build diagnostic — a silent footgun that only surfaced as a crash at template-render time. `fill` is now in the `UNSUPPORTED_METHODS` gate, so a DSL build fails loudly with BF101 and points at the `/* @client */` escape; a JS-runtime adapter (Hono, CSR) still runs it verbatim, since those skip `isSupported`. Covered by the `fill-unsupported` conformance fixture (JS-runtime faithful / DSL-diagnostic, pinned BF101 on every DSL adapter).

  Also corrects two stale comments in `expression-parser.ts` (the claim that `find`/`some`/`every`/… are "intercepted as `higher-order` IR", and that `reduce` folds into a structured `ReduceOp` before the gate — neither is true; both flow through the runtime evaluator as a generic `call`) and removes the dead, never-referenced `ReduceMethod` type from `parsed-expr-emitter.ts`.

- dd098fa: Render arbitrary array-builder `.map()` bodies verbatim on JS-runtime adapters (callback-body fidelity, Stage 3 / D4 + D5 of `spec/callback-fidelity.md`).

  A `.map()` callback that constructs JSX in a statement before its `return` — the imperative array-builder `{ const out = []; for (const c of r.cells) out.push(<td>{c}</td>); return <tr key={r.id}>{out}</tr> }` — previously refused on every backend (it would otherwise leak raw JSX into the plain-JS bundle). On a JS-runtime adapter it now renders verbatim: each JSX leaf lowers to a template-literal HTML string (reusing the flatMap-callback fragment mechanism), the imperative control flow runs as-is, and the `{out}` element-array child is joined into the row so SSR, hydration, and CSR all render identical markup. The loop key is hoisted (D5): it is derived from the raw item and evaluated before the body runs, so a key that reads a preamble-computed local is refused rather than compiled to an unbound `keyFn`. A leaf that carries an event handler, a component, a nested loop, a reactive expression, or a spread is refused loudly (no silent divergence). A DSL adapter refuses the whole shape with `BF021` + the `/* @client */` escape (which renders the loop client-only, where the browser runs the same verbatim body). Covered by the `map-array-builder-body` conformance fixture (JS-runtime faithful, pinned BF021 on every DSL adapter) and the rewritten `map-arbitrary-body` compiler-unit test (verbatim lowering, `{out}` join, keyFn hoist, key-derivability and leaf-scope refusals). Also fixes a latent bug where `TestAdapter.renderLoop` dropped the `.map()` preamble entirely.

- 5b65cf2: Lock the per-backend fidelity split for off-subset `.find()` / `.some()` / `.every()` predicates (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  These search/predicate methods already render verbatim on JS-runtime adapters (Hono, CSR) and refuse with BF101 + the `/* @client */` escape on DSL adapters — the split existed but had no conformance coverage. Adds `find-typeof-predicate`, `some-typeof-predicate`, and `every-typeof-predicate` fixtures (a `typeof` guard the evaluator can't lower) and pins each BF101 on all eight DSL adapters, so a regression that either silently mis-lowered them on a DSL backend or refused them on a JS runtime is caught.

- a855122: Lock the per-backend fidelity split for off-subset `.reduce()` / `.reduceRight()` reducers and `.flatMap()` projections (callback-body fidelity, Stage 1 of `spec/callback-fidelity.md`).

  These fold/projection methods already run verbatim on JS-runtime adapters (Hono, CSR) and refuse with BF101 + the `/* @client */` escape on DSL adapters — the split existed but had no conformance coverage. Adds `reduce-typeof-body`, `reduce-right-typeof-body`, and `flatmap-typeof-projection` fixtures (a `typeof` guard the evaluator can't lower) and pins each BF101 on all eight DSL adapters, so a regression that either silently mis-lowered them on a DSL backend or refused them on a JS runtime is caught. Completes Stage 1's callback-method coverage.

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

### Patch Changes

- @barefootjs/shared@0.26.0

## 0.25.0

### Patch Changes

- @barefootjs/shared@0.25.0

## 0.24.1

### Patch Changes

- @barefootjs/shared@0.24.1

## 0.24.0

### Patch Changes

- f7f955a: Month/weekday name tokens for date formatting (#2334). `formatDate` gains an explicit `names` table argument (flat 38-slot layout; the `format_date` helper's canonical arity is now 4) and the `MMMM`/`MMM`/`dddd`/`ddd` tokens. The `toLocaleDateString` sugar now admits ANY literal options bag — `{ dateStyle: 'long', timeZone: 'UTC' }`, `{ weekday: 'short', … }` — probing it at build time and shipping the derived pattern plus the name table into the compiled output as an ordinary array argument, so backends stay locale-data-free (type-only) and no runtime ICU/CLDR exists anywhere. Unreproducible forms (era, dayPeriod, 2-digit year, narrow names, non-latn digits) keep refusing loudly per the fidelity rule: reproduce the user's TSX exactly or decline, never approximate.
- cfbfc49: Go adapter: unify value-position conditional lowering on the pipeline `bf_ternary` helper (#2335). The ParsedExpr `conditional()` emitter, boolean sub-conditions, and attribute-value ternaries now all lower to `(bf_ternary <test> <a> <b>)` instead of `{{if}}…{{end}}` action fragments, deleting the fragment special-casing. This also fixes a correctness bug: a ternary used as a boolean sub-condition (`(x ? y : z) && w`) previously returned only its `test`, silently discarding both branches; it now lowers faithfully. The ternary test is coerced to a real Go bool via the new `bf_truthy` runtime helper (JS `Boolean(x)` semantics) when it isn't already a comparison/negation.
  - @barefootjs/shared@0.24.0

## 0.23.0

### Patch Changes

- @barefootjs/shared@0.23.0

## 0.22.0

### Patch Changes

- 0034de7: Repoint conformance-pin tracking URLs at open successor issues (#2319, #2320, #2321) — the previous trackers (#2215, #2038, #2087) are closed. Metadata only: no diagnostic codes, severities, or refusal behavior change.
- fdc5b3e: Add `formatDate(date, pattern, timeZone)` (#2324): a pure-function date formatter with explicit inputs — pattern tokens `YYYY`/`MM`/`M`/`DD`/`D`, timezone `'UTC'` or a fixed `±HH:MM` offset — exported from `@barefootjs/client` and catalogued as the backend-neutral `format_date` template helper. SSR adapters lower the call through the builtin lowering-plugin registry and render it natively on every backend (Go, Ruby, Perl, PHP, Python, Rust) with byte-identical, golden-vector-pinned output; no locale, timezone database, or ICU data is consulted anywhere.
  - @barefootjs/shared@0.22.0

## 0.21.4

### Patch Changes

- @barefootjs/shared@0.21.4

## 0.21.3

### Patch Changes

- @barefootjs/shared@0.21.3

## 0.21.2

### Patch Changes

- @barefootjs/shared@0.21.2

## 0.21.1

### Patch Changes

- 3f7be3d: Fix #2299: an inline-object-typed prop's nested member access
  (`props.cfg.id` where `cfg: { id: number }`) now renders correctly on the
  typed struct backends instead of empty. The inline object type bakes as an
  untyped map (`map[string]interface{}` on Go), so an exact-case dot path
  (`.Cfg.ID`) missed the JS-cased map key. The Go adapter now routes such a
  chain through the case-tolerant `bf_get` runtime getter; Rust already
  rendered it correctly. The `object-catalogued` render divergence is removed
  from both adapters, so the object-synthesis data points now run the oracle
  comparison on every backend.
- f3ec45d: Pin `object-catalogued` (#2277) as a render divergence on the two typed
  struct backends. An inline object-typed prop's nested member access
  (`props.cfg.id`) renders empty on Go and Rust because the inline object type
  doesn't synthesize a named struct/typed field — tracked as #2299. The
  object-synthesis data points still run the oracle comparison on Hono and
  every dynamic backend (Ruby/Python/PHP/Perl).
  - @barefootjs/shared@0.21.1

## 0.21.0

### Patch Changes

- 495a18f: Add #2274: a `date` catalogue entry lowering a zero-arg `Date.prototype` method call on a `Date`-typed prop (`createdAt.toISOString()`, `updatedAt.getUTCFullYear()`, …) to a backend-neutral `helper-call` LoweringNode instead of refusing it as an uncatalogued rich-type method call (#2273's `checkRichTypeMethodCalls` now exempts it).

  - `@barefootjs/jsx`: `date-lowering.ts` registers the `date` builtin lowering plugin recognizing `getUTCFullYear` / `getUTCMonth` / `getUTCDate` / `getUTCHours` / `getUTCMinutes` / `getUTCSeconds` / `getTime` / `toISOString`; the analyzer widens a destructured `Date`-typed prop's rich-type evidence so the plugin (and the #2273 refusal) can see through the destructure.
  - `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/php`, `@barefootjs/perl`, `@barefootjs/rust`: each runtime gains a `date(recv, op)` helper (`bf_date` / `bf.date` / `BarefootJS::Date` / `barefootjs.date`) accepting either the backend's own native date/time value or an ISO-8601 string, normalizing both to the same instant before dispatching `op` — pinned against the JS-normative golden vectors (epoch 0, a pre-1970 instant, a leap day, and the four-digit-year boundary). `getUTCMonth` is 0-based, matching JS; every accessor and `getTime` render as an integer; `toISOString` always renders millisecond precision, UTC.

  The Rust runtime additionally gains a hand-rolled proleptic-Gregorian calendar (`date.rs`, Hinnant's `civil_from_days`/`days_from_civil`) and a `JsValue::Date`/`minijinja::Value` native receiver shape — no new crate dependency.

- 1b782c2: Extend #2274 (Date as the first catalogued rich type) into the oracle
  conformance harness: a `Date`-typed prop can now be a data-point value,
  rendered through every backend and compared live against the JS reference.

  - The adapter test-render prop-bakers transport a `Date` prop as its
    ISO-8601 string, which each backend's shipped `date` runtime helper
    parses — source-literal emitters (Go, Python/Jinja, Perl/Xslate+Mojo)
    gain an explicit `Date` branch; the JSON-payload serializers (Rust's
    `encodeSpecials`, and Ruby/PHP which stringify props directly) carry the
    ISO string through `Date.prototype.toJSON`.
  - `assertJsonDomain` admits the catalogued `Date` type (a real instance, or
    the `{ $date: ISO }` envelope the generated catalogue uses so a `Date`
    survives the committed JSON artifact); the data-point runner materializes
    the envelope back into a `Date` before both render legs, and the
    type-derived adversarial catalogue synthesizes the epoch / pre-1970 /
    leap-day / four-digit-year grid for any `Date`-typed prop.
  - New `date-catalogued` fixture with data points covering `toISOString()`
    and `getUTCFullYear()`.

- ea50cdc: Fix #2289: a fragment-rooted child component (`'use client'` component returning `<>…</>`) now hydrates with its parent's live props — callbacks and reactive getters included — instead of silently losing every function-valued prop.

  - `@barefootjs/client`: `$c` / `findSsrScopeBySlotIn` gain a comment-scope fallback (`findCommentChildScope`) that resolves a child declared by a `<!--bf-scope:<parentId>_<slotId>|h=…|m=…-->` marker, registers its proxy element, and hands it to `initChild` — so the child's init runs with the parent's real prop object rather than never running at all (the props JSON in the marker only ever carried the JSON-safe subset). `getCommentScopeBoundary` now honours a paired `<!--bf-/scope:<scopeId>-->` end marker so a fragment scope's queries stop at its real last root instead of leaking onto later parent-owned siblings (the reported misattached-aria symptom); HTML without the end marker falls back to the old heuristic.
  - `@barefootjs/shared`: new `BF_SCOPE_COMMENT_END_PREFIX` constant.
  - `@barefootjs/hono`, `@barefootjs/go-template`, `@barefootjs/erb`, `@barefootjs/jinja`, `@barefootjs/twig`, `@barefootjs/xslate`, `@barefootjs/mojolicious`, `@barefootjs/blade`, `@barefootjs/rust`, `@barefootjs/php`, `@barefootjs/perl`: fragment-rooted templates emit the paired `bf-/scope` end marker after the fragment's last root.
  - `@barefootjs/router`: region diffing normalizes the new end marker's volatile scope id.

- Updated dependencies [ea50cdc]
  - @barefootjs/shared@0.21.0

## 0.20.0

### Patch Changes

- 35945c6: Fix #2273: refuse a method call on a prop typed as a built-in host rich type (`Date`, `Map`, `Set`, `URL`, …) with no catalogued lowering, instead of silently transliterating it into template syntax that dies at request time.

  `Date` props (and the other host rich types) previously lowered as an opaque passthrough: `createdAt.toISOString()` compiled cleanly and rendered correctly on Hono/CSR, but on the SSR text-template adapters transliterated verbatim into the target syntax (a Go template method-value panic, a Jinja `AttributeError`, …) — a failure only visible once someone actually rendered the page. `checkRichTypeMethodCalls` (`packages/jsx/src/rich-type-refusal.ts`) closes that gap at compile time: it walks every expression position the compiler already lowers into a template and refuses with BF021 as soon as a call's receiver is provably a host rich type (`Date`, `Map`, `Set`, `WeakMap`, `WeakSet`, `URL`, `URLSearchParams`, `RegExp`, `Promise`, `Error`, `Symbol`, `BigInt`, `Function`) with no catalogued lowering. Verified against the full 2500+-unit `packages/jsx` suite and the `ui/components` corpus with zero false positives — the refusal only fires when `rich-type-evidence.ts`'s type resolution can _prove_ the receiver's type from `propsType`/`typeDefinitions`; any receiver it can't prove a type for (signal getter results, untyped/generic receivers, computed access, …) is silently allowed through, matching the existing BF021 filter/sort-comparator refusal's conservative-by-construction design.

  Two exemptions keep the escape hatches intact:

  - `/* @client */` opts the expression out of SSR lowering, same as every other BF021 shape.
  - A call a registered lowering plugin claims (`lowering-registry.ts`, #2057) is exempt — cataloguing an individual rich-type API (e.g. `Date.prototype.toISOString`) is a plugin's job, not a change to this refusal. That catalogue is tracked separately as #2274.

  All nine adapters' `conformance-pins.ts` now pin the new `date-method-uncatalogued` fixture to `{ code: 'BF021', severity: 'error' }` — including Hono, since the refusal runs ahead of `adapter.generate()` and applies even to adapters whose own runtime could otherwise evaluate the call.

  - @barefootjs/shared@0.20.0

## 0.19.1

### Patch Changes

- 5b184a8: Fix #2260: the "controlled component" idiom (an internal signal, a controlled signal seeded bare from a prop, an `isControlled` presence memo, and a derived ternary memo — the shape `ui/components/ui/toggle`, `switch`, and `checkbox` all share) now honours a caller-supplied value in SSR output on every adapter, instead of only the uncontrolled default.

  - **`packages/jsx`**: `freeIdentifiers()` no longer reports the JS value-keyword `undefined` as a free variable (it parses as an `identifier` node, unlike `null`, which is a `literal`). This let `computeSsrSeedPlan`'s `classify()` correctly classify `props.X !== undefined` (the `isControlled` memo) as `derived` instead of `opaque` — the actual root cause on ERB, Jinja, and Rust (minijinja), which all consume the shared SSR-seed-plan machinery. Fixes the `toggle:gen:pressed:true` / `switch:gen:checked:true` / `checkbox:gen:checked:true` data points on those three adapters (their `defaultPressed`/`defaultChecked` sub-case already passed).
  - **`@barefootjs/go-template`**: Go bakes these values into the constructor rather than seeding in-template, and needed three coupled fixes: (1) a new `collectPresenceCheckedPropNames` collector recognizes `props.X !== undefined` as a nillability-requiring consumption, flipping the prop to the existing nillable `interface{}` representation (#2248) — presence is otherwise inexpressible on a concrete `bool` field; (2) `memoInitialFromParsedBody` gained a presence-check branch (`props.X !== undefined` → `in.X != nil`) and a ternary-over-getter-calls branch (`cond() ? a() : b()` where all three are signal/memo getters, not just the pre-existing string-literal-branch case) for the derived `isPressed`/`isChecked` memo; (3) `convertInitialValue`/`getSignalInitialValueAsGo` now type-assert a nillable-flipped prop reference against the consuming signal's own concrete type (unwrapping a `T | undefined` signal type annotation to `T`) instead of a bare reference — needed because the flip in (1) otherwise breaks a sibling signal's own initializer (`createSignal<boolean | undefined>(props.pressed)`) with a Go compile error (`interface{}` value into a `bool` field).

  Removes `toggle`/`switch`/`checkbox`'s `gen:pressed:true`/`gen:checked:true` `skipDataPoints` pins on ERB/Jinja/Rust, and those plus `gen:defaultPressed:true`/`gen:defaultChecked:true` on Go.

- 1c2b116: Fix #2262: `.flat(dynamicDepth)` with a runtime depth of `0` or negative now matches the documented `ToIntegerOrInfinity` contract (shallow copy, not empty) end-to-end on Go and ERB. The depth coercion itself (`coerceFlatDepth` / `coerce_flat_depth`) was already correct — the bug was in stringifying the unflattened nested-array elements afterwards (e.g. `rows.flat(0).join(' ')`):

  - Go: `toString` (used by `Join`/`ConcatStr`) returned `""` for any non-primitive value, including a nested-array element left in place by a no-op flatten — now it recursively comma-joins array elements, mirroring JS's `Array.prototype.toString` (`this.join(',')`).
  - ERB: the shared `string` helper fell through to Ruby's `Array#to_s` (`"[[1], [2]]"`, inspect-style) for array values — now it recursively comma-joins the same way.

  Removes the `array-flat-dynamic-depth:gen:depth:zero` / `:gen:depth:negative` `skipDataPoints` pins on both adapters.

- 1c2b116: Fix #2267: an absent defaultless optional scalar prop consumed as a bare TEXT expression (`{size}` for `size?: number`, no `??`/attribute involvement) now renders empty on Go, matching the JS reference (`undefined` → ""), instead of the concrete field's zero value (`0`).

  `resolvePropGoType`'s existing `interface{}` nillable flip (previously driven only by `??` consumption, #2248, and bare-omittable-attribute consumption, #2259) now also covers bare text-position consumption via a new `collectTextConsumedPropNames` collector. The text emitter (`renderExpression`) routes a flipped prop's bare reference through the runtime's nil-safe `bf_string` stringifier (`""` for nil, otherwise identical formatting to `text/template`'s own default printing) instead of a raw `{{.X}}` — a bare `{{.X}}` would print a nil `interface{}` as the literal `<no value>`, not empty.

  Adds the `bare-text-optional-scalar` fixture (adapter-tests) pinning the `present` / `absent` / `zero` data points.

- 5270372: Fix #2254: Go's `??` nullish gate now applies in **condition position** (ternary tests / `{{if}}` paths, reached via `convertConditionToGo`), not just plain expression-interpolation positions.

  `renderConditionExpr`'s `logical` case unconditionally emitted Go's truthiness-based `or` for both `&&` and `??`, so a nillable-lowered optional prop's present-but-empty value (`''`/`0`/`false`) wrongly fell back to the `??` default when tested in a condition — e.g. `(props.label ?? 'Default') === 'Default' ? <A/> : <B/>` rendered `<A/>` for `label=""`, diverging from JS (which keeps `''` since it's present, not nullish). The sibling `logical()` emitter (used for other expression positions) already routed nillable operands through the nil-testing `bf_nullish` helper since #2248/#2252; this brings the condition-position emitter in line with it via the same `nillablePropNameOf` gate.

- 1c2b116: Fix #2256: JS `??` nullish semantics now cover a single-hop member-access left operand rooted at a nillable optional-object prop (`user?.name ?? 'anonymous'`), not just a bare prop reference. Both `collectNullishConsumedPropNames` (the `interface{}`-flip seam) and the `??` emitter's `nillablePropNameOf` gate previously matched only `label` / `props.label` shapes, so `user?.name ?? '…'` fell through to the truthiness-based `or` — collapsing a present-but-empty `""` member into the fallback where JS keeps it. Both now recognize the ROOT of a single-hop member chain (`user` in `user?.name`); an optional-object prop already lowers to nillable `map[string]interface{}` by construction, and the existing `bf_get` nil-safe `?.` lowering already returns Go `nil` on a missing root, so gating on the root is sufficient — no new runtime helper needed. A deeper chain (`props.user?.name`, `user?.address?.city`) is unaffected — same single-hop `?.` caveat already documented on the `member` `ParsedExpr` variant.

  Removes the `optional-chaining-prop:empty-name` `skipDataPoints` pin.

- 3eebfb5: Fix #2266: `Slot`'s `asChild` pattern with a plain-text child (`<Button asChild>Submit</Button>`) no longer hard-errors on Go or diverges on Mojolicious.

  Both adapters previously lowered the framework's `isValidElement(x)` predicate as bare truthiness on `x`. A passed-through JSX child is represented as pre-rendered markup on both SSR models, so a non-empty plain-text child was truthy and wrongly took `Slot`'s element-merge branch (`children.tag`/`children.props`) — Go hard-erred dereferencing `.Props` on a string (`can't evaluate field Props in type interface {}`); Mojolicious had no `isValidElement` primitive mapping at all and died on an undeclared `$isValidElement` stash lookup under `use strict`.

  - Go: new `bf_is_element` runtime helper (`IsValidElement`, `bf.go`) does a real reflect-based shape check (a map/struct carrying both `tag`+`props`, case-insensitively) — mirrors JS's `'tag' in x && 'props' in x`. `isValidElement(x)`'s lowering now calls it instead of a bare truthiness check.
  - Mojolicious: new `is_element` method on the shared `adapter-perl` runtime (`BarefootJS.pm`, also used by Xslate), and a new `isValidElement` → `bf->is_element(...)` entry in `MOJO_TEMPLATE_PRIMITIVES`.

  ERB/Jinja/Rust/Twig/Blade/Xslate already passed this fixture's data points and are unaffected.

  Removes the `button:gen:asChild:true` / `kbd:gen:asChild:true` `skipDataPoints` pins on Go and Mojolicious.

- 1c2b116: Fix #2255: `.length` on a string now counts UTF-16 code units, matching JS `String.prototype.length`, on all 8 template adapters — previously each backend counted either bytes (Go's native `len`) or Unicode codepoints (every other backend's native string-length primitive), both of which diverge from JS for an astral-plane character (a surrogate pair in UTF-16, e.g. '👍' — length 2 in JS, 1 under codepoint-counting).

  - Go: new `Length`/`bf_length` runtime helper (`bf.go`), used by the `.length` member lowering's generic (non-array, non-loop-slice) fallback. The array-only specialized `.length` shapes (filter-result count, memo-backed loop slice count) are unaffected and stay on native `len`.
  - ERB: the `.length` lowering now routes through the shared `bf.length` runtime helper (previously called Ruby's native `.length` directly) so both call sites share one UTF-16-aware implementation.
  - Jinja/Rust/Twig/Blade/Xslate/Mojolicious: fixed in place in each backend's shared `bf.length` runtime function (already the uniform `.length` dispatch point on 5 of the 6); Mojolicious additionally had a second `.length` lowering (a string-receiver fast path emitting Perl's native `length()` directly) now routed through the shared `bf->length` helper too.

  All fixes implement the same UTF-16 code-unit count: iterate codepoints, count 1 for a Basic-Multilingual-Plane codepoint and 2 for an astral one (U+10000-U+10FFFF).

  Out of scope: the separate `ParsedExpr` Evaluator subsystem (used for `.sort()`/`.filter()`/`.reduce()` callback bodies) has its own `.length` implementation with a documented, deliberate astral-plane divergence (`spec/compiler.md`, "byte-isomorphic between backends" contract) — unrelated to and unaffected by this fix.

  Removes the `string-length-text:multibyte` (Go only) and `string-length-text:astral` (all 8 backends) `skipDataPoints` pins.

- cff038f: Fix #2261: dynamic `style={{ … }}` object-literal values that could break out of a CSS declaration now match Hono's oracle behavior — the unsafe `key:value` pair is dropped entirely — instead of being kept (merely HTML-escaped) as every non-Hono adapter previously did.

  Hono's own `hasUnsafeStyleValue` guard (`hono/jsx/utils.ts`) is a hand-rolled structural scan for characters that could escape a CSS declaration (unbalanced quotes/brackets, bare `;`/`{`/`}`, unterminated comments) — NOT real CSSOM property validation. It is the contract every adapter's SSR output must match byte-for-byte.

  Each adapter gains a single `style_object`/`bf_style_object`/`StyleObjectToCSS` runtime helper (ported byte-for-byte from Hono's scan) that builds the whole CSS string at once: unsafe pairs are omitted, safe values are still HTML-escaped afterward (a structurally "safe" value can still carry a literal `"`/`'`/`&`). `tryLowerStyleObject` in each adapter now emits a single call to this helper instead of per-pair string interpolation.

  - Go: `hasUnsafeStyleValue` + `StyleObjectToCSS` in `bf.go`, registered as `bf_style_object`.
  - ERB/Rust/Jinja/Twig/Blade/Xslate/Mojolicious: analogous `style_object` runtime methods (Rust and PHP and Perl runtimes are each shared across two adapters — minijinja, Twig+Blade, and Xslate+Mojolicious respectively).

  Removes the `style-object-dynamic:gen:color:markup` `skipDataPoints` pin from all eight adapters' conformance tests.

  - @barefootjs/shared@0.19.1

## 0.19.0

### Minor Changes

- 2246d40: Destructured optional props keep their TypeInfo and optional flag (#2259). `{ size }: { size?: number }` now resolves in `propsParams` exactly like the props-object style: primitive members carry their concrete type, every member carries `optional` derived from the type's `?` (or a destructure default), and generated export signatures render the `?` again. The client JS no longer synthesizes a zero default when extracting a defaultless optional prop — the binding stays `undefined` when absent, matching JS destructuring semantics and the SSR seed.

  The Go adapter additionally recognises the destructured `x ?? <literal>` signal seed (matched structurally on the signal's `ParsedExpr`), so the #2248/#2252 hoisted-fallback/nillable machinery now fires for destructured components instead of seeding the signal with a literal zero, and an optional no-default scalar consumed as a bare omittable attribute (`rows={rows}`) takes the same `interface{}` flip so the `{{if ne .X nil}}` omission guard keeps firing now that the field would otherwise resolve concrete.

  The dynamic-template adapters (ERB / Jinja / Mojolicious / Rust / Twig / Blade / Xslate) widen `collectNullableOptionalProps` to declared-optional primitives, keeping Hono-style attribute omission for optional props that previously arrived untyped — this also extends the omission guard to props-object-style optional primitives, matching the reference render.

  Known output change on Go: a destructured optional scalar consumed as a bare TEXT expression now renders its zero value when absent (the pre-existing props-object behavior) instead of empty — tracked as #2267.

- 8803c4d: Fix #2248: JS `??` on an optional scalar prop now carries real nullish semantics on Go. An optional `string`/`number`/`boolean` prop consumed by `??` (with a non-zero-equivalent fallback and no destructure default) lowers to the adapter's established nillable `interface{}` representation, so "absent" is distinguishable from an explicit `''`/`0`/`false` at render time:

  - Template position: `{{bf_nullish .Label "Default"}}` (new runtime helper — falls back on nil only) replaces the truthiness-based `{{or …}}`, which collapsed a present-but-empty `""` into the fallback.
  - Signal seeds (`createSignal(props.size ?? 1)`): the constructor hoist checks `if in.Size != nil` instead of `if size == 0`, so an explicit `Size: 0` input is honoured (JS `0 ?? 1` is `0`). Numeric props coerce through new exported `bf.ToInt` / `bf.ToFloat64` (an untyped `Size: 3` literal boxes as `int` even for a float64-shaped prop); string/bool assert directly.
  - The flipped props join the existing nillable behaviours (bare-attribute omission on nil) by construction, and assignment ergonomics are unchanged — plain literals assign into `interface{}` fields.

  Generated-code API note: for exactly these props the `XxxInput` / `XxxProps` struct fields change from a concrete scalar type to `interface{}`. Props with a destructure default (`{ className = '' }`) or a zero-equivalent fallback (`?? ''` / `?? 0` / `?? false`, where nullish and truthiness semantics coincide) keep their concrete types.

  Found and verified by the data-point oracle conformance suite: the Go adapter's `skipDataPoints` entries for `nullish-coalescing-text` are removed, and all four adversarial points now match the JS reference render on real Go.

### Patch Changes

- a5a7930: Fix `test-render`'s prop-to-Go-literal string emission: string props were interpolated into the generated `main.go` with quote-only (or no) escaping, so a `"`, backslash, or newline in a prop value broke the render harness at Go compile time. All four emission sites now share `goStringLit` (`JSON.stringify`, whose escapes are a subset of Go's interpreted-string-literal escapes). Found by the data-point oracle conformance pilot (`spec/subset-conformance.md`): the `html-in-label` adversarial point passes on real Go after the fix.
  - @barefootjs/shared@0.19.0

## 0.18.7

### Patch Changes

- b5ccd0d: Fix #2236: two independent Go template adapter gaps in loop-param-shadowing
  resolution, both previously flagged as "not fixed" tracked residuals in the
  #2221/#2212 changesets.

  Slice A: `convertExpressionToGo`'s bare-identifier fast path (the
  "inline a function-scope literal const" shortcut, e.g. `totalPages`) is a
  string-keyed check over the raw JS source text, reached directly by call
  sites like attribute emission (`key={count}` → `data-key`) that never go
  through `identifier()` — the `ParsedExprEmitter` method that already carries
  loop-shadow guards (`loopParamStack` / `isOuterLoopParam`, mirrored from
  `resolveModuleStringConst` / `resolveModuleNumericConst`). A `.map((count) =>
...)` callback param shadowing an outer `const count = 7` got the OUTER
  literal inlined at the `data-key` position even though the text position
  (which does go through `identifier()`) correctly resolved to the per-item
  value. Guarded with the same loop-shadow checks the sibling resolvers use;
  unlike the Twig-family's coarse `collectLoopBoundNames` trade-off, Go's guard
  is scope-precise (it consults the live `loopParamStack`), so a const whose
  name is loop-bound elsewhere in the component still inlines correctly at a
  genuinely non-shadowed occurrence outside any loop.

  Slice B: Go's own `collectStringValueNames` (`prop-classes.ts`) was ported
  from Blade before #2212 added the `collectLoopBoundNames` exclusion, so it
  lacked the loop-bound-name subtraction every other adapter's prop-classes.ts
  has. An outer string-typed prop/signal shadowed by a `.map()` callback param
  of the same name still poisoned the shadowed occurrence's type resolution —
  `1 + label` inside `values.map((label) => ...)` (with an outer `label:
string` prop) emitted `bf_concat_str` (string concat, "1" + "1" → "11")
  instead of `bf_add` (numeric addition, 1 + 1 → 2). Fixed by porting the full
  #2212 shape the sibling adapters carry: same-file local consts join the
  string set (so an outer `{label + suffix}` with `suffix = '!'` still
  classifies as concat via its other operand once `label` is subtracted) and
  loop-bound names are excluded via `collectLoopBoundNames`. The exclusion is
  the accepted #2212 coarse trade-off (a flat, component-wide name set), not
  scope-precise like slice A: a genuinely non-shadowed occurrence outside the
  loop, whose name happens to be loop-bound elsewhere, also falls back to
  numeric `bf_add`. Safe (never silently-wrong string output), just imprecise.

  With both fixed, the shared `loop-param-shadows-outer-name` conformance
  fixture (#2212/#2221/#2222) now renders at reference parity on Go — its
  `render-divergences.ts` entry is removed.

- a64460c: Fix #2228: a `.filter(pred).map(item => <Child prop={item} …/>)` loop whose body is a single child component ranges over the WRAPPER Props slice (`{{range $_, $todo := .TodoItems}}` — `TodoItemProps` per item), but the inline filter predicate lowered loop-param field accesses as if the dot were the raw datum: `t.done` → `.Done`. The wrapper struct has no top-level `Done`; the datum lives nested under the prop that receives the loop param verbatim (`todo={todo}` → `.Todo.Done`). `html/template` resolves struct fields at execute time, so this shipped silently whenever the predicate branch happened to be short-circuited away (todo-app-ssr's SSR default `filter === 'all'` masks both `.Done` branches via Go's `and`/`or` short-circuit) and 500'd with `can't evaluate field Done in type TodoItemProps` the moment a non-'all' initial filter made the branch reachable.

  `renderLoop`'s filter-predicate lowering now derives the datum-carrying field from the child's props (the first non-event prop whose value is a bare reference to the loop param, capitalized with the same `capitalizeFieldName` the struct generator uses — never hardcoded) and threads it through `renderPredicateCondition` → `renderFilterExpr`, which qualifies loop-param references (`t`, `t.done`, `t.isDone()`) through that field (`.Todo`, `.Todo.Done`, `.Todo.IsDone`). Outer-scope `$.`/signal references and all non-wrapper filter call sites (plain-element loop bodies, standalone `.filter()`/`.find()`/`.every()` lowering) are unchanged — they keep the bare `.`/`.Field` forms. `sortComparator` lowering is unaffected: it goes through `bf_sort_eval`/`bf_sort`, whose Go-side reflection reader (`getFieldValue`) operates on the slice values themselves, not the `{{if}}` dot path; the loop `key` (`data-key`) renders inside the child template against its own Props and was already correct.

- e0bb7af: Fix the record-member sibling of #2236's bare-identifier gap, found by the new `loop-param-shadows-record-const` conformance fixture: `resolveStaticRecordLiteralIndex` (the fast path resolving `IDENT['key']` / `IDENT.key` against a module-scope object-literal const, e.g. the icon registry's `strokePaths['chevron-down']`) had no loop-shadowing guard, so `rows.map((cfg) => cfg.x)` under a module `const cfg = { x: 'outer-lit' }` baked `outer-lit` into every iteration of the SSR template. The guard is the same scope-precise check the bare-identifier fast path got in #2236 (now factored into a shared `isLoopShadowedName`, including the `loopBindingStack` scan for destructured callbacks); the shadowed occurrence falls through to the generic lowering and resolves the member through the loop binding (`{{.X}}`). Non-shadowed module record lookups are unchanged.
- c80d35a: Fix #2224: the two static-array `.map()` loop shapes #2208 deliberately left refused on the Go template adapter no longer refuse with BF101.

  1. A static array-of-objects loop whose body is a PLAIN ELEMENT (no child component), e.g. `const items = [{ label: 'Alpha' }, ...]; return <ul>{items.map(item => <li key={item.label}>{item.label}</li>)}</ul>`. `html/template` has no slice/map literal syntax and Go has no `.{Name}s`-shaped template target to bake into for an element body (that only exists for #2208's child-component shape), so rather than synthesizing a Go struct type for the item shape, the adapter now UNROLLS the loop body once per item at template-generation time — substituting each item's statically-known field values directly into text/attr/key positions instead of emitting a `{{range}}`. See `packages/adapter-go-template/src/adapter/analysis/static-element-loop-bake.ts` for the exact (conservative) acceptance gate: the callback param must be a simple identifier with no index binding, no `.filter()`/`.sort()`/`.entries()`-style chaining, a single-root non-conditional body, and every dynamic value in the body (text, attributes) must resolve to a scalar directly against the item — a signal/memo call, an index-param reference, a reference to any other non-static local, a nested loop/conditional/component, or a non-scalar field anywhere in the body keeps the existing BF101 refusal rather than risk silently wrong output. The unrolled markup keeps the same `<!--bf-loop:id-->` marker pair, `data-key` attributes, and text scope comments a dynamic loop emits, so CSR hydration (compiled by the separate, unaffected `ir-to-client-js.ts` pass) still finds the same DOM shape.

  2. An inline, unnamed array literal directly in the `.map()` call (no named local const), with either a child-component or plain-element body — previously refused with `BF101: Expression not supported: [...]` because `renderLoop` unconditionally ran the loop's array expression through the shared `isSupported` gate (which refuses a standalone object literal) even when the loop was independently baked via `resolveStaticLoopSource`/`analyzeBakeableStaticChildLoop`, whose result made that conversion's return value unused. The Go adapter now skips converting the array expression at all for a child-component loop body (baked or not, the `{{range}}` source is always `.{ComponentName}s` regardless) and, for a plain-element body, routes it through the same static-unroll path as a named const.

- 1cab45b: Fix #2209: the conformance test harness (`test-render.ts`, not any build/compile path) can now seed a signal initializer or prop default whose source is a compound expression over `props` — e.g. `(props.initialTodos ?? []).map(t => ({ ...t, editing: false }))` — instead of only recognizing a small fixed catalogue of regex-matched shapes (`props.x`, `props.x ?? default`, a bare literal).

  `@barefootjs/jsx` adds `evaluateSignalInit`/`tryEvaluateSignalInit` (`signal-init-eval.ts`), a test-harness-only sandboxed real-JS evaluator (`new Function`, with a blocked-globals allowlist and a JSON-shaped-value transport check) that replaces 7 near-duplicate regex-based evaluators previously copy-pasted across each template-string adapter's `test-render.ts`. Every prior recognized shape still works identically; the compound `.map()`/spread shape (and any future shape over `props` + literals) now resolves correctly instead of silently seeding `null`/unset.

  Go template additionally replicates, in its generated test-harness render program, the documented "the route handler populates a signal-backed loop-body child-component slice at request time" contract (`buildDynamicChildLoopSeeding`) — the constructor already seeded the loop's datum slice correctly; only the child-component Props slice the template ranges over had no harness-side population path.

  `todo-app` / `todo-app-ssr` graduate out of `render-divergences.ts` on all 8 adapters and now render byte-correct against the Hono reference.

- 752ee52: Fix #2208: a `.map()` loop source that is a fully-static array/object literal — either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a function-scope local `const` with no prop/signal/function-call dependency in its initializer — no longer refuses with BF101 on any of the 8 non-Hono template adapters.

  `@barefootjs/jsx` adds `evaluateStaticLiteral`/`resolveStaticLoopSource` (`static-literal.ts`), a shared compile-time evaluator for a `ParsedExpr` that resolves to a fully compile-time-known JS value. The 7 template-string adapters (Jinja, minijinja/Rust, Twig, Blade, ERB, Mojolicious, Xslate) each serialize the resolved value into their own native array/object literal syntax and inline it directly in the loop header, the same way a module-scope const's value is already seeded. A runtime-computed local (`Object.entries(props.tags).filter(...)`, #2069) is unaffected and still refuses.

  Go template additionally bakes each item's child-component props and `data-key` directly into the generated `New<Name>Props` constructor when the loop body is a single child component with a plain-value prop set (`analyzeBakeableStaticChildLoop`), since Go's `{{range .ListItems}}` template already exists for that shape and only needed the constructor data. A plain-element loop body (no child component) is out of scope for this fix on Go — see the follow-up issue for that narrower gap.

  - @barefootjs/shared@0.18.7

## 0.18.6

### Patch Changes

- 4144cb2: Lower `dangerouslySetInnerHTML={{ __html: '...' }}` on the 8 non-Hono template adapters (blade, erb, go-template, jinja, minijinja, mojolicious, twig, xslate) when `__html` is a compile-time string literal — previously this refused with `BF101` on every template adapter (Hono/CSR already rendered it correctly). The literal is spliced directly into the adapter's own template source as trusted text, guarded per-adapter against that language's own template metacharacters (`{{`/`{%`/`{#` for Go/Jinja/minijinja/Twig, `<%` for ERB/Mojolicious, `{{`/`{!!`/`<?`/`@directive` for Blade, `<:` for Xslate) so a literal containing one of those sequences refuses loudly instead of being silently reinterpreted as a live template construct. A dynamic (non-literal — signal, prop, template literal with substitutions, local `const`) `__html` value still refuses with a purpose-built `BF101` on all 8 template adapters; Hono/CSR continue to support it. Recognition, static-literal extraction, and the per-adapter metachar guards all live in one shared module (`packages/jsx/src/adapters/dangerous-inner-html.ts`) so the injection-safety-relevant policy is defined in exactly one place. Dynamic-value support on template adapters is tracked separately: https://github.com/piconic-ai/barefootjs/issues/2215.
- 20a3d27: Resolve a bare-identifier callback passed to a value-position higher-order array method (`tags.map(format).join(' ')`, where `format` is a same-file `const`/`function` declaration rather than an inline arrow) to its declaration, one hop, reusing the same scope-resolution machinery #2090 established for `.sort(fnref)` comparators. Previously this refused with `BF101` on every non-Hono template adapter since there was no arrow body to serialize into the runtime evaluator. Generalizes to every method in the higher-order callback set (`map`, `filter`, `sort`, `toSorted`, `reduce`, `reduceRight`, `every`, `some`, `find`, `findIndex`, `findLast`, `findLastIndex`, `flatMap`), not just `.map`. Resolution respects lexical scoping — a bare identifier bound by an enclosing callback arrow's own parameter, or by an enclosing loop's item/index variable, is left unresolved rather than mis-resolved against a same-named module-scope const/function. Also fixes all 7 non-go-template adapters (Blade, Twig, Jinja, minijinja, ERB, Mojolicious, Xslate) whose text-position expression rendering wasn't threading the IR-carried pre-parsed expression tree through, silently discarding the resolution (and any other future `.parsed`-carried optimization) for that position.
- 3c42d3f: Fix the conformance test harness (`test-render.ts`, `conformance-pins.ts`, `render-divergences.ts`) to pass `siblingTemplatesRegistered: true` when rendering fixtures with sibling components, matching `bf build`'s real semantics. This was a test-only gap — no adapter runtime or codegen behavior changes — that spuriously refused `static-array-children`, `todo-app`, and `todo-app-ssr` with `BF103` in the conformance suite even though the shape works in real usage (#2205).
  - @barefootjs/shared@0.18.6

## 0.18.5

### Patch Changes

- 764bc23: Fix numeric/boolean JSX-expression literal props on a child component (`count={5}`, `active={true}`) rendering as Go zero values (`0`/`false`) instead of the actual literal.

  `emitStaticChildInstances` builds each nested child component instance's `<Child>Input{...}` Go struct literal from the parent's JSX attributes. A plain quoted string attribute (`label="mail"`) is a distinct `AttrValue` kind (`literal`) handled separately and unaffected. `count={5}`/`active={true}` are curly-brace attributes — always `kind: 'expression'` regardless of what's inside the braces — so they fell to `resolveDynamicPropValue`, which only recognized a signal/memo getter call or a comparison against one. A bare `5`/`true` matches neither, so the field was silently OMITTED from the struct literal entirely, defaulting to Go's zero value.

  The `expression`-kind branch now checks the attribute's structured `parsed` tree (already attached during IR construction) for `kind: 'literal'` before falling to `resolveDynamicPropValue`, and emits the literal's Go representation directly — the reliable structural signal, rather than re-matching the raw source text.

  `child-primitive-props` graduates from a render divergence to a passing render.

- 7bd1762: Decode JSX character references in Phase 1 and escape static content on emit. JSX defines `&copy;` in literal text (and in quoted attribute values) as the character `©` — Babel, esbuild, and TypeScript's JSX emit all decode at parse time — but the compiler carried the RAW source text through the IR, so every template adapter re-emitted the undecoded entity (`html-entity-text` divergence) and none escaped HTML metacharacters in static attribute values (`static-attr-escape`: `title="Fish & Chips"` reached the output unescaped). Phase 1 now decodes via the new `decodeEntities` (`@barefootjs/shared`; numeric references fully, named references from a curated table — unknown names degrade consistently on every backend), so `IRText.value` and static attribute values carry the semantics. Emission escapes per context: the eight template adapters and the client-JS `innerHTML` template builders route static text and attribute values through the shared `escapeHtml` (`& < > "`), and the Hono adapter re-encodes for JSX source (adding `{`/`}`). Both fixtures graduate from all eight adapters' `renderDivergences` declarations and from the CSR conformance skip list.
- 7772e8c: Make the `ParsedExpr` evaluator's `Number()` / ToNumber string coercion JS-faithful on the Go and Ruby backends, closing two divergences from the JS reference (the evaluator subset allows none). Both surface when a `map` / `filter` / `sort` / `reduce` callback body coerces a string field, e.g. `.filter(x => Number(x.code) > 0)`.

  - **Ruby (`@barefootjs/erb`)** — `Number("5.")` **raised** `ArgumentError` (Ruby's `Float()` rejects a trailing decimal point), aborting SSR with a 500 where JS returns `5`. `parse_numeric_string` now normalizes a `.` not followed by a digit (`"5."` → `"5"`, `"5.e3"` → `"5e3"`) before converting, and wraps the conversion so a coercion can never raise (falls back to `NaN`). The accepted grammar is unchanged.
  - **Go (`@barefootjs/go-template`)** — `evalToNumber` delegated to `strconv.ParseFloat`, which **over-accepts** forms JS's `Number()` rejects: underscore digit separators (`"1_000"` → `1000`, JS `NaN`) and hex-float syntax (`"0x1p4"` → `16`, JS `NaN`), and turned decimal overflow into `NaN` (`"1e1000"`, JS `Infinity`). It now gates on the JS decimal `StringToNumber` grammar (anchored regexp: sign, integer/fraction digits, exponent — ASCII digits only), handles the exact `Infinity` / `+Infinity` / `-Infinity` spellings, and passes `strconv.ErrRange` results (±Inf) through instead of discarding them. Radix-prefixed integer strings (`0x` / `0o` / `0b`) remain `NaN`, unchanged (the documented radix-divergence region shared with the other backends).

  Ten `Number(...)` cases pinning the decimal numeric-string grammar (leading/trailing dot, sign, exponent, whitespace, underscore rejection, hex-float rejection, overflow → ±Infinity) are added to the shared evaluator vector corpus (`eval-vectors.json`), so all five evaluator backends (Go, Ruby, Perl, Python, PHP) are held to JS parity here going forward.

- 69bfd35: Thread the `.map()` index param through the list-item event-delegation dispatcher. When a delegated handler closed over the callback's index (`items().map((item, i) => <button onClick={() => handle(i)} />)`), `bf build` lowered the per-item handler into a single delegated listener that re-derived the _item_ from `data-key`/DOM position but dropped the _index_ — so `i` was a dangling reference and the handler threw `ReferenceError: i is not defined` the first time it fired (item-property access like `item.id` worked because that was re-derived). The dispatcher now re-derives the index from the same runtime source the item comes from — `arr.findIndex(...)` for keyed lookups, the already-computed DOM position for the index-based lookups — and binds it under the user's param name. Output is unchanged for handlers that don't reference the index.
- 63ff687: Fix a prop re-forwarded through a nested child-component invocation (`<Leaf text={props.label} />` inside `Middle`, itself invoked from `Parent`) rendering EMPTY on the Go template adapter — three-level composition (Parent → Middle → Leaf) lost the threaded value at the second hop.

  `emitStaticChildInstances` builds each nested child instance's `<Child>Input{...}` struct literal from the parent's own JSX attributes. A LITERAL attribute value (`<Middle label="threaded" />`) bakes straight to a Go string literal — this is why two-level composition with a literal prop already worked. A bare passthrough of the CALLER's own prop (`text={props.label}`, or the destructured form `text={label}`) is different: it's an `expression`-kind attribute value with no `.parts` (those only exist for template-literal/lookup shapes), so it fell to `resolveDynamicPropValue`, which only recognized a signal/memo getter call (`foo()`) or a `getter() === 'lit'` comparison — never a bare identifier or `props.X` member access. Neither pattern matched, so the field was silently omitted from the struct literal entirely, leaving it at Go's zero value (`""`) instead of erroring.

  `resolveDynamicPropValue` now recognizes an EXACT bare `<name>` or `props.<name>` reference (no `??`/`||` fallback suffix — that isn't a pure passthrough) whose name matches one of the current component's own declared props, and resolves it to `in.<Field>` — the current component's own Input struct field for that same prop, i.e. a direct passthrough.

  `grandchild-composition` graduates from a render divergence to a passing render.

  Note: a SEPARATE, unrelated CSR/hydration-side divergence for this same fixture (`grandchild-composition`'s client-JS scope-id derivation reusing the parent's scope id instead of deriving its own, in `packages/adapter-tests/src/__tests__/csr-conformance.test.ts`) is NOT addressed here — this fix is scoped to the Go SSR render-divergence only.

- 73927ab: Support a JSX element passed as a non-`children` prop (`<Card header={<strong>Title</strong>}>`, the slot / render-prop-lite pattern) on all 8 template adapters. Every adapter already had a mechanism to forward the reserved `children` slot from a parent template into a child render (a captured buffer slice, a `{% set %}` block, a Kolon macro, a Go struct field, ...); named JSX-valued props reuse that exact same mechanism, keyed by the prop's own name instead of `children`, rather than inventing a new shared capture path.

  - **Go**: bakes the value the same way real children are baked (`extractTextChildren` / `extractHtmlChildren`, falling back to `extractScopedHtmlChildren` when the root needs the parent's runtime scope id) and emits it as its own struct field.
  - **Jinja / Twig / Rust (minijinja)**: a `{% set captureName %}...{% endset %}` block per named slot, passed as a dict/hash entry.
  - **Text::Xslate**: a Kolon `macro NAME -> () { ... }` per named slot, called immediately in the hash literal.
  - **Blade**: a PHP output-buffering capture (`ob_start()` / `ob_get_clean()`), wrapped in `$bf->backend->mark_raw(...)` so the child's `{{ }}` doesn't re-escape it.
  - **Mojolicious / Text::Xslate (Perl)**: a `begin %>...<% end` capture (Mojo) / immediate macro call (Xslate) passed into `render_child`'s named-arg list. The shared `BarefootJS.pm` runtime's `render_child` now materializes _every_ prop value (previously only the reserved `children` key) — a no-op for any value that isn't a captured CODE ref, so this generalizes safely to both backends.
  - **ERB**: the same output-buffer-slice capture already used for `children`, but ERB's `<%=` (unlike every other adapter's template tag) has no built-in "safe string" wrapper it can bypass escaping on for a read-back, so the runtime gains one: a new `BarefootJS::SafeString` marker class, returned by `Backend::Erb#mark_raw` (previously an identity no-op) and recognized by `Context#h` to skip re-escaping already-finished HTML forwarded across a parent/child template boundary.

  `jsx-element-prop` graduates from a render divergence to a passing render on all 8 template adapters.

- e5814a3: Support `Math.min(a, b)` / `Math.max(a, b)` / `Math.abs(v)` over a signal on all 8 template adapters. `Math.floor`/`Math.ceil`/`Math.round` were already registered in each adapter's `templatePrimitives` map (the per-adapter "identifier-path callees rendered in template scope" registry — the shared parser already recognized all six `Math.*` methods uniformly), but `min`/`max`/`abs` were missing entries, so calling them over a signal silently rendered empty.

  Added `Math.min` (arity 2), `Math.max` (arity 2), and `Math.abs` (arity 1) to each adapter's `templatePrimitives` constants table, backed by a runtime helper per language: Go's new `Abs` (`bf.go`, alongside the existing `Min`/`Max`), the shared Perl runtime's `min`/`max`/`abs` (Mojolicious + Text::Xslate, `CORE::abs` to avoid an ambiguous-call warning against the package's own `abs` sub), Python's `min`/`max`/`abs` (native `min`/`max`/`abs`-shaped logic with explicit NaN guards), Ruby's `min`/`max`/`abs` (guarding `#nan?` calls the way `finite_number?` already does, since `number()` can return a plain Integer), the shared PHP runtime's `min`/`max`/`abs` (Twig + Blade), and Rust's `js_min`/`js_max`/`js_abs` (`num.rs`) wired into the minijinja adapter's method dispatch.

  Every `min`/`max` implementation propagates NaN explicitly rather than relying on native comparison operators or built-ins: JS `Math.min(NaN, 5)` is `NaN`, but a native `<`/`>` comparison against NaN is always false in IEEE-754 (silently picking the non-NaN operand), and Rust's `f64::min`/`f64::max` specifically follow IEEE-754 `minNum`/`maxNum` semantics (return the non-NaN operand when only one side is NaN) rather than JS's either-NaN-wins-NaN rule. Fixed a related, previously-uncaught bug this exposed in Go's **existing** `Min`/`Max` (predating this PR, only surfaced once these methods gained golden-vector coverage): they converted operands via `toFloat64`, which silently coerces an unrecognized type (e.g. a non-numeric string) to `0` instead of `NaN` — switched to `Number` plus explicit `math.IsNaN` guards.

  New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) cover order-independence, negative operands, and NaN propagation for `min`/`max`, plus negative/positive/zero/NaN for `abs`, run against Go, Perl, Python, Ruby, and PHP via the shared cross-language harness, with a matching Rust vector test. Hand-written unit test coverage added to each runtime's `template_primitives`-style suite (Perl, Python) mirroring the same cases.

  `math-methods` graduates from a render divergence to a passing render on 7 of 8 template adapters. Go alone keeps the divergence, now with an updated, accurate reason: the fixture's fractional signal value (`-7.6`) is typed as Go `int` (zero value) rather than `float64` — the same root cause already tracked as the separate `number-tofixed` divergence (`typeInfoToGo`'s `kind: 'primitive'` branch hard-codes any TS `number` to Go `int`, never consulting the literal value), not a registry gap; `Math.min`/`Math.max`/`Math.abs` are now correctly registered and lowered on Go.

- b536269: Fix a memo derived from another memo (`label = createMemo(() => doubled() + 1)`, where `doubled` is itself `createMemo(() => count() * 2)`) rendering EMPTY on the Go template adapter — only the first derivation layer SSR-computed correctly.

  `memoInitialFromParsedBody` (`memo/memo-compute.ts`) resolves a memo's SSR initial-value expression by looking up its dependency's getter name — but its arithmetic-binary-op branch (`() => <ref> <op> <int>`) and its bare-getter branch (`() => getter()`) each did this with a `signals.find(...)`-only lookup, never consulting `ctx.state.currentMemos`. `doubled` is a memo, not a signal, so `label`'s dependency on it was never recognized at all; the field was silently omitted from the constructor, defaulting to Go's zero value (`nil`, since the type inferencer also couldn't resolve a concrete type once the fold failed).

  The fix routes both branches through the existing `resolveGetterValueAsGo` helper (already used by this file's ternary-condition and filter-arm-sibling resolvers for exactly this signal-or-memo distinction) instead of hand-rolling a signals-only lookup — it checks `signals` first (unchanged behavior for a signal-derived memo like `doubled`), then falls back to `ctx.state.currentMemos` and recurses with the same `resolving`-set self/mutual-reference guard the other call sites already use, correctly folding an arbitrarily deep memo chain rather than just one level.

  The arithmetic branch also now parenthesizes a compound `depInitial` (detected by the presence of whitespace — a signal's own initial value is always a simple atom and never needs it) before splicing it under the memo's own operator, so a differently-shaped chain (e.g. `inner = () => count() + 1` then `outer = () => inner() * 2`) can't silently invert precedence (`3 + 1 * 2` = 5 in Go vs JS's `(3+1)*2` = 8) the way an unconditional bare substitution would have.

  `memo-chain` graduates from a render divergence to a passing render.

  **Known residual limitation**: a sibling shape — a boolean SELECTION memo derived from another memo (`sel = createMemo(() => label() === 'x')`, where `label` is itself a memo, as opposed to a signal) — has the identical signals-only-lookup gap in this same file's equality-comparison-to-bool branch, and still folds to the zero value (`false`). No fixture exercises this shape today; fixing it is a separate, structurally different change (recursively computing a memo's initial value as a STRING and checking whether it takes a quoted-literal shape, rather than this PR's straightforward value-substitution), out of scope here.

- 9a9f7ce: Fix nested-loop `data-key` attributes to carry the depth suffix (`data-key-1`, `data-key-2`, ...) that the Hono/JS reference already emits for a `.map()` nested inside another `.map()`. Both the CSR client-JS path (`ir-to-client-js`'s `loopDepth` recursion counter) and the Hono SSR adapter (a `loopKeyStack`) already derived this independently at render time; the eight template (non-JS) adapters had no such mechanism at all and always emitted plain `data-key` regardless of nesting, so an inner loop's items were indistinguishable from the outer loop's for client-side reconciliation.

  `IRLoop` gains a `depth` field (0 = outermost), computed once in Phase 1 (`jsx-to-ir.ts`, a `ctx.loopDepth` counter incremented/decremented in lockstep with `ctx.loopParams` around each `.map()` callback) — the single IR-computed source of truth every adapter now reads instead of re-deriving nesting depth on its own. Each of the eight adapters threads the loop's own `depth` through its `renderLoop`/`renderAttributes` call (a per-adapter save/restore field mirroring the existing `inLoop` boolean), so `key` → `data-key`/`data-key-N` matches `keyAttrName()` in `ir-to-client-js/utils.ts` exactly.

  Also fixes a related, previously-undiscovered Jinja bug this fixture exposed: the adapter's member-access emitter lowered `obj.field` through Jinja's `.` (attribute-then-item) resolution, so a dict-shaped JS object with a field literally named `items`/`keys`/`values`/`get`/... resolved to Python's _built-in dict method_ of the same name instead of the field's value (`group.items` → `TypeError: 'builtin_function_or_method' object is not iterable`). Both Jinja member-access emitters now lower to bracket/item access (`obj['field']`, Jinja's `getitem`, key-first), which cannot collide with a dict method name.

  `nested-loop-outer-binding` graduates from a render divergence to a passing render on all eight template adapters.

- 12eebaf: Fix `nested-loop-triple-depth`'s render divergence — but the root cause was in the Go adapter's TEST HARNESS, not the adapter's actual codegen.

  The divergence's own description ("Go loop-scope binding only reaches two levels deep") was incorrect. The Go template adapter's real loop-scope binding (`loopParamStack` in `go-template-adapter.ts`, and the corresponding `{{range $_, $var := .Field}}` nesting it emits) is a plain unbounded stack with no depth limit, and generates fully correct Go template code at any nesting depth — verified directly.

  The actual bug lived in `packages/adapter-go-template/src/test-render.ts`, the conformance-test harness that bakes a fixture's runtime `props` into Go source for `go run`. `goMapLiteralFromObject`'s key capitalization used a naive first-letter-uppercase (`k.charAt(0).toUpperCase() + k.slice(1)`) instead of the Go-initialism-aware `capitalizeFieldName` the real adapter codegen uses everywhere else (`id` → `ID`, not `Id`). Since Go's `html/template` does a case-sensitive map/field lookup, a fixture keyed on `id` (as this one is: `tree.id`, `branch.id`, `leaf.id`) baked a literal keyed `"Id"` that the template's `{{.ID}}` lookup could never match — rendering every level's key AND text content empty, at ANY nesting depth (not specifically the third), which a from-scratch repro confirmed. It happened to surface first on this fixture, and happened to look depth-related, only because the sibling 2-level fixture's key field (`name`) isn't a Go initialism and so was capitalized identically either way.

  Fixed the harness's naive capitalizer at all three call sites that had it (`goMapLiteralFromObject`'s nested-object-key path, `buildGoPropsInit`'s top-level prop-field path, and the rest-bag field-name path) to use `capitalizeFieldName`, already imported in the file and already used correctly by the neighboring `goStructLiteral`.

  **No real end-user Go output is affected by this fix** — the actual `@barefootjs/go-template` compiler codegen (what a real project's `bf build` emits) was never wrong; only this package's own test-render harness's ad hoc runtime-prop injection mis-modeled the adapter's actual field-naming convention. `nested-loop-triple-depth` graduates from a render divergence to a passing render.

- 664b4af: Fix `.toFixed(2)` on a number prop (generated Go failed to `go run`) and `Math.min/max/abs/floor` over a fractional signal (rendered `"0"` for every value) — both share the same root cause on the Go adapter.

  - `typeInfoToGo` (`type-codegen.ts`) hard-coded every TS `number` to Go `int`, regardless of whether the field's actual value is fractional. A signal's fractional initial value (`createSignal(-7.6)`) now widens the field to `float64` when the literal has a decimal point — mirroring the same int/float64 distinction the `kind: 'unknown'` branch's `inferTypeFromValue` fallback already made, just never consulted for `kind: 'primitive'`.
  - A bare `number` prop with no default (`{ price }: { price: number }`) has no literal to read a fraction off of — assigning its runtime value (`19.5`) to a Go `int` struct field is a compile error (`constant 19.5 truncated to integer`), which is what `number-tofixed`'s "generated Go fails to run" symptom actually was. Since there's no literal evidence available, `buildPropTypeOverrides` (`prop-types.ts`) now walks the component's JSX tree for a `.toFixed(...)` call whose receiver is that prop, and widens it to `float64` when found — the one number-shape usage that needs this rescue, not a general "infer number-ness from usage" mechanism. This is a Go-adapter-local heuristic (mirroring the existing `isBooleanMemo`/`isStringTernaryMemo` precedent in this same adapter): the underlying int-vs-float64 struct-field distinction is inherent to Go's static typing and doesn't exist on the other seven (dynamically-typed) template backends, so it doesn't belong on the shared IR.
  - Separately, `convertInitialValue` (`value-lowering.ts`) — which lowers a signal's initial value to its Go SSR literal — never handled a leading `-`, so `-7.6` fell through both its int and decimal regexes straight to the `0` zero-value fallback regardless of the field's resolved type. This was the more direct cause of `math-methods` rendering `"0"` for every value; fixed alongside the type-widening above since both are needed for the fixture to render correctly end to end.

  Both `number-tofixed` and `math-methods` graduate from render divergences to a passing render.

  **Known residual limitation** (not a new regression if hit later): a bare `number` prop with no default still resolves to Go `int` unless it's used as a DIRECT `.toFixed()` receiver in the JSX tree. The same `go run` compile failure this PR fixes can still occur for the identical prop shape if the fraction only surfaces indirectly (`.toFixed()` inside a signal's initial value or a memo's computation) or via a different fraction-producing operation on the same bare prop (division, `Math.round`/`Math.floor`, etc.) — see the docstring on `collectToFixedPropNames` in `prop-types.ts`.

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

- 92e66d0: Fix an object-valued signal with an explicit type argument (`createSignal<User>({ name: 'Ada', role: 'admin' })`) failing to `go run` on the Go template adapter.

  The named Go struct (`type User struct { Name string; Role string }`) and the member-access lowering (`user().role` → `.User.Role`, correctly case-matched to the struct's own field names) were already both correct — this shape doesn't need the loop-only object-array struct-synthesis mechanism (`synthesizeStructFromSignal`) the divergence's own description pointed at. The actual gap was narrower: `convertInitialValue` (`value/value-lowering.ts`), which lowers a signal's initial value to its Go SSR literal, never recognized a struct-backed `interface`-kind `TypeInfo` as bakeable — it fell straight through to the `nil` fallback. For a `map[string]interface{}` field `nil` is a legal zero value (silently dropping the data), but for a plain (non-pointer) named-struct field it's not: `cannot use nil as User value in struct literal`, a Go compile error.

  `convertInitialValue`'s `interface`-kind branch now also tries `jsLiteralToGo` (→ `parsedLiteralToGo`'s object-literal case, which already bakes an object literal against a named local struct correctly — proven by an existing passing test for a typed array-of-objects signal) whenever the type has an actual struct backing (`ctx.state.localStructFields.has(typeInfo.raw)`), mirroring the array branch just above it.

  `signal-object-field` graduates from a render divergence to a passing render.

  **Known residual limitation** (unrelated to this fixture, out of scope): a fully UNTYPED object-valued signal (`createSignal({...})` with no type argument, which lowers to `map[string]interface{}`) still falls to `nil` — a nil map is a legal zero value so this doesn't crash, but it does silently drop the initial data. No fixture exercises this shape today.

- 323c50f: Fix `'Hello, ' + name` rendering `"0"` on the Go template adapter.

  Go's `html/template` has no native infix `+` at all — `binary()` always lowers JS `+` through a runtime call, `bf_add`, which coerces both operands to `float64` unconditionally. A string operand's `toFloat64` is `0`, so `'Hello, ' + name + '!'` computed `0 + 0 = 0` regardless of the actual strings.

  JS `+` is addition only when both operands are numeric; it's concatenation the moment either side is a string. `binary()` (and the two other `case '+'` sites that independently re-derive the same lowering — a filter predicate's own `binary` case and a condition expression's `binary` case) now check `isStringConcatBinary` (the shared helper already consumed by Blade/Mojolicious/Twig/Xslate for the same JS `+` ambiguity) before falling to `bf_add`, routing to a new `bf_concat_str` runtime helper instead when either operand is string-typed.

  `isStringConcatBinary` needs an `isStringName` predicate — whether a bare identifier holds a string value — which the Go adapter didn't have. Added `collectStringValueNames` (`props/prop-classes.ts`, ported from the Blade/Jinja-family adapters' own copy of the same function) and wired it into `CompileState.stringValueNames`.

  `string-concat-plus` graduates from a render divergence to a passing render.

- be2b48d: Support `String.prototype.replaceAll(pattern, replacement)` with a string pattern. Previously refused at compile time with BF101 (no lowering existed); the string-pattern form now lowers through a new `replaceAll` `ArrayMethod` IR member — parsed with the same arity/regex/object-literal gates as `.replace` (a regex-literal pattern stays refused, matching `.replace`'s deferred-form treatment) — to a dedicated all-occurrences helper on every backend: Go `bf_replace_all` (`strings.ReplaceAll`), the shared Perl runtime's `replace_all` (Mojolicious + Text::Xslate, index/substr loop keeping the replacement literal), Python's `bf.replace_all` (native `str.replace`, already global by default), Ruby's `bf.replace_all` (an index/splice loop — deliberately not `String#gsub`, which interprets `\1`/`\&` backreferences in the replacement even for a literal pattern), the shared PHP runtime's `replace_all` (`str_replace`, with the empty-pattern case hand-rolled since PHP's `str_replace("")` is a no-op unlike JS), and Rust's `bf.replace_all` (native `str::replace`, already global by default).

  A dedicated helper, not the existing `.replace` lowering with a flag — reusing the first-occurrence helper would have silently truncated the replacement to one match. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) mirror `.replace`'s cases with a multi-occurrence receiver as the flagship, catching that exact swapped-lowering bug on every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP) plus a matching Rust vector. The `string-replaceall` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- 56241b8: Dispatch `.slice()` to a string branch in every backend's runtime helper. `word.slice(0, 4)` on a `string` prop rendered empty (Go/Ruby/Perl/PHP/Rust) or `[]` (Python/Perl EP text) instead of the substring — the adapter can't disambiguate a string receiver from an array receiver at compile time (both lower through the same `bf_slice`/`bf.slice` call), so the compiled template already emits the correct polymorphic call; only the runtime helper itself needed a string branch, the same way `.includes()` already dispatches on the runtime value's type. Negative start (`slice(-4)`), an absent end (`slice(4)`), out-of-range clamping, and multi-byte characters (indexed by code point, not byte offset) all match the JS reference. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts`) pin the string-receiver shape across every runtime that consumes the shared corpus (Go, Perl, Python, Ruby, PHP), plus a matching Rust test. The `string-slice` fixture graduates from all eight template adapters' `renderDivergences` declarations.
- 9b3707a: Support `String.prototype.trimStart()` / `.trimEnd()`. Previously refused at compile time with BF101 (no lowering existed); each now lowers through a dedicated `trimStart` / `trimEnd` `ArrayMethod` IR member — separate members, not a shared `trim` member with a `side` flag, matching the existing `padStart`/`padEnd` and `startsWith`/`endsWith` precedent — to a dedicated one-sided helper on every backend: Go `bf_trim_start` / `bf_trim_end` (`strings.TrimLeftFunc` / `TrimRightFunc` with `unicode.IsSpace`), the shared Perl runtime's `trim_start` / `trim_end` (Mojolicious + Text::Xslate, one-sided `\s` regex), Python's `bf.trim_start` / `bf.trim_end` (native `str.lstrip()` / `rstrip()`), Ruby's `bf.trim_start` / `bf.trim_end` (one-sided `\p{Space}` regex), the shared PHP runtime's `trim_start` / `trim_end` (one-sided `preg_replace`), and Rust's `bf.trim_start` / `bf.trim_end` (native `str::trim_start()` / `trim_end()`).

  Neither has an array equivalent, so unlike `.slice()` there's no receiver-type ambiguity to resolve — each is a plain new method with runtime-type dispatch shared with `.trim()`. Dedicated one-sided helpers, not the existing `.trim()` lowering with a flag — reusing the both-sides helper would have silently stripped whitespace from the wrong side. New golden-vector cases (`packages/adapter-tests/vectors/cases.ts` → `vectors.json`) and hand-written runtime unit tests mirror `.trim()`'s cases with a both-sided-whitespace receiver as the flagship, catching that exact swapped-lowering bug on every runtime. The `string-trim-sided` fixture graduates from a BF101 refusal to a passing render on all eight template adapters.

- Updated dependencies [7bd1762]
  - @barefootjs/shared@0.18.5

## 0.18.4

### Patch Changes

- 23cc4dc: Normalize intrinsic-element attribute names ONCE in Phase 1: `IRAttribute.name` now carries the HTML/SVG attribute name, so every adapter emits it verbatim. The shared `dom-prop` classifier grows an `HTML_CAMEL_ALIASES` table (React-style camelCase → HTML: `tabIndex` → `tabindex`, `maxLength` → `maxlength`, `autoComplete` → `autocomplete`, `readOnly` → the boolean `readonly`, `spellCheck` → the enumerated `spellcheck`, …) consulted by both `toHTMLAttrName` (now applied in `jsx-to-ir`'s `processAttributes`) and `toHTMLAttrNameRuntime` (spread paths). Previously each adapter mapped at most `className` → `class` itself and every other alias leaked into the emitted HTML as an unknown attribute the browser ignores — `htmlFor` never became `for` (broken label association on template backends), `readOnly` rendered as `readOnly="true"` vs bare presence depending on backend, and SVG `strokeWidth`/`strokeLinecap` passed through unmapped. Component props (`IRProp`) keep the user's API names; unknown names (`data-*`, custom-element attributes, `viewBox`-style case-sensitive SVG XML names) pass through unchanged. The `camelcase-attributes`, `svg-icon`, and `boolean-attr-literals` fixtures graduate from every adapter's `renderDivergences` declaration and the CSR skip list.
- Updated dependencies [23cc4dc]
  - @barefootjs/shared@0.18.4

## 0.18.3

### Patch Changes

- a46d4a5: Fold the JSX render-nothing literals in Phase 1: `{null}`, `{undefined}`, `{true}`, and `{false}` in child position now produce NO IR node, matching JSX semantics (`{0}` still renders "0"). Previously the literal fell through to the scalar-expression fallback and each backend stringified it its own way — the Hono reference rendered the text "null" for `{null}` while template adapters rendered "false" for `{false}` (the `falsy-text-values` divergence from the Priority-12 sweep). With the fold living in the IR producer, every adapter — including CSR client JS — agrees by construction; the fixture graduates from every adapter's `renderDivergences` declaration and the CSR skip list.
  - @barefootjs/shared@0.18.3

## 0.18.2

### Patch Changes

- 31372ca: Declare two build-time refusal contracts in every template adapter's conformance-pins set, surfaced by the Priority-12 edge-case conformance sweep: `dangerouslySetInnerHTML` (raw-HTML output needs a deliberate per-template-language affordance; the compiler already refuses the shape with BF101) and `String.prototype.replaceAll` (only first-occurrence `.replace` is wired to the runtime helpers; already refused with BF101 rather than silently reusing the first-only lowering). Test-contract metadata only — no adapter runtime or codegen behavior changes; the pins make the pre-existing refusals part of each adapter's asserted conformance surface (and visible to `bf compat`).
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

- fa393c0: Template-primitive registry V2: user-imported helpers via the lowering-plugin registry (#2069, catalog entry for #1187).

  - **`RelocateEnv.loweringMatchers`**: `isCallAcceptedByAdapter` (`packages/jsx/src/relocate.ts`) now consults a component's bound `LoweringPlugin` matchers (`prepareLoweringMatchers`, #2057) as a third acceptance path alongside `templatePrimitives` / `acceptsTemplateCall`. A bespoke user-imported helper (`const serialized = customSerialize(props.config)`) that was never — and can never be — added to any adapter's string-keyed `templatePrimitives` map now inlines into the generated client template instead of falling back to `(undefined)`, provided a `LoweringPlugin` recognises the call (import-aware via `prepare(metadata)`, same seam the built-in `queryHref` plugin uses). The shadow guard applies identically: a local binding that shadows the plugin's expected import name is not accepted.
  - **One-hop alias resolution (`RelocateEnv.aliasTargets`)**: `const fmt = customSerialize; fmt(x)` now resolves `fmt` to `customSerialize` for both the `templatePrimitives` key lookup and the matcher dispatch — exactly one hop (an alias-of-an-alias, or an alias to a still-component-scoped name, stays refused; there is no transitive chain resolution).
  - **Fixed a `_p._p` double-rewrite latent bug** in the props-object bare-lift path (`relocate.ts`'s `decideAction`) that the `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` conformance case pins against, for the case where an accepted call's object-literal argument mixes bare-props-object and per-key member access.
  - **Generic `helper-call` rendering**: all 7 template adapters (Go, Mojolicious, Xslate, ERB, Jinja, Rust/MiniJinja, Twig) render the neutral `LoweringNode` `helper-call` variant (previously unused) alongside the existing `guard-list` — a plugin's `helper` id maps to the adapter's own runtime-helper naming convention (Go `bf_<helper>`, Perl `bf-><helper>`, Kolon `$bf.<helper>`, everyone else `bf.<helper>`), mirroring exactly how the built-in `query` helper (`queryHref`) already renders. The framework renders the invocation; the plugin author is responsible for registering the backend function (e.g. into Go's `FuncMap`). Client-side, the call is left untouched — the browser executes the real imported function, same as `queryHref`.
  - Conformance: `USER_IMPORT_VIA_CONST` and `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` (`packages/adapter-tests/src/cases/template-primitives.ts`) now register a small test-only `customSerialize` `LoweringPlugin` around each compile (restored via `try`/`finally` so a failure can't leak the plugin into unrelated suites) and are unskipped on all 7 template adapters — Hono, whose broad `acceptsTemplateCall` already covered this shape, stays green with the same case setup.

  `TemplatePrimitiveRegistry` / `TemplateCallAcceptor` remain V1 (identifier-path, fixed at adapter-construction time) — see the updated doc comments on `packages/jsx/src/adapters/interface.ts` and the `spec/compiler.md` capability-flags section for the full V1/V2 split.

### Patch Changes

- 6c13ce7: `@barefootjs/jsx` exports `ConformancePin` / `ConformancePins` types, and each adapter package now exports its conformance `expectedDiagnostics` pin set as a structured `conformancePins` module (with `issue:` URLs) consumed by its own conformance test. These structured pins also feed a repo-internal component × adapter compile-compatibility matrix (`ui/compat.lock.json`, regenerated with `bun run compat:lock` and drift-checked in CI) that is not part of the published CLI or any published package's runtime surface.
- f20a0a3: Fix two Go template adapter codegen bugs against generated props structs (#2130, #2131):

  - **#2130** — a `.map()` loop whose body is an element _wrapping_ a child component (`<li><Badge>…</Badge></li>`) retargeted its `{{range}}` at a `.{ChildName}s` slice that only exists for direct single-component bodies, 500ing at render with `can't evaluate field Badges in type *XxxProps`. The range now iterates the real collection (gated on the IR's `loop.childComponent`, the same condition the slice generator uses), and the wrapped child renders through the parent's once-per-slot instance (`$.{Name}SlotN`) with per-item children injected via the loop-body companion define.
  - **#2131** — `bf build` never registered child component shapes on the adapter (only the test harness did), so HTML attributes passed to a rest-spread child (`<Input placeholder="…" />`) were emitted as named Go struct fields the generated `Input` struct doesn't declare, breaking `go build` with `unknown field Placeholder`. The CLI now runs a metadata-only pre-pass (`analyzeComponent` + `buildMetadata` per discovered component) that registers every component's shape before the first entry compiles, so non-param attrs route into the child's `Props map[string]any` rest bag.
  - @barefootjs/shared@0.18.0

## 0.17.1

### Patch Changes

- 6b3bba3: Lower value-producing `.map(cb)` on the template-string adapters via the #2018 runtime evaluator (#2073). A `.map()` whose callback returns a value (the blog-showcase shape `` p.tags.map((t) => `#${t}`).join(' ') ``) previously refused with BF101 on Go / Mojo / Xslate; `map` now joins `CALLBACK_METHODS`, the projection body serializes per element through the new `map_eval` helpers (`bf->map_eval` / `$bf.map_eval` / `bf_map_eval` + `BarefootJS::Evaluator::map_json` / Go `MapEval`), one result per element with no flatten, composing through the existing `.join` lowering. The JSX-returning `.map` is an IRLoop upstream and unaffected; the fall-throughs (a bare `arr.map` reference or a function-reference callback) still refuse loudly.
- d0fde8a: Surface BF101 for a filter predicate whose body contains a nested higher-order callback the adapter can only degrade (#2038). The runtime evaluator refuses nested arrows, and the legacy predicate fallbacks silently rewrote such predicates — Xslate's Kolon-lambda emit collapsed the inner call to its receiver (`!other.some(r => …)` → `!other`), Mojo degraded nested `find*` / sort / reduce / flatMap the same way, and the Go filter-expr `call` arm dropped the arrow argument entirely. Each adapter is now loud at its exact degrade points, with `/* @client */` as the escape hatch. Faithful nested lowerings are untouched: Mojo's inline `grep` for nested `filter` / `every` / `some` and Go's `len (bf_filter_eval …)` for `.filter(cb).length` still render (pinned by the new `filter-nested-callback-predicate` conformance fixture).
- 882847c: SSR-compute memos derived from the `createSearchParams()` env signal (#2075), building on the #1922 per-request readers — including LIST-valued filter memos on Go. Env-signal handling is now open-closed: a new `ENV_SIGNAL_READERS` registry in `@barefootjs/jsx` (`envSignalReaderFor` / `envSignalLocalNames`) supplies the canonical reader name and method set, so a future env signal registers once instead of growing per-adapter branches. Mojo/Xslate seed derived memos in-template from the registry-resolved canonical reader (aliased getters canonicalise), with the seed-availability check allowing lowering-internal bindings (arrow/lambda params, Perl's `$_`, Kolon's `$bf`). Go lowers scalar derived memos (`get('k')` bare and `?? '<lit>'` defaulted) and list-filter memos (`props.items.filter(p => …tag()…)` → `bf.FilterEval` with the predicate's getter calls materialized into the env) in the generated constructor, typing filter memos `[]any`. The runtime evaluator gains its first `array-method` — `.includes` (array SameValueZero membership / string substring) — implemented isomorphically in Go and Perl and pinned by new golden vectors; `.every`/`.some` predicates using `.includes` now route through the evaluator on the Perl adapters too. The pre-existing template-position helpers (`bf_includes`, `$bf->includes`) now share the same SameValueZero equality — previously Go used `reflect.DeepEqual` (int/float64 never matched, `[NaN].includes(NaN)` was false) and Perl used stringy `eq` (`[2].includes("2")` was wrongly true) — so `.includes` returns the JS answer regardless of position.
  - @barefootjs/shared@0.17.1

## 0.17.0

### Minor Changes

- 60f0b5b: Add the lightweight ParsedExpr evaluator to the Go runtime (#2018, Track B).

  `bf.go`'s runtime gains a pure-expression evaluator (`EvalExpr` /
  `EvalNode`) for higher-order callback bodies, plus the evaluator-driven
  folds `FoldEval` (reduce / reduceRight over any reducer body) and
  `SortEval` (sort by any comparator body). These are the runtime
  generalization of the special-cased `bf_reduce` / `bf_sort` callback
  catalogue: a callback body rides as a pure `ParsedExpr` and is evaluated
  against an environment (`{acc, item, …captured free vars}`), so the
  `+`/`*` op restriction, the `acc`-canonical form, and the comparator
  pattern restriction all disappear.

  The evaluator's coercion is JS-faithful (ToNumber / ToString / ToBoolean,
  strict equality, `Math.round` half-toward-+Infinity), pinned isomorphically
  by the Track A golden vectors — a new `eval_vectors_test.go` harness runs
  every `eval-vectors.json` case in Go and matches the JS reference exactly.

  Purely additive: the new functions are not yet wired into emit, so all
  existing template output stays byte-identical and no adapter
  `createSourceFile` is added. Migrating the emit path onto the evaluator
  (and the byte-equal decision for the won't-fix `localeCompare` string
  sort) is the follow-up integration.

- caba215: `queryHref` now accepts an **array value** for multi-value query keys (#2048, the Q4 follow-up to #2042): `queryHref(base, { tag: ['a', 'b'] })` → `?tag=a&tag=b`, i.e. `URLSearchParams.append` rather than `set`. Empty / falsy members are skipped (same truthy-omit as a scalar), so an empty — or all-empty — array contributes nothing. `QueryParamValue` becomes `string | string[] | null | undefined`.

  This works across the client and all SSR adapters byte-for-byte:

  - **`@barefootjs/client`**: `queryHref` appends each non-empty array member.
  - **`@barefootjs/perl`** (Mojolicious + Xslate via the shared `query` helper): an array ref appends one pair per non-empty member.
  - **`@barefootjs/go-template`**: `bf_query` appends each non-empty member of a `[]string` (or `[]any`) value. To support this, the value-emptiness check moved from the lowering into the `bf_query` helper itself — a plain `key: v` now lowers to a `(true)` include and a conditional to `(cond)`, and the helper drops an included-but-empty value. This matches the client and Perl exactly (it also removes the previous Go-only divergence where an explicitly-included empty value was kept as `k=`); rendered output for existing scalar usage is unchanged.

  The `query` helper's array behaviour is conformance-tested across the Go and Perl backends via the shared golden helper vectors.

### Patch Changes

- f3696f9: Render carousel (and similar) demos byte-identical to the Hono SSR reference (#1971).

  Three Go-adapter SSR divergences that compiled clean but rendered wrong are fixed:

  - **String-ternary memos mistyped as `bool`.** A memo like `() => orientation() === 'vertical' ? 'flex-col' : 'flex'` was classified boolean by the `===` in its condition and baked `class="false"`. Such string-literal/module-const-branch ternaries are now detected and resolved to a Go runtime conditional, including comparison conditions over a getter or an inline `props.X ?? 'default'`.
  - **Optional object props always-truthy / dropped.** An optional named-struct prop (`opts?: EmblaOptionsType`) lowered to a value struct, so a `{{if .Opts}}`-guarded attribute could never be omitted and an inline `opts={{ … }}` was dropped. Optional named-struct props now lower to `map[string]interface{}` (nil/empty is falsy; keys round-trip through `bf_json` like `JSON.stringify`), and inline object literals bake to Go map literals.
  - **Inline scalar-literal-array loops rendered zero items.** `[1,2,3,4,5].map(n => …{n}…)` had no datum plumbing for the scalar value. The loop wrapper now carries the value, the body define receives it, the literal slice is baked into the constructor, and `data-key` is stamped from the scalar.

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

- 96696bd: Normalize block-bodied `.filter()` predicates to a single boolean expression at IR-build time (#2040), retiring the per-adapter block-condition renderers.

  A `filter(t => { … })` predicate is now folded with `foldBlockToExpr` (let-inline + early-return/`if` → ternary) and the boolean-context ternary is rewritten to `&&`/`||` via the new `predicateTernaryToLogical`, so it flows through the same expression-predicate path as `filter(t => !t.done)`. The IR's `filterPredicate.blockBody` field is removed — adapters only ever see `filterPredicate.predicate`.

  `foldBlockToExpr` gains an optional `pureCallNames` oracle: an idempotent reactive getter read (`const f = filter()`) counts as pure, so a signal read on several branches still folds (the canonical TodoApp `active`/`completed`/`all` filter). `jsx-to-ir` supplies the analyzer's signal/memo names.

  The Go / Mojolicious / Xslate adapters drop their now-dead `renderBlockBodyCondition` / `collectReturnPaths` / `buildSinglePathCondition` / `buildOrCondition` / `renderConditionsAnd` helpers; the shared expression-predicate renderer subsumes them. Render parity is unchanged (adapter conformance — Go + Perl — green; the boolean condition is truth-table-equivalent to the old OR-of-ANDs). Genuinely imperative filter blocks (loops, `break`, mutation) now refuse with BF021/BF101 instead of falling through.

- b57ed47: Lower `.flatMap(proj)` through the runtime evaluator (#2018, P3). The projection
  body serializes to a ParsedExpr JSON blob and `bf_flat_map_eval` /
  `bf->flat_map_eval` / `$bf.flat_map_eval` projects each element then flattens
  one level, generalizing the structured self / field / tuple
  (`bf_flat_map` / `bf_flat_map_tuple`) catalogue to any pure projection. A
  projection the evaluator can't model falls back to the structured helper. The
  shared runtime gains `BarefootJS::Evaluator::flat_map` / `flat_map_json` and a
  `flat_map_eval` controller helper (Go `FlatMapEval`, registered as
  `bf_flat_map_eval`). Rendered HTML is unchanged; only the emitted template text
  moves to the evaluator helper. (`.flat(depth?)` is a non-callback array method
  and stays folded.)
- 648c74b: Finish decomposing the Go adapter's `generateNewPropsFunction` by extracting the two loop-body wrapper builders into private emitters (readability). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `emitStaticBodyWrappers` — static nested components WITH body children: bakes the module-const / inline-literal loop array into the constructor and builds the wrapper slice.
  - `emitDynamicBodyWrappers` — dynamic loop-body components whose array bakes to a module-const via a memo.

  Both take the shared `emittedWrapperVars` set (the return-struct stage reads it). With this, `generateNewPropsFunction` drops from ~590 to ~210 lines — orchestration plus the return-struct field assembly.

- 6306efc: Extract the Go html/template adapter's constructor-context expression lowering into `memo/ctor-lowering.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `memo/ctor-lowering.ts` — `lowerCtorExpr`, `lowerCtorCond`, `lowerCtorStringArray` moved out as free functions (mutually recursive). They lower the narrow surface of JS expressions a derived-state memo needs (#1897) into Go constructor code: literals, `<sp>.get('k')`, `<arr>.includes(<x>)`, module arrow-helper inlining, `?? `/`||`/`? :` string forms. They read `state.localConstants` / `state.propsObjectName` and `parseLiteralExpression`, and set `state.needsStringsImport` when they emit a `strings.*` call.
  - No new `GoEmitContext` member is needed; the two external call sites now call `lowerCtorExpr(this.emitCtx, …)`.

- 735ed91: Refactor the Go html/template adapter: extract pure helpers, internal types, and per-compile state out of the 8.6k-line single-file `GoTemplateAdapter` into focused `adapter/lib/*` modules.

  Internal-only, output byte-identical (verified by the adapter unit + conformance suites). No behavioural or public-API change:

  - `lib/go-naming.ts` — Go identifier/initialism/keyword tables and field-name capitalisation.
  - `lib/go-emit.ts` — Go-template string escaping, arg wrapping, and `bf_*` runtime-helper emitters (de-duplicates two identical `escapeGoString` copies).
  - `lib/types.ts` / `lib/ir-scope.ts` / `lib/constants.ts` — adapter bookkeeping interfaces (`GoTemplateAdapterOptions` re-exported unchanged), IR scope traversal, and the template-primitive table.
  - `lib/compile-state.ts` — `CompileState` groups the ~24 per-compile fields reset at the start of `generate()`/`generateTypes()` into one object, preserving field lifetimes 1:1.

- 57f9615: Extract the Go html/template adapter's memo initial-value computation core into `memo/memo-compute.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `memo/memo-compute.ts` — the six mutually-recursive memo-value functions moved out as free functions: `computeMemoInitialValue` (typed-field entry, zero-value defaulting), `computeMemoInitialValueOrNull` (pattern-matching core), `memoInitialFromParsedBody` (structural match over the analyzer-attached `parsed` tree), `computeComparisonTernaryGo`, `resolveComparisonOperandGo`, `resolveGetterValueAsGo`. They read `state.currentMemos` / `state.moduleStringConsts` and delegate to the value / type / template-interp / memo-value modules.
  - `emit-context.ts` — `GoEmitContext` gains `extractPropFallback` (parallel to the existing `extractPropNameFromInitialValue`), the one adapter-resident parser the core calls back into.
  - Removes the now-unused `EMPTY_PROP_FALLBACK_VARS` static from the adapter (all users moved into modules).

- ce96cc5: Extract the Go html/template adapter's memo type-inference predicates into `memo/memo-type.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `memo/memo-type.ts` — `isTemplateLiteralMemo`, `isBooleanMemo`, `isStringTernaryMemo` moved out as pure free functions. They classify a memo's computation (template-literal / boolean / string-ternary) so `inferMemoType` can pick the right Go field type and SSR zero value. They read only `state.moduleStringConsts` and `extractPropNameFromInitialValue`.
  - `inferMemoType` stays on the adapter as the orchestrator that calls the three predicates; no new `GoEmitContext` member is needed.

- f108699: Extract the Go html/template adapter's block-body / object memo value computation into `memo/memo-value.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `memo/memo-value.ts` — `resolveBlockBodyMemoModuleConst` (recognise a guard-and-return-module-const memo, reading `state.localConstants`) and `computeObjectMemoInitialValue` (lower a `searchParams()`-derived object-returning memo to a Go `map[string]interface{}` literal via `lowerCtorExpr`, reading `state.searchParamsLocals`) moved out as free functions.
  - No new `GoEmitContext` member is needed; call sites now use `…(this.emitCtx, …)`.

- f1ac8e1: Split the self-contained sections out of the Go adapter's ~590-line `generateNewPropsFunction` into focused private emitters (readability). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `emitNewPropsDocComment` — the `NewXxxProps` doc header + per-component "handler-populated slice" NOTE.
  - `emitStaticChildInstances` — the ~145-line static child-component instance emitter (props, rest-bag routing, context bindings, children passthrough).
  - `emitSpreadBagInits` — spread-bag field initializers + the BF101 fallback.

  These stay as adapter methods (orchestrator), just no longer inline. The loop-body wrapper builders (which share `emittedWrapperVars` / `propFallbackVars`) are left for a follow-up.

- 7e673b2: Continue decomposing the Go html/template adapter (Phase 4). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `analysis/component-tree.ts` — pure IR structural walks (`hasClientInteractivity`, nested/child-component discovery) moved out as free functions that read no adapter state.
  - `emit-context.ts` — introduce `GoEmitContext`, the narrow interface (per-compile `state` + the recursive entry points) that extracted emit modules depend on instead of the concrete adapter. The adapter implements it and passes `this`.
  - `expr/helper-inline.ts` — local arrow-const helper inlining at a call site.
  - `expr/url-builder.ts` — `URLSearchParams` builder helpers → `bf_query` lowering.

- e0a9228: Deduplicate the per-compile state priming shared by `generate()` and `generateTypes()` into a single `primeCompileState(ir)` method (Go adapter readability). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  The two entry points each set the same ~10 `CompileState` fields from the IR (props-object / rest names, module-const + local-const tables, memos, type definitions, context consumers, `searchParams` locals) and call `augmentInheritedPropAccesses` — `generateTypes` carried a row of "Mirror `generate()`" comments warning about exactly the drift this removes.

- 4d169c9: Extract the Go html/template adapter's prop-type resolution into `props/prop-types.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `props/prop-types.ts` — `buildPropTypeOverrides` (signal-inferred Go-type overrides), `resolvePropGoType` (the shared per-field type resolver — optional named-struct props → `map[string]interface{}`), and `collectNillablePropNames` moved out as free functions. They read only `state.localStructFields` and `extractPropNameFromInitialValue` and resolve via `typeInfoToGo`; no new `GoEmitContext` member.

  Note: the struct _assembly_ generators (`generateInputStruct` / `generatePropsStruct` / `generateNewPropsFunction`) remain on the adapter — they are the orchestrator core that composes the extracted lowering modules (~18 cross-method dependencies), which the architecture deliberately keeps on the object rather than re-exposing through the seam.

- 0321d8f: Split the Go adapter's `generatePropsStruct` into focused private field emitters (readability). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `emitPropsStructHeader` — the fixed `ScopeID` / `Bf*` / `Scripts` / `SearchParams` fields.
  - `emitPropsDataFields` — prop, signal, and memo fields (owns the shared `propFieldNames` de-dup set so a signal/memo sharing a prop's name doesn't redeclare the field).
  - `emitPropsAuxFields` — derived-const, `useContext`-consumer, nested-component-array, static-child, and spread-bag fields.

  `generatePropsStruct` drops from ~190 lines to a 5-line orchestration.

- e694d18: Extract the Go html/template adapter's spread-bag codegen into `spread/spread-codegen.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `spread/spread-codegen.ts` — the ten spread / object-map codegen methods moved out as free functions, with two exported entry points (`collectSpreadSlots`, `buildSpreadInitializer`) and eight module-local helpers (`classifySpreadBagSource`, `collectSpreadSlotsRecursive`, `parseJsObjectLiteralToGoMap`, `buildConditionalSpreadInitializer`, `unwrapParens`, `conditionToGoBool`, `objectLiteralToGoSpreadMap`, `recordIndexAccessToGoMap`). They read only `state.restPropsName` / `state.usesFmt` and `parseLiteralExpression`; no new `GoEmitContext` member.
  - Removes the now-unused `parseRecordIndexAccess` import from the adapter (its last caller moved into the module).

- f9bb3a8: Extract the Go html/template adapter's template-literal memo lowering into `memo/template-interp.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `memo/template-interp.ts` — `computeTemplateLiteralMemoInitialValue`, `resolveTemplateInterpolation`, `parseLocalKeyBinding`, `recordIndexInterpolationToGo`, `propsAccessName` moved out as free functions. They compute a template-literal memo's SSR initial value as a Go `string` expression (quasis → Go literals; `${…}` interpolations → module string consts / `Record`-index maps / `props.<name>` field reads), reading `state.localConstants` / `state.propsObjectName` and setting `state.usesFmt` when a `Record`-index interpolation emits `fmt.Sprint`.
  - `emit-context.ts` — `GoEmitContext` gains `resolveModuleStringConst`, the one adapter-resident entry point this module calls back into (it depends on per-compile loop state that stays on the adapter).

- 39db6d9: Extract the Go html/template adapter's type codegen into `type/type-codegen.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `type/type-codegen.ts` — `typeInfoToGo`, `tsTypeStringToGo`, `inferTypeFromValue` moved out as pure free functions. They render a prop/signal/const's TypeScript type (`TypeInfo`, a raw type string, or an inferred shape from a literal) into the Go struct-field type, reading only `state.localTypeNames`.
  - `emit-context.ts` — `typeInfoToGo` is removed from `GoEmitContext`: now a free function, `value-lowering` imports it directly instead of calling back through the seam, shrinking the context surface.

- 3fab788: Split the inline sections out of the Go adapter's `generateTypes` into focused private emitters, leaving it as clean orchestration (readability). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `buildLocalTypeTables` — populate `localTypeNames` / `localTypeAliases` / `localStructFields` from the IR's type definitions.
  - `emitLocalTypeStructs` — emit Go structs / string aliases for local type definitions.
  - `emitSynthStructs` — synthesise + emit a struct per untyped object-array signal (#1680).
  - `resolveNestedLoopItemTypes` — resolve a null loop `itemType` from a memo-derived / direct module-const array (#1897).
  - `composeFileHeader` — assemble the package clause + sorted import block once `usesFmt` / `usesHtmlTemplate` / `needsStringsImport` are known.

  `generateTypes` drops from ~330 to ~50 lines — priming, the five `emit*`/`build*` steps, the three struct generators, and the header compose.

- c9c97dd: Extract the Go html/template adapter's value-lowering cluster into `value/value-lowering.ts` (Roadmap B). Internal-only, output byte-identical (verified by the adapter unit + conformance suites); no behavioural or public-API change.

  - `value/value-lowering.ts` — `convertInitialValue`, `jsLiteralToGo`, `objectLiteralToGoMap`, `tsLiteralToGo`, `getSignalInitialValueAsGo` moved out as pure free functions over `GoEmitContext`. They bake inline signal/const initial values into Go literals (scalars, prop references, fully-literal arrays/objects) and fall back to `nil`/`0` otherwise.
  - `emit-context.ts` — `GoEmitContext` gains `typeInfoToGo` and `extractPropNameFromInitialValue`, the two adapter entry points the moved functions call back into (`parseLiteralExpression` was already on the seam). `typeInfoToGo` / `parseLiteralExpression` stay on the adapter as widely-shared members.

- a40066c: Encode `bf_query` keys/values with `application/x-www-form-urlencoded` (matching the browser's `URLSearchParams` and the Perl `query` helper) instead of Go's `url.QueryEscape`, so a `queryHref(base, { … })` renders byte-for-byte identically across the go-template, Mojolicious, and Xslate SSR adapters and the Hono client (#2048, follow-up to #2042).

  The two encoders agreed on everything except `~` and `*`: `url.QueryEscape` keeps `~` and percent-encodes `*`, whereas `URLSearchParams` percent-encodes `~` → `%7E` and keeps `*`. The new `formEscape` keeps the unreserved set `A-Z a-z 0-9 * - . _`, turns a space into `+`, and percent-encodes every other byte as `%XX` (uppercase, byte-wise UTF-8) — so query values containing `~` or `*` now match the other backends exactly.

  The `query` helper is now covered by the shared golden helper vectors (`packages/adapter-tests/helper-vectors`), so the Go and Perl backends are conformance-tested against one set of `URLSearchParams`-derived expectations instead of hand-duplicated per-backend cases.

- 1d5da4d: Go constructor lowering now reads `ConstantInfo.parsed2` / `ParsedExpr2` instead of re-parsing const values with `ts.createSourceFile`. The four `parseLiteralExpression` call sites in `ctor-lowering.ts` (and the derived-const caller in `go-template-adapter.ts`) are removed; `lowerCtorExpr` / `lowerCtorCond` / `lowerCtorStringArray` take the IR-carried `ParsedExpr2` tree, and a new `tsNodeToParsedExpr2` bridge converts the return-object initializers in `memo-value.ts`. Go-only (mojo/xslate untouched); output is byte-identical (786/556 conformance + Go suites).
- 107f330: Lower standalone `.sort(cmp)` / `.reduce(fn, init)` on the Go adapter through the
  runtime evaluator (#2018, P1). The comparator / reducer body is serialized to a
  ParsedExpr JSON blob and evaluated per element by the new `bf_sort_eval` /
  `bf_reduce_eval` template helpers, with captured free variables threaded as
  `base_env` via `bf_env` — generalizing the fixed `bf_sort` / `bf_reduce`
  catalogues to any pure comparator / reducer body. A comparator the evaluator
  can't model (e.g. `localeCompare`) falls back to the legacy `bf_sort` path, so
  behavior there is unchanged. The runtime struct-field reader now resolves a JS
  field name (`id`) case-insensitively against the Go struct field (`ID`), which
  the evaluator's raw field names require. Rendered HTML is unchanged; only the
  emitted template text moves to the evaluator helpers. (The chained
  `.sort().map()` / `.filter().map()` loop-hoist and the mojo/xslate adapters keep
  the legacy path until their own phases.)
- 9b8c769: Lower higher-order methods (`.filter` / `.find` / `.findIndex` / `.findLast` /
  `.findLastIndex` / `.every` / `.some`) on the Go template adapter through the
  runtime evaluator (#2018, P2). The predicate body — already a `ParsedExpr` on
  the `higher-order` IR node — serializes to JSON and emits `bf_filter_eval` /
  `bf_find_eval` / `bf_find_index_eval` / `bf_every_eval` / `bf_some_eval`, with
  captured free vars threaded via `bf_env`, generalizing the field-equality /
  truthiness predicate catalogue to any pure predicate body. A predicate the
  evaluator can't model (a method-call / signal-getter predicate) falls back to
  the structured `bf_filter` / `bf_find` / … helpers and the `{{range}}`
  template-block path; `.filter(Boolean)` keeps its dedicated `bf_filter_truthy`
  lowering. Rendered HTML is unchanged; only the emitted template text moves to
  the evaluator helpers.
- 23e46fc: Document `parseLiteralExpression` as the terminal sweep's final target — the last `ts.createSourceFile` in the adapter, a shared parser (many call sites across the constructor/value lowering) being removed incrementally via the Go-only `ParsedExpr2` bridge (tracked in #2006). Docstring-only; no behavioural or API change.
- bc607ea: Resolve static `Record`-index lookups (`variantClasses[variant]`, icon registries) from the IR-carried `object-literal` tree instead of re-parsing the const value with `ts.createSourceFile` at emit time. Numeric record values now emit `literal.raw` — TypeScript's normalised `NumericLiteral.text` token (not the source spelling), which is exactly what the adapter's numeric lowering already emits, so the result is byte-identical to the former parse while skipping the second `ts.createSourceFile` and avoiding a round-trip through the parsed numeric `value`. Verified byte-identical by the conformance (786) and Go unit (556) suites.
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

- 2451595: Remove the `ts.createSourceFile` (`parseLiteralExpression` + `tsLiteralToGo`)
  fallback from `jsLiteralToGo` in the Go adapter's value lowering (terminal
  sweep, #2006). Signal/const inline initial values now bake exclusively from the
  analyzer's carried structured `ParsedExpr` tree via `parsedLiteralToGo`, which
  already reproduces every bakeable shape (scalars, a unary-minus number, scalar
  arrays, and objects against a local struct) and keeps `nil` for everything else
  (empty arrays, objects with no known struct, identifiers/calls, nested
  object/array values, `as const`). The deleted fallback covered the same
  bakeable shapes — every shape the analyzer leaves `unsupported` (so no tree is
  carried) is also one the fallback's own `ts.is*` checks declined — so the
  removal is byte-identical (verified by the 786/556 adapter gauntlet). The
  inline primitive-literal loop-array bake now threads the loop's carried
  `ParsedExpr` through the same structured path. The now-dead `tsLiteralToGo`
  helper and its `typescript`/`typeInfoToGo` imports are deleted.
- b725f3c: Lower the `.sort().map()` loop-hoist comparator through the runtime evaluator
  (#2018, P3). The chained-sort site that wraps a loop's iterable now serializes
  the comparator body and emits `bf_sort_eval` / `bf->sort_eval` / `$bf.sort_eval`
  (the same path the standalone `.sort(cmp)` value call uses since P1), with
  captured free vars threaded as the env argument. A comparator the evaluator
  can't model (e.g. `localeCompare`, including a `||`-chain that ends in one)
  falls back to the legacy structured `bf_sort` / `bf->sort` path, so behavior
  there is unchanged. Rendered HTML is unchanged; only the emitted template text
  moves to the evaluator helper. The `.filter().map()` loop gate stays an inline
  `{{if}}` / `: if` on the raw predicate (already de-folded). This removes the
  last standalone consumer of the structured `SortComparator` outside the parser,
  ahead of collapsing the folded `ParsedExpr` model.
- 25a9c0f: Introduce a backend-neutral call-lowering plugin registry (#2057, part 2).

  The compiler core no longer hardcodes how a pure builder call like `queryHref(base, { … })` is recognized and lowered. A lowering plugin _matches_ a call to a backend-neutral `LoweringNode`; each adapter _renders_ that node in its own template syntax (`bf_query` / `bf->query` / `$bf.query`). This is a two-layer split — recognition is adapter-agnostic, rendering is plugin-agnostic — so SSR/CSR parity is enforced once, not per plugin.

  New `@barefootjs/jsx` exports: `registerLoweringPlugin`, `prepareLoweringMatchers`, `matchLoweringCall`, `getLoweringPlugins`, and the `LoweringPlugin` / `LoweringNode` / `LoweringMatcher` types. `queryHref` is still registered by core for now; a later change relocates that registration to the router layer so core carries no runtime-API names.

  Output is byte-identical: the Go / Mojolicious / Xslate adapters now obtain their query lowering through the registry instead of a hardcoded `queryHref` recognizer, producing the same templates as before.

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
- d310046: Lower a comparison-ternary memo (`() => orientation() === 'vertical' ? A : B`)
  from the analyzer-carried `MemoInfo.parsed` tree instead of re-parsing
  `computation` with `ts.createSourceFile`. `computeComparisonTernaryGo` and
  `resolveComparisonOperandGo` now operate on `ParsedExpr` (a `ParsedExpr`
  counterpart of `propsAccessName` resolves the props-object member access). The
  predicate only ever matched an expression-bodied conditional — a block-bodied
  memo has no `parsed`, so it still returns null. Byte-identical (carousel
  `directionClasses` / `positionClasses` / `paddingClass`); verified by go unit
  (556) + conformance (786). Drops the adapter's package-wide `ts.createSourceFile`
  count from 6 to 5.
- ce5d511: Lower the guard-and-return-const block memo (#1897 / #1945) through the folded expression instead of a bespoke statement walk (#2040, PR-B of the memo follow-up stack).

  The analyzer now folds a complete, value-producing block-bodied memo into a single `MemoInfo.parsed` expression (`foldBlockToExpr`), runs after all signals/memos are collected so idempotent reactive getter reads (`const k = getter()`) count as pure and a guard read across several branches still folds. An incomplete or unfoldable block leaves `parsed` undefined and consumers keep their `parsedBlock` fallback.

  The Go adapter's `resolveBlockBodyMemoModuleConst` is rewritten to read the folded `MemoInfo.parsed` conditional (`!getter() ? MODULE_CONST : <derived>`) rather than walking `var-decl`/`if`/`return` statements with a local-var→signal map — the per-idiom statement matcher is gone, the recognition rides the general fold. The guard-falsy-init → module-const baking is unchanged.

  Render parity verified: Go + Perl adapter conformance green; Go/Mojo/Xslate adapter unit suites green; the jsx suite carries only the pre-existing checker-alias failures.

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

- a421530: Lower object / struct-array signal initial values from the carried IR tree too
  (Roadmap A-4). `parsedLiteralToGo` now bakes an object literal against a
  concrete local struct — mirroring `tsLiteralToGo`'s object branch (Go field
  names resolved from the struct's field map, deferring on an unknown struct, an
  undeclared key, or a nested object/array value). Combined with A-3's scalar
  support, every fully-literal signal-array init — a typed struct array
  `createSignal<Item[]>([{ id: "a" }])`, an untyped synthesised-struct array, or a
  scalar array — now bakes from the structured tree instead of re-parsing the
  value string with
  `ts.createSourceFile`, which stays the fallback only for shapes the tree can't
  represent (`as const`, calls, identifiers). Byte-identical — verified by the Go
  adapter struct/scalar bake unit tests + conformance suite.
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

- 53f1d4d: Untyped object-array signal struct synthesis now reads the analyzer-carried `signal.parsed` tree instead of re-parsing `initialValue` with `ts.createSourceFile` (`parseLiteralExpression`). Byte-identical output (786 adapter-tests / 556 go-template).
- 86dde58: Lower a template-literal memo's SSR value from the carried IR tree instead of
  re-parsing `computation` with `ts.createSourceFile`.
  `computeTemplateLiteralMemoInitialValue` now reads the template from `memo.parsed`
  (expression body) or `memo.parsedBlock` (block body — the Toggle `classes` memo,
  collecting its `const X = props.Y ?? 'lit'` key bindings), and its interpolation
  resolvers (`resolveTemplateInterpolation` / `parseLocalKeyBinding` / the
  record-index lowering) operate on `ParsedExpr`. The record-index case reads the
  `recordConst`'s carried `ConstantInfo.parsed` object-literal rather than the
  shared `parseRecordIndexAccess` (which the other adapters keep using unchanged).
  Byte-identical — verified by go unit (556) + conformance (786), including the
  carousel class memos and the Toggle `variantClasses[variant]` record index.
  Removes the `template-interp.ts` `ts.createSourceFile`.
- 3938a6f: Carry the regex-`replace` shape as pure IR, retiring an emit-time `ts.createSourceFile` / `parseLiteralExpression` re-parse in the go-template adapter (#2039).

  - The regex form of `String.replace` is now carried structurally (an `array-method` `replace` whose first arg is a `regex` node) rather than collapsing to `unsupported`, so the derived-memo constructor lowering recovers the `/\/+$/` trailing-slash strip → `strings.TrimRight` off the IR, with no `ts.createSourceFile` on the `bf build` hot path. Template use of a regex `.replace` stays refused with the same deferred-form diagnostic via `isSupported`.

  No change to rendered HTML across the go-template, Mojolicious, and Xslate SSR adapters.

- Updated dependencies [c8c7d50]
  - @barefootjs/shared@0.17.0

## 0.16.0

### Patch Changes

- a7c90a6: Honor `/* @client */` on attribute bindings (#1966).

  The inline directive deferred a JSX child/text expression to hydration but was silently ignored on attribute initializers: a Go-unsupported predicate in `data-x={/* @client */ pred(x)}` still got lowered and raised BF101/BF102, making the BF102 remediation misleading for attribute-only reactive state.

  The `clientOnly` flag was already set in the IR and honored by the client-JS reactive-attribute path (the CSR template omits the attribute and a mount effect sets/patches it on hydrate). The gap was in the adapters: `renderAttributes` lowered every attribute. All four adapters (Go, Mojo, Xslate, Hono) now skip SSR emission for `clientOnly` attributes, so the server omits the attribute, the unsupported-expression lowering is never reached, and the client sets it on hydrate.

  - @barefootjs/shared@0.16.0

## 0.15.2

### Patch Changes

- 8e0c10a: Exclude children prop from bf-p serialization to prevent nested scope ID leaks in router region diffs
  - @barefootjs/shared@0.15.2

## 0.15.1

### Patch Changes

- @barefootjs/shared@0.15.1

## 0.15.0

### Minor Changes

- ae67ac7: JSX children passed to imported child components now render on Go (#1896) instead of silently dropping. Action-bearing children (nested components, dynamic text) lower to a per-call-site companion define executed with the parent's data and injected into the child's props:

  - New runtime helpers: `bf.TemplateFuncMap(t)` (provides `bf_tmpl`, a closure over the executing template set — register it alongside `bf.FuncMap()` before parsing) and `bf.WithChildren` (registered as `bf_with_children`).
  - The adapter emits `{{template "Child" (bf_with_children .ChildSlotN (bf_tmpl "<Parent>__children_<slot>" .))}}` for such call sites, and collects component instances / keyed loops nested inside children onto the parent's props.

  A long tail of codegen fixes rode along, surfaced by the composed `site/ui` demo corpus (all verified to byte parity with the Hono reference): multi-component-file `restPropsName` staleness in `generateTypes` (`in.Props undefined`), memo-vs-prop struct field collisions (`ClassName redeclared`), reference-typed zero values (`0` into `map`/`bool` fields), compile-time resolution of module-const record lookups (`strokePaths['chevron-down']`, `variantClasses.ghost`) and literal consts, template-literal ternary double-wrapping (`{{{{if`), parenthesised compound args (`eq (or .X "top") "left"`, `bf_string (…)`), string-tolerant equality (`eq (bf_string .Sorted) "asc"` for union-typed props), ARIA presence attributes rendering as `aria-x="true"`, and `attr={cond ? value : undefined}` omitting the attribute like Hono.

- f01e7fa: data-table component now renders on Go template (#1897). Three adapter-level capabilities were added:

  - **Loop body children via companion defines**: children of loop-body components (e.g. `<TableCell>` inside `<TableRow>`) render through `bf_with_children` + `bf_tmpl` companion defines.
  - **Wrapper struct + constructor baking**: a wrapper struct embeds the child component's Props, per-row datum fields, and child sub-component slots. The constructor bakes module-const arrays into Go struct literals.
  - **Block-body memo resolution**: recognizes `() => { const k = getter(); if (!k) return MODULE_CONST; … }` via TS AST walk and bakes the constant's value when the guard signal starts falsy.

  Also fixes marker conformance regex to capture `^`-prefixed slot IDs in `bfTextStart`/`bfText`/`text_start` calls.

- 498f83d: Compute object-returning `searchParams()` memos for SSR instead of emitting a nil map (PostList derived-state blocker, #1897 follow-up — Capability A).

  A block-body memo of the shape `() => { const sp = searchParams(); return { sort: asSortKey(sp.get('sort')), tag: sp.get('tag') ?? '' } }` previously fell through every memo pattern and was initialized to `nil` in `NewXxxProps`, so the template's `.Params.Sort` / `.Params.Tag` accesses read a nil map. The adapter now lowers the object's values to Go in the constructor context and emits a computed `map[string]interface{}` with capitalized keys (matching the template's field access). The lowerer supports the narrow surface these memos use: `<sp>.get('k')` → `in.SearchParams.Get("k")`, `<arr>.includes(<x>)` → `bf.Includes([]string{…}, <x>)`, module arrow-helper inlining (e.g. `asSortKey`), `<expr> ?? ''`, and string ternaries. Unsupported shapes still fall back to `nil`, so nothing regresses.

- 2c62b27: Inline local pure helper calls at template call sites (PostList derived-state blocker, #1897 follow-up — Capability B).

  A call to a local, expression-bodied helper arrow const — `className={sortClass('date')}` where `const sortClass = (k) => params().sort === k ? 'sort on' : 'sort'` — previously lowered to `{{.SortClass "date"}}`, a method call on the Props struct with no Go method backing it (execute-time `can't evaluate field SortClass`). The adapter now inlines the helper's body at the call site, substituting the call arguments for the params (AST span-splice, so it is shadowing- and member-name-safe), and lowers the result: `class="{{if eq (bf_string .Params.Sort) "date"}}sort on{{else}}sort{{end}}"`. Works inside loops too (`tagClass(t)` resolves the loop var and root memo). Only self-contained helpers are inlined; one that delegates to another local helper (e.g. `sortHref` → `hrefFor`) is left untouched for a later capability. The attribute-value emitter no longer double-wraps an inlined helper that lowers to a self-contained `{{…}}` action block.

- 5536468: `searchParams()` (router v0.5) now renders at SSR on the Go template adapter, so the cross-adapter `search-params` conformance fixture (`{searchParams().get('sort') ?? 'none'}`) runs on Go instead of being skipped (#1922, follow-up to #1917).

  - **Lowering**: Go's `and`/`or` are prefix builtins, so a multi-token operand (a method/function call, arithmetic, comparison, nested helper) must be parenthesised or it degrades into extra sibling args. `logical()` now composes both operands through `wrapIfMultiToken` — the file-wide idiom — so `searchParams().get(k) ?? d` lowers to `{{or (.SearchParams.Get "sort") "none"}}` instead of the broken `{{or .SearchParams.Get "sort" "none"}}` (which dropped the call grouping and rendered empty). This fixes the general `obj.method(arg) ?? fallback` shape, not just `searchParams`.
  - **Runtime**: new `bf.SearchParams` type with a `.Get(key)` helper (empty-tolerant zero value over `url.Values`) and a `bf.NewSearchParams(raw)` constructor for route handlers (`bf.NewSearchParams(r.URL.RawQuery)`).
  - **Codegen**: a `SearchParams bf.SearchParams` binding threaded through the generated `Input` / `Props` structs and `NewXxxProps`, emitted only when a component imports `searchParams` (and guarded against a name collision with a user prop/signal/memo of the same name). It is not serialised for hydration (`json:"-"`) — the client re-reads `window.location.search` itself. The zero value is an empty query, so a render with no request query resolves every key to `""` and the author's `?? default` renders.

  The Mojolicious / Xslate template adapters stay skipped pending their own env-signal lowering + per-request Perl `search_params` reader (#1922).

- 9758831: Lower `hrefFor`-style URL-builder helpers to `bf_query`, and compute derived string consts as struct fields (PostList href blocker, #1897 follow-up — Capability C2).

  A call to a local URL-builder helper — `href={sortHref('date')}` where `sortHref` delegates to `hrefFor = (sort, tag) => { const u = new URLSearchParams(); if (sort !== 'date') u.set('sort', sort); if (tag) u.set('tag', tag); return u.toString() ? \`${root}?${u}\` : root }`— previously lowered to`{{.SortHref "date"}}`, a method call with no Go method behind it. The adapter now:

  - Recognizes the `URLSearchParams` builder idiom (AST) and emits a `bf_query` action, lowering each guarded `.set()` to an `(include bool, key, value)` triple — the guard via the existing condition lowering (`if (sort !== 'date')` → `ne … "date"`; `if (tag)` → `ne … ""`). Pass-through delegates (`sortHref` → `hrefFor`) are inlined and recursed.
  - Computes component-scope derived string consts that the template references (e.g. `root = base || '/'`, with `base = (props.base ?? '').replace(/\/+$/, '')`) as `NewXxxProps`-initialized struct fields. `(…).replace(/\/+$/, '')` lowers to `strings.TrimRight(_, "/")` (this trailing-slash pattern only), `||` to an empty-fallback, and `props.X` to `in.X`; `strings` is added to the generated imports when used.

  Verified end-to-end against the shared blog `PostList`: `.SortHref` / `.TagHref` are gone, `Root` is computed, and the emitted Go renders correct URLs (`/blog?sort=title&tag=go`, trailing-slash bases normalized).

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

- 0d6333e: Lower an array memo's `.length` to its handler-filled loop slice count (PostList status count, #1897 follow-up — Capability D, completing the derived-state fix).

  A memo used both as a loop source (`visible().map(...)`) and as a count (`visible().length`) previously lowered the count to `len .Visible` — a memo field the adapter leaves unset (nil) — so the status line rendered `0`. The loop's `.map()` already becomes a handler-filled slice (`.PostListItems`) holding exactly the rendered (filtered) items, so the adapter now maps each array memo to that slice and lowers `<memo>().length` to `len .<Slice>` (loop-scoped through `$.` when nested). `props.items.length` and other lengths are unaffected.

  With this, the shared blog `PostList` renders fully on Go template SSR: `params` / derived classes / hrefs / counts all resolve, no execute-time crashes.

- da0c0c0: Go template adapter codegen fixes surfaced by bringing the shared blog islands to the Go/Chi integration.

  - **`Math.min` / `Math.max`** now lower to the `bf_min` / `bf_max` runtime helpers (two-arg form; the N-arg form still falls back to the standard BF101 unsupported-call diagnostic via the arity gate). Previously `Math.min(...)` emitted a non-existent `.Math.Min` field access that crashed at execute time.
  - **Nested arithmetic** parenthesises compound operands, so `(a / b) * c` emits `bf_mul (bf_div .A .B) .C` instead of `bf_mul bf_div .A .B 100`, which handed `bf_mul` four arguments. Comparisons (`gt`/`lt`/`eq`/…) wrap compound operands the same way.
  - **Module numeric consts** (`const TRACK = 8`) inline their literal value rather than emitting a `.TRACK` Props field that never exists (mirrors the existing module string-const inlining).
  - **Combined types file** adds the `"strings"` import when the merged constructors reference `strings.*` (a `searchParams()`-backed component emits `strings.TrimRight` for its router base), fixing an `undefined: strings` compile error in the generated types.

- edd17e6: Add the `bf_query` runtime helper (PostList href blocker, #1897 follow-up — Capability C1).

  `bf_query(base, ...triples)` builds a URL from a base path plus a query string assembled from `(include bool, key, value)` triples, in order — appending each pair only when its `include` flag is true, with keys/values query-escaped. It mirrors a JS `URLSearchParams` builder whose `.set(key, value)` calls are each guarded by an `if` (the compiler lowers each guard to the `include` bool). This is the runtime primitive the upcoming adapter lowering of `hrefFor`-style helpers emits; no generated output uses it yet.

- 50c1965: Fix `searchParams()` SSR on the Go template adapter for an aliased import. `import { searchParams as sp }` + `sp().get(k)` now lowers to the canonical `.SearchParams.Get` field (and the `SearchParams bf.SearchParams` struct binding is generated), matching the non-aliased path — previously detection missed the alias (so no field was emitted) and the call lowered to a `.Sp` field that never exists. Detection now uses the shared `searchParamsLocalNames` helper (the same one the Mojo/Xslate adapters use), so the binding is found under any local name. #1922
- 2218654: Fix invalid template syntax for a dynamic text node whose expression is a template literal with leading literal text.

  Such an expression lowers to a **mix** of literal text and `{{...}}` actions (e.g. ` · #${tag}` → ` · #{{.Tag}}`). `renderExpression` only skipped re-wrapping when the lowered string _started_ with `{{`, so a template literal with leading literal text fell through and got wrapped whole — emitting `{{ · #{{.Tag}}}}`, which `html/template` rejects at parse time (`unrecognized character in action: U+00B7 '·'`). It now skips re-wrapping when the lowered string starts with `{{` (an `{{if}}`/`{{with}}` action chain) **or** the parsed expression is a `template-literal`, and emits it as-is between `bfTextStart`/`bfTextEnd`. The check keys off the parsed expression kind rather than substring-matching `{{`, so a bare string literal that merely contains `{{` (JSX `{"{{"}` → Go expr `"{{"`) is still wrapped and stays escaped. This is the shared blog `PostList` status-line shape (the `· #${params().tag}` branch).

- ed9bfeb: `test-render` now recognises alias-import siblings (any specifier present in the `components` map, e.g. `@ui/components/ui/<name>`) when computing the reachable child set, and deduplicates module-scope shared types emitted once per component by multi-component child files. Previously an alias-imported child produced a combined unit referencing `New<Child>Props` without the child's type block (`undefined` compile errors), and multi-component child files failed with `redeclared in this block`.
- 166177d: Composed `site/ui` demo-corpus parity for the perl adapters (#1897):

  - **Xslate now renders the ENTIRE shared conformance corpus to Hono parity** (`skipJsx` is empty). `tabs` / `accordion` / `pagination` came off via: ARIA `aria-selected`/`aria-expanded` and boolean-TYPED prop routing through `bool_str`, compile-time resolution of module object-literal const property access (`variantClasses.ghost`), composed template-literal module consts, `attr={cond ? v : undefined}` attribute omission, and literal-const inlining (`totalPages`).
  - **Mojolicious closes the strict-vars seeding gap**: child renders now seed declared props (JSX default or `undef`), inherited `props.<x>` accesses (via the shared augmentation pass), signal initials, and memo `ssrDefaults` under the caller's props — `tabs` / `tooltip` / `pagination` render to parity and `skipJsx` is empty. The remaining composed fixtures stay pinned on the context-provider object-literal lowering (BF101), the tracked #1897 feature.
  - `@barefootjs/jsx` exports the shared static-const machinery all three SSR adapters now use: `collectModuleStringConsts` (fixed-point, incl. composed template-literal consts and `[...].join(sep)`) and `lookupStaticRecordLiteral` (module object-literal property/index lookup). The Go adapter delegates to it (no behavior change).

- Updated dependencies [071a1a3]
  - @barefootjs/shared@0.15.0

## 0.14.0

## 0.13.0

## 0.12.0

## 0.11.0

### Patch Changes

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

## 0.10.1

## 0.10.0

## 0.9.6

## 0.9.5

## 0.9.4

## 0.9.3

### Patch Changes

- 46d1a0d: Add `override` modifier to `renderAsync` in the Go-template, Mojolicious
  and Xslate adapters. Required by Deno's stricter `noImplicitOverride`
  default — without it `deno publish` (and `deno check`) fail with TS4114
  since `renderAsync` is provided as a concrete fallback on `BaseAdapter`,
  not declared abstract. No runtime change — `override` is a type-only
  annotation.
- b308ed5: Render hoisted `children={<…/>}` JSX on the Go template adapter, graduating the `children-jsx-expression` and `fragment-wrapped-children-jsx-expression` conformance fixtures to Hono parity.

  A `children` value passed as a JSX-expression attribute (`<Box children={<span>x</span>} />`) lands as a `jsx-children` prop, and its root carries `needsScope: true`. The Go adapter previously had no path to render such a hoisted child — it was dropped, so the parent rendered an empty `<div bf-s="…"></div>`.

  The adapter now treats a `jsx-children` prop as the child slot's effective children when no nested children exist, and bakes them into the child's `Children` input. Because the hoisted root's `bf-s` must resolve to the **parent** scope at render time (mirroring the client `__BF_PARENT_SCOPE__` placeholder and Mojo's begin/end capture), the bake splices the runtime parent `scopeID` into the rendered fragment (`extractScopedHtmlChildren` → `template.HTML("<span bf-s=\"" + scopeID + "\">x</span>")`) rather than emitting a static string. Genuinely dynamic fragments (surviving `{{…}}` actions) stay on the existing drop path. Hono reference snapshots are unchanged.

- b4b970c: Graduate the `toggle-shared` conformance fixture to Hono parity on the Go template adapter — the last adapter that still skipped it. `toggle-shared` is a keyed `.map` of sibling `ToggleItem` children, each with a per-item prop-derived signal.

  The adapter's generated types were already correct (typed `[]ToggleItemInput` slice, per-item `On: in.DefaultOn` seeding, `ToggleItem_<rand>` scope ids — fixed by intervening array-baking work). Two remaining gaps were closed:

  1. **Typed prop-array literal (test harness).** The Go test-render serialised an array-of-objects prop as `[]any{…}`, which failed to compile against the typed `ToggleItems []ToggleItemInput` Input field. It now reads the field's element type from the generated `<Component>Input` struct and emits a matching typed slice of keyed struct literals (`[]ToggleItemInput{ToggleItemInput{Label: …, DefaultOn: …}, …}`), with omitted optional keys taking the Go zero value.

  2. **`data-key`.** A keyed loop child now stamps `data-key` for reconciliation parity. Every component `Props` gains a `BfDataKey` field; the parent's loop init sets it per item from the loop `key` expression (`item.label` → `fmt.Sprint(item.Label)`); and the component's scope root emits `{{if .BfDataKey}}data-key="{{.BfDataKey}}"{{end}}`. Emission is scoped to the component root element(s) — including each branch top of an early-return (`if-statement`) root — so non-keyed renders add nothing.

  This clears the final `toggle-shared` skip; the shared JSX conformance corpus now renders to Hono parity on Go, Mojolicious, and Text::Xslate alike. Measured against real Go 1.25.6. Hono reference snapshots unchanged.

- 3fda4d5: `scripts/jsr-publish.ts`: drop dev-tooling-only export keys (`./build`,
  `./test-render`) and `bun:`-only conditions from the generated JSR
  manifests.

  These entries are Bun-runtime-shaped (test-render uses `Bun.*` /
  `import.meta.dir` directly; the per-adapter build helpers are wired
  for the `bf` CLI which ships as an npm executable) and never load
  cleanly under Deno's type-checker. They were the residual cause of
  `deno publish` type-check failures even after #1792 fixed import
  extensions — JSR was being asked to publish files it had no business
  type-checking against Deno's runtime.

  The npm-published surface is unchanged — these exports remain
  available to Bun / Node consumers exactly as before.

## 0.9.2

### Patch Changes

- f63ece5: Honour the fixture `componentName` in the Go / Mojolicious / Xslate SSR test-render harnesses, and graduate the `props-reactivity-comparison` conformance fixture on the Go adapter.

  The three SSR test-renderers picked their entry-point IR by default-export → first-exported → first IR, ignoring the requested `componentName`. For a multi-export source (`ReactiveProps.tsx` exports both `ReactiveProps` and `PropsReactivityComparison`) this always rendered the first export, so the `PropsReactivityComparison` fixture compared the wrong component against the Hono reference. Each renderer now selects the IR whose `componentName` matches the requested name first (mirroring the Hono reference's selection), falling back to the previous heuristics for single-export sources.

  With the correct component selected, `props-reactivity-comparison` renders byte-for-byte against the Hono reference on **Go** (the generated child constructors compute the `displayValue = props.value * 10` memo from the passed prop), so it is unskipped there.

  It stays skipped on **Mojolicious / Xslate**: the child memo `displayValue = props.value * 10` is prop-derived, so `extractSsrDefaults` yields `null` and the Perl SSR model — which seeds child memos from those static defaults — never declares `$displayValue` (Kolon renders it empty; Mojo aborts under strict mode). The skip rationales are refreshed to describe this real failure mode, and the stale `toggle-shared` / `children-jsx-expression` rationales are corrected to match current behaviour (Go drops a hoisted `children={<span/>}` body rather than emitting it as literal text; `toggle-shared`'s loop-child slice types as `[]any` not `[]ToggleItemInput`). Hono reference snapshots are unchanged.

## 0.9.1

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

## 0.8.0

### Patch Changes

- eab6566: Lower conditional inline-object spreads on intrinsic elements. A spread of the shape `{...(cond ? { 'aria-describedby': value } : {})}` (either branch possibly `{}`) now compiles on both template adapters instead of raising `BF101`.

  The Go adapter builds the spread bag as an immediately-invoked `func() map[string]any { ... }()` in `NewXxxProps` that conditionally returns the populated map or an empty one. The Mojo adapter emits an equivalent Perl inline ternary of hashrefs (`$cond ? { 'aria-describedby' => $value } : {}`) through `bf->spread_attrs`. In both adapters the falsy branch yields an empty bag so the key is omitted rather than rendered as an empty-string attribute (neither `SpreadAttrs` nor `bf->spread_attrs` filters empty strings).

  The condition supports a bare prop identifier and its negation; object keys must be static string/identifier names and values resolve prop references (`in.Field` / `$prop`) or string literals. Any other shape still falls through to the existing `BF101` refusal.

  Additionally, both adapters now honour Hono-style nullish-attribute omission for dynamic attributes. When an attribute value is a bare reference to a nillable prop (Go: a field whose resolved type is `interface{}`; Mojo: a prop with no destructure default and a non-primitive type), the attribute is guarded so an unset value drops the attribute entirely instead of rendering `attr=""`. Go emits `{{if ne .Rows nil}}rows="{{.Rows}}"{{end}}`; Mojo emits `<% if (defined $rows) { %>rows="<%= $rows %>"<% } %>`. Concrete-typed (`string`/`int`/`bool`) and defaulted props are unaffected and still emit unconditionally (matching Hono's `value=""` / `data-count="0"`). This unblocks the `textarea` fixture's optional `rows?: number` prop on both adapter conformance suites.

## 0.7.0

### Patch Changes

- c02017b: Inline module-scope pure string-literal constants referenced in
  expressions (e.g. `const labelClasses = '...'` used in a `className`
  template literal) on the Go and Mojo template adapters. Previously such
  an identifier lowered to an unpopulated struct-field / stash-variable
  reference (`{{.LabelClasses}}` on Go — failing `can't evaluate field
LabelClasses`; `$labelClasses` on Mojo — rendering empty), because a
  module const is neither a prop, signal, nor local and no field/var ever
  bound it. The adapters now resolve the identifier through the IR's
  `localConstants` and inline the literal value (escaped for the target
  template language), matching what the Hono reference produces by
  evaluating the real JS. Only module-scope pure string literals qualify —
  `Record<T,string>` indexed lookups, memos, signals, and function-scope
  locals are deliberately excluded — and inlining is suppressed for any name
  shadowed by an enclosing loop binding (matching the Go adapter's
  loop-shadowing guards). This unblocks cross-adapter conformance for the
  `site/ui` `label` and `input` primitives.

  The Mojolicious adapter now relies on `typescript` at runtime (to parse
  const initializers), so it is externalized in the build and declared as a
  peer dependency, consistent with `@barefootjs/go-template`.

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

## 0.6.1

### Patch Changes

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

## 0.6.0

### Patch Changes

- 35e5f73: Lower the Array / String methods at their full JS arity, instead of only a single fixed argument count (#1448).

  Previously each `array-method` lowering (`join`, `includes`, `at`, `concat`, `slice`, `reverse`, `toReversed`, `toLowerCase`, `toUpperCase`, `trim`, …) accepted exactly one argument shape; any other arity slipped past the parser and fell through to a generic emit that built with no diagnostic and only crashed at SSR render time. Now:

  - **Zero-arg defaults are supported**: `arr.join()` uses the default `,` separator, `arr.slice()` returns a full copy, `arr.at()` is `arr.at(0)`, and `arr.concat()` is a shallow copy — matching JS, no more refusal/crash.
  - **JS-ignored trailing arguments are accepted**: `str.trim(1)`, `arr.at(i, extra)`, `arr.slice(s, e, extra)`, `arr.reverse(extra)`, etc. lower the same as their base form (JS ignores the extras too).
  - **Genuinely-meaningful extra arguments that aren't lowered yet still refuse with BF101** — the `fromIndex` of `.includes` / `.indexOf` / `.lastIndexOf` and the variadic `.concat(a, b, …)` — because silently dropping them would make the SSR output _differ_ from the client (worse than a build error). The diagnostic names the specific unsupported form and does **not** push `/* @client */` (the wrong remedy for an arity issue, and it can't be applied in attribute/condition position anyway).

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

## 0.5.3

## 0.5.2

### Patch Changes

- ea6d3e9: Reference outer signals/props through Go template's `$` root scope inside a `{{range}}` loop body (#1677). Previously a reference like `sel()` or `props.x` used inside `items().map(...)` emitted `.Sel` / `.Active`, which Go resolves against the iteration element (no such field → `<nil>`); it now emits `$.Sel` / `$.Active`. The loop element's own fields stay element-scoped (`.ID`).
- 562d343: Bake typed and scalar signal array-literal initial values into the generated `NewXxxProps` SSR data context, so Go server-renders the initial loop items instead of an empty list (#1672). Untyped object arrays and non-literal initialisers continue to default to `nil`.

  `TypeDefinition` now carries structured `properties` (`PropertyInfo[]`) for object/interface types, so adapters can consume a type's field set without re-parsing its source text. The go-template adapter uses this to derive struct fields and bake object literals against the real field set.

- f20bc10: Synthesise a Go struct for an untyped object-array signal so its inline initial value SSR-renders instead of staying `nil` (#1680). `createSignal([{ id: "a", n: 1 }])` now infers a struct from the literal's shape, types the signal field as a slice of it, and bakes the items — so the loop body's struct field access (`{{.ID}}`) resolves server-side. Synthesis bails to `nil` (prior behaviour) when elements don't share one shape, a value isn't a scalar literal, a key isn't a Go identifier, or the synthesised name would collide with an existing type. This also lets the `loop-item-conditional` conformance fixture render on Go.

## 0.5.1

### Patch Changes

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

- d13dc5c: Widen `.sort()` / `.toSorted()` comparator lowering with multi-key, relational-ternary, and block-body shapes (#1448 Tier B follow-up).

  The comparator parser now builds a structured `SortComparator` as a `keys: SortKey[]` list and accepts three previously-refused shapes (each lowering to both template-language adapters + the Hono/CSR JS path):

  - **Multi-key (`||`-chain)** — `(a, b) => a.x - b.x || a.y.localeCompare(b.y)` splits into one comparison key per `||` operand, applied in priority order as tie-breaks. Emits one 4-string `bf_sort` group (Go) / one `keys` hash (Mojo) per key.
  - **Relational ternary** — `(a, b) => a.f > b.f ? 1 : -1`, the 3-way `a.f < b.f ? -1 : a.f > b.f ? 1 : 0`, and the leading-tie `a.f === b.f ? 0 : …` forms lower to a new `auto` compare type: numeric when both keys parse as numbers, else lexical. Both template runtimes share this rule so their output stays byte-equal (diverges from JS `<`/`>` only for numeric strings).
  - **Single-`return` block bodies** — `(a, b) => { return a.f - b.f }` (arrow form; the function-expression form already worked) unwrap to the returned comparator.

  Runtime: Go `bf_sort` is now variadic over 4-string key groups with an `auto` branch; Mojo `bf->sort` takes an ordered `keys` list with the same `auto` rule. Function-reference comparators (`sort(myCmp)`), multi-statement block bodies, and `localeCompare(b, locale, opts)` stay refused (BF021) — deferred follow-ups.

## 0.4.0

## 0.3.0

## 0.2.0

### Minor Changes

- 89a6ad5: Add .entries()/.keys()/.values() iteration shapes (#1448 Tier B)

### Patch Changes

- Updated dependencies [bac95e6]
- Updated dependencies [4e4d31a]
- Updated dependencies [bff7df6]
- Updated dependencies [31ce089]
- Updated dependencies [89a6ad5]
  - @barefootjs/jsx@0.2.0

## 0.1.3

### Patch Changes

- 91523ba: Add .findLast(p) / .findLastIndex(p) higher-order method lowering (#1448 Tier B). Go template adapter lowers via bf_find_last / bf_find_last_index runtime helpers (equality predicates) and range-based template blocks (complex predicates). Mojo adapter refuses with BF101 (matching existing find/findIndex gap).
- e16730d: Fix nullish coalescing (`??`) branch selection for unset props: map JS `null` to Go `nil` instead of empty string so `{{if ne .Field nil}}` correctly evaluates to false when the field is unset.
- 85d0507: Hoist preambles for template-block composition in expressions: when a higher-order method with a complex predicate (findLast, findLastIndex, every, some) is composed inside binary/logical/conditional expressions, the template block is structurally split into a preamble and a variable reference so the output is valid Go template syntax. Migrate all template-block producers (findLast, findLastIndex, every, some) from fixed $bf_result to counter-based unique variable names ($bf_r0, $bf_r1, ...) to avoid redeclaration conflicts when multiple blocks are composed.
- Updated dependencies [91523ba]
- Updated dependencies [a5a466c]
- Updated dependencies [a57e113]
  - @barefootjs/jsx@0.1.3

## 0.1.2

### Patch Changes

- @barefootjs/jsx@0.1.2

## 0.1.1

### Patch Changes

- c896b8b: Fix published packages: resolve workspace:\* and point exports to dist/
- Updated dependencies [c896b8b]
  - @barefootjs/jsx@0.1.1
