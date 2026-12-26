---
title: Error Codes Reference
description: BF-prefixed compiler error codes, what triggers each one, and the fix.
---

# Error Codes Reference

Errors are `BF` + a 3-digit code, reported with a source location and a fix hint.

## Format

```
error[BF001]: 'use client' directive required for components with createSignal

  --> src/components/Counter.tsx:3:1
   |
 3 | import { createSignal } from '@barefootjs/client'
   | ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
   |
   = help: Add 'use client' at the top of the file
```

---

## Directive Errors (BF001–BF007)

<a id="bf001"></a>

### BF001 — Missing `"use client"` Directive

A reactive API is used in a file without `"use client"`.

```tsx
// ❌ BF001
import { createSignal } from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(n => n + 1)}>{count()}</button>
}
```

#### Fix

Add `"use client"` as the first line of the file. See [Component Authoring](../components/component-authoring.md).

<a id="bf003"></a>

### BF003 — Client Component Importing Server Component

A `"use client"` component imports a component from a file without the directive.

Relative imports (`./card`) are checked on every compile. Aliased imports (`@/components/card`) are checked by the `@barefootjs/vite` build, which resolves the alias the way Vite does, and with your `tsconfig.json` `paths` when Vite has no rule for it. An alias that neither defines is not checked.

#### Fix

Add `"use client"` to the imported file, or import only types and constants from it.

<a id="bf004"></a>

### BF004 — Function Passed From a Server Component to a Client Component

A component without `"use client"` passes a function to a `"use client"` component. A function cannot be sent to the browser, and the values it reads would have to be.

```tsx
// ❌ BF004: Page.tsx has no directive
import { SaveButton } from './SaveButton' // "use client"
export function Page({ id }: { id: string }) {
  return <SaveButton onSave={() => save(id)} />
}
```

The check covers a child imported through a relative path. A function passed to a child imported through an alias or from a package is not reported at build time; the Hono adapter then throws while rendering.

#### Fix

Pass the values the function needs and define the function inside the client component (`<SaveButton id={id} />`), or wrap the child in a small `"use client"` component that defines it. Or add `"use client"` to the file; its props then go to the browser.

<a id="bf005"></a>

### BF005 — Event Handler or `ref` in a Server Component

A component without `"use client"` attaches an event handler or a `ref` to an element. A server component ships no JavaScript, so neither would ever run.

```tsx
// ❌ BF005
export function Banner({ text }: { text: string }) {
  return <button onClick={() => track('banner')}>{text}</button>
}
```

#### Fix

Move the element and its handler into a `"use client"` component. Or add `"use client"` to the file; its props then go to the browser.

<a id="bf006"></a>

### BF006 — `/* @client */` in a Server Component

A component without `"use client"` contains an expression marked `/* @client */`. The marker defers evaluation to the browser, and a server component has no browser code.

#### Fix

Move the expression into a `"use client"` component. Or add `"use client"` to the file; its props then go to the browser.

<a id="bf007"></a>

### BF007 — Context Provider in a Server Component

A component without `"use client"` renders `<Context.Provider>`. The value would be set on the server only, and a client component below it would read the context default after hydration.

#### Fix

