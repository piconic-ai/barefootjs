# Scope ids

Every component instance a server render emits is named by its scope id, the value of
`bf-s` (and of `bf-h`, `bf-po` and `bf-scope:` comments derived from it). This document
is the contract for how a server render mints those ids. Design discussion: #4102.

## Requirements

1. **Deterministic.** The same input renders the same bytes, so ETag/304, CDNs that compare
   bodies and SSG diffs work. The input is the data the page renders, not the time, a random
   source or the order in which async work completes.
2. **Unique in the document.** No two instances in one document share an id, including a
   document the router assembles from several responses: a region swap keeps the shell, the
   regions whose content did not change and the permanent nodes, and inserts the new
   response's content around them.
3. **Prevented statically.** Uniqueness follows from how ids are spelled and minted, not
   from a check afterwards. The browser never renames an id it received, and the router has
   no id rule of its own.
4. **Position-only.** An id is derived from where the instance is rendered, never from its
   props. A server-only prop must not be recoverable from, or change, an id.
5. **No constraint on the component tree.** Any TSX shape keeps these properties, including
   a page component that wraps a shared layout (`const PostPage = () => <Layout><Post /></Layout>`
   next to `const HomePage = () => <Layout><List /></Layout>`), navigated between without a
   reload and with the layout's interactive parts and permanent nodes keeping their state.
   What may be passed across a unit is limited (serializable props, "Ownership across
   units"); the shape of the tree is not.

An id holds across renders only while its position does: if the data changes (a row is
added, a key changes), the ids that depend on it change. That is the intended trade.

## Units

A **unit** is what the router swaps or keeps as a whole:

| Unit | Content | Tag |
|---|---|---|
| document | everything outside the units below (the shell) | none |
| region | the children of one `<Region id>` | `.` + escaped region id |
| permanent | one `data-bf-permanent` node, the element included | `~` + escaped permanent key |
| fragment | one response rendered to be inserted into another document | `^` + escaped declared namespace |

An instance belongs to the innermost unit around it.

In a document the router assembles, each unit's content comes from exactly one response:
a swap replaces a region's children whole, a kept permanent node is the live node (the
incoming placeholder is discarded), and the shell stays. Requirement 2 therefore splits in
two:

- **Across units**, ids differ by spelling: every id minted in a unit ends in the unit's tag,
  and two units have different tags. No hash is involved and nothing is checked; which
  response a unit came from does not matter.
- **Within a unit**, ids come from one response, and that response's used-set (below) keeps
  them apart.

The tag is spelled from the name the author already wrote (region id, permanent key, fragment
namespace) by an injective escape: `[A-Za-z0-9]` as they are, every other UTF-8 byte as `-`
followed by two lowercase hex digits. The result holds no `_` (so a tag cannot end like a
`_s<N>` slot segment), no `|` (comment scopes split on it), no `--` (HTML comments) and no
quote. Units must be named uniquely in a document, as the router already assumes (it matches
regions by id and keeps one live node per permanent key): a region id or permanent key used
twice makes the two units share a tag, and their ids are then kept apart only within one
response.

A unit boundary is static: the compiler sees a `<Region>` element, or a `data-bf-permanent`
attribute written on an element or a component call. A permanent node that arrives through
an opaque spread or hand-written host HTML is not a unit; its content is minted in the unit
around the node, so an id inside it can coincide with one in the response the router merges it
with. A runtime that sees units at render time (Hono) still checks a duplicate key.

## Format

`<Name>_<suffix><unit tag><async tag>`: the component name, `_`, 6 lowercase base36
characters, the unit tag and the async tag ("Async domains" below). In the document unit and
outside async boundaries both tags are empty, so shell ids keep the `Name_xxxxxx` shape. The
name prefix is what `[bf-s^="Name_"]` selectors match; the tag after the suffix does not
change that. A slot-derived scope appends `_s<N>` after the whole id
(`List_ab12cd.main_s0`).

Ids the browser mints (a component created on the client) are `<Name>_<n>!`: a page-lifetime
counter in base36, padded to 6, and the reserved tag `!`. No server id carries `!`, so browser
ids are disjoint from every server id, and the counter keeps them apart from each other.

## Positions

An instance is in one of two positions.