Move the provider into a `"use client"` component that takes the value as a prop and renders its `children`, and use that component in the server component. See [Component Authoring](../components/component-authoring.md#what-a-server-component-cannot-contain). Or add `"use client"` to the file; its props then go to the browser.

---

## Signal Errors (BF011–BF013)

<a id="bf011"></a>

### BF011 — Module-Level Reactive Declaration

A `createSignal` or `createMemo` call at module scope without a leading `/* @client */`.

```tsx
'use client'
import { createSignal } from '@barefootjs/client'
// ❌ BF011 — module-level signal without opt-in
const [count, setCount] = createSignal(0)
export function Counter() {
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
```

#### Fix

Move the declaration into the component so each mount gets its own state. For a store shared across components, put `/* @client */` on the line before the declaration instead: the signal lives in the client bundle and SSR renders a placeholder for every read.

```tsx
/* @client */
const [count, setCount] = createSignal(0)
```

See [Context API](../components/context-api.md) for sharing state across files.

<a id="bf013"></a>

### BF013 — Reactive Primitive Called Through a Namespace Import

A reactive primitive (`createSignal`, `createMemo`, `createEffect`, `onMount`, `onCleanup`, `createSearchParams`) is called as `ns.createSignal(...)` through a namespace import; the declaration is dropped from the compiled output and every reference throws at hydration.

```tsx
'use client'
// ❌ BF013 — namespace-qualified call is not recognized
import * as bf from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = bf.createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
```

#### Fix

Import the primitive by name: `import { createSignal } from '@barefootjs/client'`. See [Reactivity](../reactivity.md).

---

## JSX Errors (BF021–BF029)

<a id="bf021"></a>

### BF021 — Unsupported JSX Pattern

A `.filter()` predicate or `.sort()` comparator has a shape a template-language adapter cannot lower: an imperative block body, `typeof`, a call to a user function, or a comparator referenced from an import, a prop, or an alias. JS-runtime adapters (Hono, CSR) run the callback at SSR. Every adapter raises it for a method call on a prop typed `Date`, `Map`, `Set`, or another host type with no catalogued lowering (`createdAt.toISOString()`).

```tsx
// ❌ BF021 on Go/Mojo
{items().filter(t => typeof t === 'string').map(...)}
{items().sort(importedCmp).map(...)}
```

#### Fix

Rewrite the predicate as a plain expression, declare the comparator in the same file, or defer with `/* @client */`. For a rich-typed prop, format the value in the backend and pass a string.

```tsx
// ✅ Fixed
{/* @client */ items().sort(importedCmp).map(t => <li key={t.id}>{t.name}</li>)}
```

See [Adapter limits](../rendering/jsx-compatibility.md#adapter-limits).

<a id="bf023"></a>

### BF023 — Missing Key in List

A `.map()` loop renders elements without a `key`.

```tsx
// ❌ BF023
{items().map(item => <li>{item.name}</li>)}
```

#### Fix

```tsx
// ✅ Add key
{items().map(item => <li key={item.id}>{item.name}</li>)}
```

See [List rendering](../rendering/jsx-compatibility.md#list-rendering).

<a id="bf028"></a>

### BF028 — Invalid `<Region>` Usage

`<Region>` takes only two props, both written as literals: `id` (letters, digits, `_ . : -`, unique among the regions in the file) and `asChild`. With `asChild` it needs exactly one HTML element child, which receives the region marker.

```tsx
// ❌ BF028
import { Region } from '@barefootjs/client'
export function Shell(props: { name: string; children?: unknown }) {
  return <Region asChild>{props.children}</Region>
}
```

#### Fix

```tsx
// ✅ Fixed
import { Region } from '@barefootjs/client'
export function Shell(props: { children?: unknown }) {
  return (
    <Region id="content" asChild>
      <main className="content">{props.children}</main>
    </Region>
  )
}
```

<a id="bf029"></a>

### BF029 — Fragment-Wrapped Conditional Return Branch

In a client component with several `return` statements, one branch returns a bare fragment. The client decides once per component whether its root scope is comment-based, so that branch is never claimed during hydration and its events do not bind.

```tsx
// ❌ BF029
'use client'
import { createSignal } from '@barefootjs/client'
export function Toggle(props: { x: boolean }) {
  const [count, setCount] = createSignal(0)
  if (props.x) return <a>link</a>
  return <><button onClick={() => setCount(count() + 1)}>{count()}</button></>
}
```

#### Fix

Wrap the branch in a real element, or put `/* @client */` immediately before the fragment (`return /* @client */ <>…</>`) to accept the gap.

```tsx
// ✅ Fixed
return <div><button onClick={() => setCount(count() + 1)}>{count()}</button></div>
```

See [Fragments](../rendering/jsx-compatibility.md#fragments).

---

## Template Adapter Errors (BF101–BF105)

<a id="bf101"></a>

### BF101 — No Template-Language Lowering

A template-language adapter (Go, Mojolicious, Xslate, ERB, Jinja, Twig, Blade, minijinja, Pebble) has no lowering for the expression: `.reduce()`, `.forEach()`, a nested `.some()`/`.find()`/`.reduce()` inside a filter predicate, a `.map()` over a component-scope `const` computed at render time, or a module-scope helper called in a text position. JS-runtime adapters run it verbatim. Nested `.filter()`/`.map()` and `.flatMap()` JSX projections compile everywhere.

```tsx
// ❌ BF101 on Go/Mojo
{items().filter(t => picked().some(p => p.id === t.id)).map(t => <li key={t.id}>{t.name}</li>)}
```

#### Fix

Pass the computed value as a prop (keeps SSR), or defer with `/* @client */` (empty until hydration):

```tsx
// ✅ Fixed
{/* @client */ items().filter(t => picked().some(p => p.id === t.id)).map(t => (
  <li key={t.id}>{t.name}</li>
))}
```

Per-adapter table: [compatibility matrix](/docs/advanced/compatibility-matrix); worked examples in [Adapter limits](../rendering/jsx-compatibility.md#adapter-limits).

#### A binding written by a statement after its declaration

BF101 is also raised on every adapter, Hono included, when a statement in the component body writes a binding after it is declared (`items.push('z')`, a reassignment in a loop or a `try`, `config[key] = value`, `xs.forEach(x => out.push(x))`) and the compiled output would read it as it was declared where JavaScript reads the written value. A template renders a binding from its declaration and never runs the statements that follow it, and the client's init creates the component's signals, memos and constants before it runs those statements. The refused reads are the ones JavaScript evaluates after the write: a read by the component's own markup, directly or through a function it calls or a memo, signal seed or constant declared after the statement; and, in a `'use client'` component, any memo, signal seed or constant declared after the statement.

Give the binding its final value where it is declared, in one expression (a literal, a ternary, a template string). A read by the markup can instead be deferred with `/* @client */`.

Not refused: a memo, signal seed or constant declared before the statement (it keeps the earlier value in JavaScript too, as does a copy such as `[...items]` or `items.map(f)`), unless it may hold the very object the statement changes; a constant declared after the statement that only stores functions which read the binding when called (`{ read: () => items.length }`); a read of another member of `props` than the one written (`props.items.push('z')` beside `{props.title}`); a value passed to a child component as a prop; a read in an event handler or effect; and a write inside a callback that runs later.

<a id="bf102"></a>

### BF102 — Adapter-Specific Condition Not Supported

The Go adapter meets a condition it cannot lower in a boolean-test position, where its template grammar has no place for a helper: a complex predicate in an `else if`, or a module-scope helper called from an `if` condition.

```tsx
// ❌ BF102 on Go
function isVip(user: User) { return user.tier === 'gold' && user.active }

export function Badge({ user }: { user: User }) {
  if (user.banned) return <span>Banned</span>
  else if (isVip(user)) return <span>VIP</span>
  return <span>Member</span>
}
```

#### Fix

Pre-compute the value in your Go handler and pass it as a prop (`{ user, vip }: { user: User; vip: boolean }`). A condition has no `/* @client */` escape: forcing it to a fixed value at SSR would be a correctness hazard. See [Go Template Adapter](../adapters/go-template-adapter.md).

<a id="bf104"></a>

### BF104 — Unsupported Loop Destructure

A `.map()` callback destructures its row in a shape the template cannot bind. Only template adapters raise it. One such shape is a destructured row of `Object.keys()`, `Object.values()`, `Object.entries()` or `keys()`, such as `Object.values(o).map(({ name }) => ...)`: those template loops bind a single name. (`Object.entries(o).map(([k, v]) => ...)` is supported.)

#### Fix

Name the row and read its fields:

```tsx
// ✅ Fixed
export function ValueRows(props: { rows: Record<string, { name: string }> }) {
  return <ul>{Object.values(props.rows).map(row => <li key={row.name}>{row.name}</li>)}</ul>
}
```

<a id="bf105"></a>

### BF105 — Two Names Become the Same Template Variable

Jinja, MiniJinja, Twig, Pebble and Blade rename a name the engine reserves: `loop` becomes `__bf_loop`. When a component also uses `__bf_loop` where `loop` is visible, both would read one value, so the adapter refuses. Bindings of sibling loops never meet and are fine.

```tsx
// ❌ BF105 on Jinja/MiniJinja/Twig/Pebble/Blade
export function Both(props: { loop: string; __bf_loop: string }) {
  return <div>{props.loop}:{props.__bf_loop}</div>
}
```

#### Fix

Rename one of the two names:

```tsx
// ✅ Fixed
export function Both(props: { loop: string; other: string }) {
  return <div>{props.loop}:{props.other}</div>
}
```

---

## Component Errors (BF044–BF065)

<a id="bf044"></a>

### BF044 — Signal/Memo Getter Not Called

A signal or memo getter is passed uncalled in a rendered position — a DOM attribute or a JSX text child. A component prop (`<Child count={count} />`) is fine: the child calls it at its own read site.

```tsx
// ❌ BF044
<div count={count} />  // Passing getter function, not the value
```

#### Fix

```tsx
// ✅ Fixed
<div count={count()} />
```

See [createSignal](../reactivity/create-signal.md).

<a id="bf049"></a>

### BF049 — Rich-Typed Prop Not Hydratable

A prop typed as a JSON-unsafe host type (`Map`, `Set`, `WeakMap`, `WeakSet`, `URLSearchParams`, `RegExp`, `Promise`, `Error`, `Symbol`, `BigInt`, `Function`) is used in the component's own client code. Props cross the hydration boundary as JSON, so a `Map` arrives as `{}` and a `BigInt` fails to serialize. `Date` and `URL` are exempt.

```tsx
// ❌ BF049 — a Map prop used by client code cannot survive hydration
'use client'
export function Foo({ data }: { data: Map<string, number> }) {
  return <button onClick={() => console.log(data.get('x'))}>go</button>
}
```

#### Fix

Pass a JSON-serializable value and rebuild the rich value on the client:

```tsx
// ✅ Fixed
'use client'
export function Foo({ entries }: { entries: [string, number][] }) {
  return <button onClick={() => console.log(new Map(entries).get('x'))}>go</button>
}
```

See [Props Reactivity](../reactivity/props-reactivity.md).

<a id="bf054"></a>

### BF054 — Built-in `<Async>` / `<Region>` Used Without Import

A bare `<Async>` or `<Region>` tag is used without importing it from `@barefootjs/client`. The built-ins are recognised by their import, not by tag name; your own component with that name is fine as long as it is imported or declared.

```tsx
// ❌ BF054
export function Page() {
  return <Async fallback={<p>Loading…</p>}><Body /></Async>
}
```

#### Fix

Add `import { Async } from '@barefootjs/client'`. See [API Reference](./api-reference.md).

<a id="bf056"></a>

### BF056 — Authored Call to `formatDate`

`formatDate` from `@barefootjs/client` is called in a template position. It is the compiler's own lowering target for `.toLocaleDateString()`, not an authored API, and this fires on every adapter.

```tsx
// ❌ BF056
import { formatDate } from '@barefootjs/client'
export function Post({ createdAt }: { createdAt: Date }) {
  return <time>{formatDate(createdAt, 'YYYY-MM-DD')}</time>
}
```

#### Fix

Use `.toLocaleDateString()` with literal options, which compiles to the same helper on every adapter, or defer the call with `{/* @client */ formatDate(createdAt, 'YYYY-MM-DD')}`.

```tsx
// ✅ Fixed
export function Post({ createdAt }: { createdAt: Date }) {
  return <time>{createdAt.toLocaleDateString('en-US', { timeZone: 'UTC' })}</time>
}
```

See [API Reference](./api-reference.md).

<a id="bf057"></a>

### BF057 — Module-Level Name Collides with a Runtime Helper

A module-level declaration, or a value import from anything but `@barefootjs/client`, takes the name of a runtime helper the compiled client JS calls (`insert`, `hydrate`, `qsa`, `formatDate`, …). The client JS re-emits your binding at module scope, where it would capture the compiler's own calls to that helper.

```tsx
// ❌ BF057
'use client'
import { createSignal } from '@barefootjs/client'
function insert(list: string[], x: string) { return [...list, x] }
export function Tags() {
  const [tags, setTags] = createSignal<string[]>([])
  return <button onClick={() => setTags(insert(tags(), 'new'))}>{tags().length}</button>
}
```

#### Fix

Rename the declaration, or import it under an alias. A binding the client JS never calls (`const qsa = { step: 1 }` read as `qsa.step`) is not reported.

```tsx
// ✅ Fixed
'use client'
import { createSignal } from '@barefootjs/client'
function appendTag(list: string[], x: string) { return [...list, x] }
export function Tags() {
  const [tags, setTags] = createSignal<string[]>([])
  return <button onClick={() => setTags(appendTag(tags(), 'new'))}>{tags().length}</button>
}
```

<a id="bf063"></a>

### BF063 — Ref Callback Writes an Attribute the JSX Never Renders

An element's `ref` callback unconditionally writes an attribute on mount (`el.setAttribute('<name>', …)` or `el.dataset.<key> = …`, at the top level of the ref body or of a `createEffect` / `onMount` directly inside it), and the element's JSX never renders that attribute. A `ref` callback never runs at SSR, so the server HTML lacks the attribute and hydration adds it. Fires on every adapter, including Hono. Not triggered by a conditional or deferred write (an `if`, a write after an early `return` / `throw`, an event listener, a timer), a write a later `removeAttribute` / `delete el.dataset.<key>` undoes, a write to another node, an attribute the JSX renders in any form, an element with a spread, or an element inside a `/* @client */` conditional or loop (SSR never renders it). A handler shared by several elements is reported once per write, naming each element.

```tsx
// ❌ BF063
'use client'
export function Panel(props: { delay?: number }) {
  const handleMount = (el: HTMLElement) => {
    el.dataset.delay = String(props.delay ?? 200)
  }
  return <div ref={handleMount}>…</div>
}
```

#### Fix

Render the attribute in JSX from props or signals, so SSR already carries it:

```tsx
// ✅ Fixed
'use client'
export function Panel(props: { delay?: number }) {
  return <div data-delay={props.delay ?? 200}>…</div>
}
```

Or mark the ref `/* @client */` to accept the attribute appearing only after hydration: `<div ref={/* @client */ handleMount}>`.

<a id="bf064"></a>

### BF064 — Portaled Row Element Cannot Be Paired with Its Row

A `ref` callback portals an element out of a `.map()` row (`createPortal(el, document.body, { ownerScope })`), and hydration has no way to pair the portaled element with its row. SSR places the element at its portal outlet, outside the row, so it must carry the row's key. Only an element inside the root of a keyed top-level row can provide one. The row root itself (moving it leaves no inline row to hydrate), a nested or unkeyed loop, an element inside a reactive conditional in the row (whose `ref` the conditional, not the row, runs), or an element forwarded as a child component's `children`, is refused: otherwise its event handlers would stop running after hydration. Fires on every adapter, including Hono.

```tsx
// ❌ BF064
'use client'
import { createPortal } from '@barefootjs/client'
export function List(props: { rows: string[] }) {
  const mountContent = (el: HTMLElement) => {
    createPortal(el, document.body, { ownerScope: el.closest('[bf-s]') ?? undefined })
  }
  return <ul>{props.rows.map(r => <li><button ref={mountContent}>{r}</button></li>)}</ul>
}
```

#### Fix

Key the top-level row (`<li key={r}>`) and portal an element inside it rather than the row root, render the element directly in the row rather than inside a reactive conditional or a child component's `children`, or move the portal outside the loop.

<a id="bf065"></a>

### BF065 — Markup Writes a Binding While It Renders

A `'use client'` component's markup assigns or updates a component binding while it renders: `{++nextId}`, a `.map()` row that increments a counter, or a callback a call in the markup may run in place (`Array.from(xs, () => ++nextId)`, `s.replace(re, () => ++nextId)`). The client renders markup in two places that cannot share the write: the client template, which runs at module scope where the binding does not exist, and init, which re-evaluates only reactive positions. A client-side mount would lose the written value, so the compiler refuses the shape. A write inside a function that is handed on runs when it is called, and is fine: a function that is an attribute's or child prop's value (an event handler, `get={c ? () => ++nextId : …}`, a context value's setter), or a callback passed to a call whose result is an event handler's value (`onClick={wrap(() => nextId++)}`, `onInput={debounce(…)}`). A write the attribute evaluates eagerly is refused even on an event handler (`onClick={(++nextId, handler)}`, an IIFE). A write in a statement before the `return` runs in init too and is fine. A component without `'use client'` has no client side and is not affected.

```tsx
// ❌ BF065
'use client'
export function Rows() {
  let nextId = 0
  return <ul>{['a', 'b'].map(label => <li key={label}>{++nextId}: {label}</li>)}</ul>
}
```

#### Fix

Compute the values before the `return` and render them, or keep the value in a signal and update it from an event handler:

```tsx
// ✅ Fixed
'use client'
export function Rows() {
  const rows = ['a', 'b'].map((label, i) => ({ id: i + 1, label }))
  return <ul>{rows.map(row => <li key={row.label}>{row.id}: {row.label}</li>)}</ul>
}
```

<a id="bf120"></a>

### BF120 — Duplicate Permanent Key

Two `data-bf-permanent` nodes in one file have the same literal key. The router keeps one live node per key across navigations, and the scope ids of the two nodes would share a unit. The branches of one conditional (or of an early-return chain) render one at a time and do not count against each other; a key computed at render is checked when the page renders.

```tsx
// ❌ BF120
export function NowPlaying() {
  return <div data-bf-permanent="player" />
}
export function MiniPlayer() {
  return <aside data-bf-permanent="player" />
}
```

#### Fix

```tsx
// ✅ Fixed
export function NowPlaying() {
  return <div data-bf-permanent="now-playing" />
}
export function MiniPlayer() {
  return <aside data-bf-permanent="mini-player" />
}
```

<a id="bf121"></a>

### BF121 — Function, Signal or Memo Passed Across a Scope Unit

A component written inside a `<Region>` or a `data-bf-permanent` node, or placed there by a layout in the same file, is rendered in another unit from the component that hosts it. A region is replaced on its own and a permanent node outlives its host, so such a child initializes on its own and takes props that can be serialized. A function, a signal, a memo, or a read of one belongs to the host and cannot reach it.

```tsx
// ❌ BF121
'use client'
import { Region, createSignal } from '@barefootjs/client'
function Counter(props: { onSave?: () => void }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(n() + 1)}>{n()}</button>
}
export function Shell() {
  const [saved, setSaved] = createSignal(false)
  return (
    <div>
      <Region id="main">
        <Counter onSave={() => setSaved(true)} />
      </Region>
    </div>
  )
}
```

The check covers a child of the same file with client JS, a child imported through a relative path from a `"use client"` file, and a layout of the same file that places its children in a region. For a child or a layout from another build, or imported through an alias or from a package, the same prop is a render-time error that names the component, the prop and the unit.

#### Fix

Create the state inside the child and pass it data only; or share state with `provideContext` in the layout and `useContext` in the child; or keep it in a signal created at module scope, which a client navigation does not reload.

```tsx
// ✅ Fixed
'use client'
import { Region, createSignal } from '@barefootjs/client'
function Counter(props: { label?: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(n() + 1)}>{props.label}{n()}</button>
}
export function Shell() {
  return (
    <div>
      <Region id="main">
        <Counter label="Count" />
      </Region>
    </div>
  )
}
```

<a id="bf122"></a>

### BF122 — Loop Hides the Name a Permanent Key Reads

A `data-bf-permanent` key is computed from a name, and a loop or callback between the node and a component below it binds the same name again. The unit of that component would be named from the inner value, not the one the key was written with.

```tsx
// ❌ BF122
function Leaf() {
  return <i />
}
export function Page({ id, rows }: { id: string; rows: string[] }) {
  return (
    <div>
      <section data-bf-permanent={id}>
        {rows.map(id => <Leaf key={id} />)}
      </section>
    </div>
  )
}
```

#### Fix

```tsx
// ✅ Fixed
function Leaf() {
  return <i />
}
export function Page({ id, rows }: { id: string; rows: string[] }) {
  return (
    <div>
      <section data-bf-permanent={id}>
        {rows.map(row => <Leaf key={row} />)}
      </section>
    </div>
  )
}
```

---

## Quick Reference

| Code | Description |
|------|-------------|
| BF001 | Missing `"use client"` directive |
| BF003 | Client component importing server component |
| BF004 | Function passed from a server component to a client component |
| BF005 | Event handler or `ref` in a server component |
| BF006 | `/* @client */` in a server component |
| BF007 | Context provider in a server component |
| BF011 | Module-level reactive declaration without `/* @client */` |
| BF013 | Reactive primitive called through a namespace import |
| BF021 | Unsupported predicate/comparator shape |
| BF023 | Missing key in list |
| BF028 | Invalid `<Region>` usage |
| BF029 | Fragment-wrapped conditional return branch never hydrates |
| BF044 | Signal/memo getter passed without calling it |
| BF049 | Rich-typed prop not hydratable |
| BF054 | Built-in `<Async>` / `<Region>` used without import |
| BF056 | Authored call to `formatDate` |
| BF057 | Module-level name collides with a runtime helper |
| BF063 | Ref callback writes an attribute the JSX never renders |
| BF064 | Portaled `.map()` row element cannot be paired with its row |
| BF065 | Markup writes a component binding while it renders |
| BF101 | No template-language lowering for the expression |
| BF102 | Adapter-specific condition not supported |
| BF104 | Unsupported loop destructure |
| BF105 | Two names become the same template variable |
| BF120 | Two permanent nodes in one file with the same literal key |
| BF121 | Function, signal or memo passed to a component rendered in another scope unit |
| BF122 | Loop rebinds a name a permanent key reads |