- **Child.** A compiled parent rendered it. Its position is the parent's slot scope (the
  `__bfScope` the parent passes, e.g. `Page_k3x9qa_s2`) and its **row path**: the key of
  every loop around the call since the nearest instance that minted its own id, outermost
  first, or the row index when a loop has no key. The row path is empty outside loops. It
  must hold *every* such loop: keying only the innermost row still repeats ids across the
  outer rows. A component that takes its host's scope instead of minting one (a
  non-interactive component) does not reset the path: it passes the path it received on to
  its children, extended by its own loops, because its children's slot scopes are the same
  in every row.
- **Root.** Nothing compiled placed it: a component written directly in a hand-written
  template, or the top of a compiled tree. Its position is its **call path**: the ordinal of
  the call among its siblings at each level of the hand-written tree since the unit began.
  The call path is fixed by the source, not by when async work completes, so two same-name
  roots under concurrent async components keep their ids whichever finishes first. A JSX
  runtime that cannot track call paths passes an empty path; its roots are then told apart
  by the occurrence number alone, which follows render order. (In Hono, the
  `@barefootjs/hono/jsx` runtime tracks it; `hono/jsx` used directly does not.)

### Crossing a unit boundary

An instance adopts an id it received (`__instanceId`, or `__bfScope` for a component that
takes its host's scope) only if that id belongs to the instance's own unit. Otherwise it
mints its own id in its unit, with the received scope as its position (a child whose
`parent` is the received scope).

So in `<Layout><Post /></Layout>`, `PostPage` passes `Post` the slot scope
`PostPage_xxxxxx_s0`, a document-unit id. `Post` renders inside Layout's `<Region id="main">`,
so it mints `Post_yyyyyy.main` instead of taking `PostPage_xxxxxx_s0`. After navigating to
`HomePage`, the shell keeps PostPage's ids and the region holds `List_zzzzzz.main`; the two
cannot coincide.

### Ownership across units

A region's or fragment's content is replaced on its own, while the instance that rendered it
can stay in the shell. A host link (`bf-h`, `bf-m`) across that boundary would point the new
content at a host whose init already ran: the hydration walk skips a linked instance and waits
for its host to call `initChild`, which never happens again. So the boundary is also an
ownership boundary.

Every unit has a lifetime of its own: a region's content is replaced whole, a permanent node
(with everything inside it) is kept, moved or dropped whole, and a fragment is inserted whole.
The router matches permanent nodes across the whole document, so a permanent node rendered in
the shell can move into a region on one navigation and be dropped on the next, while the shell
stays. A host link is sound only when the host lives exactly as long as the child, so an
interactive instance keeps its host links only when its host is in the **same unit**.

Every other interactive instance is an **independent root**: it carries no host link,
serializes its own props (`bf-p`), and initializes itself when it is hydrated or inserted, as
a client component under a server component already does. It holds no callback of any host, so
no host can be disposed under it. When a navigation first inserts it, it initializes; when a
navigation keeps it (it is, or is inside, a permanent node that is moved), it keeps its state,
and the walk skips it.

This covers, among others:

| Child | Host | Why a link would break |
|---|---|---|
| in a region | in the shell | the region is replaced; the shell host's init never runs again |
| a permanent node, or inside one, in a region | in the shell | the node is first inserted fresh, after the shell host initialized |
| a permanent node, or inside one, in a region | in the same region, outside the node | the host is disposed and replaced while the node is kept |
| a permanent node, or inside one, in the shell | in the shell, outside the node | the node can move into a region and be dropped there while the host stays |

Its props must be serializable. A function, a signal, a memo or any other reactive value
passed to an independent root is an error, naming the component, the prop and the unit. The
compiler reports it at build time (BF121) wherever it can prove the call crosses a unit and the
callee initializes on its own: a child written inside a `<Region>` or a permanent node, or
placed there by a layout of the same file, whose callee is in the same file or a relative import
of a `"use client"` file. It also marks every call that may cross (`opens`, `inUnit`,
`passedVia`, or a callee of the same file that opens a unit at its root) with the props that
cannot cross, and the render-time error is raised at those calls and nowhere else, so the check
costs nothing elsewhere. The render-time error stays for what no earlier check can see: a callee,
or a layout that places the call, compiled in another build or imported through an alias or a
package, a callee that opens a unit at its own root with nothing in the caller marking the
call, and a function that arrives through a spread. The callee looks at the props it received, as
the caller passed them and before any default: a handler the compiler marked by its name is
refused only if the caller passed a function (`onLike={undefined}` crosses nothing), and a
function no mark names is refused when it arrives. The error is a thrown `TypeError`, never
a log: markup that would render a handler nobody can run is worse than a failed render. What it
cannot see is a value read from a signal or a memo (`count()`): at a marked call the compiler has
named it and it is refused like a function (it would be frozen at the server's value); at a call
nothing marks, the callee sees only a function, because a value read is data by the time it
arrives.

The render-time rule is decided by the child, where both units are known: the component that
rendered it passes the unit it is in, and the child compares it with the unit it renders in (its
own root's, or the one the context holds). So a layout that places its children inside a region is
decided when it renders, and the same call placed where there is no region keeps its host link.
The words of the error live in `packages/shared/src/unit-ownership.ts`, one source for the
compiler and the runtime.

Hono (the reference) and every template adapter render this contract. A runtime that has no
per-render unit context (Go) reads the unit from what the compiler decided about the call, so a
crossing the compiler cannot decide keeps the host link (see "Status").

The detached root of a permanent child scope (`spec/router.md`, v1) stays for what a host still
initializes: a component the client creates from a template (`createComponent`), and a child of
a template adapter's render that cannot tell the crossing (children passed through a callee,
"Status"). A server-rendered tree from Hono never reaches it.

Ways to keep a shape that the error refuses:

| Instead of | Use |
|---|---|
| state the region child alone uses, passed in from the page | state created inside the child; pass it data only |
| state the shell and the region child share | `provideContext` in the interactive layout, `useContext` in the child (the child's lookup walks the DOM up into the kept shell). A provider is read when the child initializes, and a node that moves keeps what it read: a permanent component moved under another layout keeps its **first** provider (`provideContext` seeds the scope elements below it and `useContext` reads an element's own seed before it walks up). When the provider can be replaced, use a module-scope signal |
| state that outlives a navigation | a signal created at module scope, which a soft navigation does not reload |
| a part that should outlive a navigation | a permanent node keeps its own state across navigations and takes data props only from outside it; share anything else through context or a module-scope signal |

An interactive page component that wraps the layout lives in the shell, so it stays for the
life of the document: its effects keep running after a navigation to another page, and the
next page's own page-level code does not run. Put page-specific interactive code inside the
region.

## Async domains

Hono stringifies an async component's output when its promise settles, so the order in which
instances under different async components are minted follows settle order. The used-set
would then hand `k = 1` to whichever of a colliding pair came second, and ids would depend on
timing (requirement 1).

An **async boundary** is a component whose render returns a promise. Each one starts an
**async domain** with its own used-set. Its ordinal is the number of async boundaries invoked
before it in its parent domain; invocation is synchronous and in document order, so the
ordinal does not depend on timing. Every id minted in a domain carries its **async tag**: `:`
and the ordinal in base36 for each boundary around it, outermost first, after the unit tag
and before any slot segment.

| Where | Id |
|---|---|
| outside async boundaries | `List_ab12cd.main` |
| under the second async boundary | `List_ab12cd.main:1` |
| under the first boundary inside it | `List_ab12cd.main:1:0` |
| a slot scope under it | `List_ab12cd.main:1_s0` |

The async tag is not hashed. Ids in different domains differ by their tag, and a domain's
used-set sees only its own mints, so settle order cannot move `k`. A unit nested in a domain,
or a domain in a unit, combine: the unit tag, then the async tag.

`BfAsync` (the compiled async boundary) is a domain of its own, so a retry after a thrown
promise mints in the same domain again; the retried render gets the next `k`, which is the
same on every render.

Not covered: Hono's own `Suspense` retry, an `ErrorBoundary` fallback, JSX that user code
stringifies inside its own promise, and components rendered with `hono/jsx` directly (which
tracks no domains). A streamed response is not byte-identical across renders in any case
(chunk order, Hono's `H:<n>` placeholders); requirement 1 is met for buffered renders.

## Derivation

The hash input for a position and an occurrence number `k`. Fields are joined by NUL
(`\0`):

| Position | Fields |
|---|---|
| child | `c`, unit tag, parent slot scope, row path, name, `k` |
| root | `r`, unit tag, call path, name, `k` |

A row path (and a call path, whose keys are ordinals) is the concatenation of `<n>:<text>`
for each key, where `<text>` is the key's text and `<n>` its UTF-8 byte length. Appending keys
to a received path therefore equals encoding the whole list (`rowPath` in the reference), so
a component can pass the encoded path down as an opaque string. A string key is its own
text; an integer key (or row index) is its decimal form, so the string `'10'` and the
integer `10` are the same key. Keys that are not strings or safe integers are stringified
with JS `String()`; ids built from such keys are deterministic per adapter but not
guaranteed equal across adapters. A non-finite number is refused.

The suffix is FNV-1a 32-bit over the UTF-8 bytes of the input, modulo 36⁶, in base36,
left-padded with `0` to 6 characters.

## Occurrence number

Each async domain of a render keeps the set of id **bases** (`Name_` + suffix, without the
tags) it has emitted; outside async boundaries the document is one domain.
An instance's id is the one for `k = 0`; if that base is already in the set, `k` advances
until the base is free, and the base is added to the set. Keying on the base means one base
names one instance in a domain, whatever the units. `k` is not a counter: it moves only
when two instances land on one position (duplicate loop keys in the data, one root written
twice on one call path) or on a hash collision.

The sets belong to one render of one response. A runtime holds the set for the render it is
in (Hono: the render entry points and `jsxRenderer`; a template runtime: the page's one
runtime, `island` and the child renderers share it). Only a component stringified where no
render holds a set (Hono, "Status") draws a random suffix.

## Router

The router has no id rule: it never compares ids to decide what to keep. Its content
comparison (`ownedContentKey`) keeps blanking ids. Position-derived ids are deterministic, but
the same content rendered under two pages carries different ids (its host's slot scope is the
page's), and an unchanged region must not be swapped for that.

## Reference and vectors

The reference implementation is `packages/shared/src/scope-id.ts` (`fnv1a32`, `rowPath`,
`escapeUnitName`, `unitTag`, `asyncTag`, `scopeId`, `mintScopeId`, `browserScopeId`).
`packages/adapter-tests/vectors/scope-ids.json` is generated from it
(`bun run generate:scope-id-vectors` in `packages/adapter-tests`) and pins the hash, the
row-path and tag encodings, the id for each position kind, unit and async domain, and the
occurrence rule within and across domains.
Every adapter runtime that mints ids is held to that file.

## Status

Landed and in force:

- The reference (`packages/shared/src/scope-id.ts`) and the vectors; browser-created components are
  named `Name_<n>!` from a page-lifetime counter (`packages/client/src/runtime/browser-scope-id.ts`),
  so a browser id cannot collide with a server id.
- The compiler (`packages/jsx/src/scope-units.ts`, `spec/compiler.md` "Scope units"): each component
  call carries the unit it is written in or opens, the loops around it (the source of its row path),
  the calls it is an argument of, and the props that cannot cross a unit; each component carries the
  unit its root element opens and where it renders what it receives. A dynamic `data-bf-permanent`
  key is supported (the tag is spelled from the evaluated string), a duplicate literal key in a file
  is BF120, a call that provably sends a function, signal or memo across a unit is BF121, and BF122
  covers a loop that rebinds a name a dynamic key reads.
- Hono (the reference) mints every `bf-s` per this contract in a buffered render
  (`packages/adapter-hono/src/scope-ids.ts`; compiled components call `bfScope`, so the emitted code
  holds no random value). The used-set and the ordinals of an async domain live in a Hono context
  that the render entry points (`renderToHtml`, `renderToStream`) and a `jsxRenderer` request
  install; an async component and `BfAsync` each start a child domain, numbered when they are
  invoked. The unit of an instance is the Hono context value set by what opens a unit (`<Region>`, a
  `data-bf-permanent` element or call), because a layout renders the children it was passed inside
  its own region, so the unit is known only when the instance renders. Call paths come from the
  `@barefootjs/hono/jsx` runtime, which links each node to the node that received it, and continue
  through what a component returns, so a wrapper's call position is part of the path of the roots it
  renders. A captured portal keeps the unit and domain it was written in. A dynamic
  `data-bf-permanent` key is evaluated where each use is written (the attribute, the unit of what is
  inside, the root's own id), so it has to be a pure function of the data, like a React key. A
  component whose root branches open different units mints its context-unit id first and again, in
  the unit of the branch that renders, when that branch renders; the first is reserved in the
  used-set and not emitted (a branch whose key comes out empty keeps it). The link from a returned
  subtree to its call lives on the node, so one prebuilt JSX node returned by two async components
  that settle in the same tick takes the path of the one that settled last: do not share a node that
  contains a component call between components.
- Ownership is rendered by Hono (`bfScope` takes the host link and the call's unsendable props): an
  instance whose unit differs from its host's is an independent root (no `bf-h` / `bf-m`, `bf-r`, its
  own `bf-p`), and an unsendable prop at such a call throws. The hydration walk initializes an
  element without `bf-h`, and a host's `initChild` for an element that is not its own is a no-op. The
  one place the client acts on it is the first hydration of a conditional, which may rebuild the
  content the server rendered: a call there that crossed a unit is not the host's to rebuild, so the
  node the server rendered is kept (moved, never cloned) and is initialized once from its own
  payload. Which call a node belongs to is written on it, not guessed from its component name or its
  place: the server gives an independent root `bf-call="<host scope id>_<slot>"`, the id its host
  would have given the call, and the host's template derives the same id from its own scope id and
  the call's slot. The rows of a keyed loop share one call site, so a row is told apart by its key,
  the `data-key` the server writes on it. A call that crossed no unit has no such node and is
  rebuilt as the host's own, so a hosted and an independent call of one component in one conditional
  are told apart in either order.
- All nine template adapters (Go, Perl: Mojolicious and Xslate, PHP: Twig and Blade, Ruby, Python,
  Java, Rust) mint through a port of the reference in their own runtime, each held to the vectors in
  its own language (`packages/adapter-tests/vectors/README.md`). No runtime draws a random or
  time-based id and no host passes one: a compiled template names its own instance first, the
  runtime derives the id from the host's slot scope, the row path of the loops the compiler
  recorded and the unit, and a root a host places (`island`, the page's own component) takes an
  empty call path, so same-name roots are told apart by render order. Every adapter renders an
  independent root (`bf-r`, `bf-p`, `bf-call`) where the compiler or the render sees a crossing,
  and refuses an unsendable prop there. `packages/adapter-tests/src/__tests__/scope-id-cross-adapter.test.ts`
  holds every adapter to Hono's `bf-s`, `bf-h`, `bf-po` and `bf-scope` values on one corpus, byte
  for byte, with no declared exception and no pending state; each adapter's own CI workflow runs
  the same suite with its real runtime. A runtime whose toolchain is not installed is reported as
  not compared, never as a pass.

What stays random, and why:

- A Hono compiled component stringified outside every render entry, where no render domain holds
  a used-set. Inside a render entry every id is minted by the contract, including the roots of
  components written with `hono/jsx` directly: they have no call path (told apart by the
  occurrence number, so ids are stable but depend on render order there).
- Test tooling only: the `TestAdapter` of `@barefootjs/jsx` (a sketch for reading the IR), the CSR
  conformance harness, and the temp-directory names of the native render harnesses. Their ids are
  normalized away by conformance (`packages/adapter-tests/src/html-normalize.ts`), which compares
  ids by shape.

Not covered, by design or not yet:

- A permanent node that arrives through an opaque spread or hand-written host HTML is not a unit
  (see "Units"): what it holds is minted in the unit around it.
- A fragment unit has no declaration: nothing in a component or a render option declares a
  namespace, so a fragment is only a unit kind a backend can be told about at render time.
- Hono's own `Suspense` retry and `ErrorBoundary` fallback (their element ids and re-renders are
  Hono's), JSX stringified by user code, and byte-identity of a streamed render (requirement 1 is
  met for buffered renders). Template adapters have no async boundary, so they have no async
  domains.
- Children passed through a callee that places them in another unit
  (`<Shell><Layout><Note /></Layout></Shell>` with `Layout` rendering `<Region id="main">{children}</Region>`).
  Hono makes `Note` an independent root of the region; a template adapter evaluates the children
  before it enters the callee, so it cannot know the callee's unit and renders `Note` as a hosted
  child (limitation `children-placed-in-callee-unit`, fixture
  `scope-id-children-through-region-layout`). Fixing it takes lazy children and a dynamic
  slot-unit stack in every adapter.
- Go has no per-request unit context: a callee compiled in another build that opens a unit, a
  permanent key computed at render, and an async streaming boundary (which renders in its own
  set) are not tracked, and the instance stays in its host's unit.
- Nested keyed loops that reuse the same local keys, when an outer loop reorders on the first
  hydration. An independent root's server node is found by its call site and the row's own key,
  and the client has no key of the outer row, so a row of one group adopts the node of the same key
  in the other group. Closing it means carrying the row path of the outer loops to the client; the
  browser test pins the contract with `test.fail`
  (`integrations/hono/e2e/blog-scope-ids.spec.ts`).
- Explicit host ids: a Hono call inside a compiled tree that passes `__instanceId` is honoured only
  where the id belongs to the instance's own unit. No template runtime takes a host-given id (some
  keep a test-only pin); a host that needs to address a root uses a unit key or a region id.
