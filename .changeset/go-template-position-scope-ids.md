---
"@barefootjs/go-template": minor
---

Go: scope ids are derived from where each instance renders (`spec/scope-ids.md`), so the same page renders the same ids on every request and equal to the Hono reference's. The Go runtime ports the contract (`runtime/scope_id.go`: FNV-1a, the call and row paths, the unit tags and the occurrence rule), held to `packages/adapter-tests/vectors/scope-ids.json`, and `Renderer.Render`, `RenderFragment` and `Island` assign every id of a component tree when a render begins. No `randomID` or random suffix remains in the runtime or in generated code.

A component written in a `<Region>` or a `data-bf-permanent` node whose host is outside it is now an independent root, as on Hono: no `bf-h` / `bf-m`, a root marker and a `bf-p` of its own, and a `bf-call` naming the slot its host would have given it. A signal, a memo or a value read from one passed to such a root is refused at render time with the compiler's words (BF121 where the compiler can prove the crossing; the render refuses the rest, because only the callee knows which unit it opens). A component without the directive in a loop row takes the loop's slot scope, and a row whose key is the empty string keeps `data-key=""`.

**Breaking (public Go signatures).** No scope id is an input any more, so a host can neither name nor pin one:

- The generated `<Name>Input` has no `ScopeID` and no `BfParent` field. Delete `ScopeID: ...` from literals and `row.BfParent = ...` / `row.ScopeID = ""` from route handlers; the render assigns the host link from the slot a row records (`BfMount`). `ScopeID` on a Props value is written by the render, not read from you.
- `Renderer.RenderFragment(opts, scripts, portals)` is now `RenderFragment(opts, islands)`: pass one `*bf.Islands` (`bf.NewIslands()`) for the whole response. Its scope set is what tells two islands of one name apart.
- The generated `BfDataKey` field is a `*string` (`bf.RowKey(v)`), not a `string`, so that an empty key is a key (a nil pointer is no key). `bf_row_scope` takes the row path (`bf_row`) and returns an error.
- `Render`, `RenderFragment` and `Island` render a copy of the props they are given (the component Props, and the slices and maps they hold; application data a component only reads stays shared), so the caller's value is never written to and one Props value can be placed twice. `Render` used to leave nothing of the sort promised; read `ScopeID` and friends from the rendered HTML, not from your props.
- Generated Props gain `BfSlot`, `BfUnit`, `BfUnsendable`, `BfCall`, `BfRow` and `Scopes` (`json:"-"`). An app that executes a component template directly, without a `Renderer`, calls `bf.AssignScopes(&props, bf.NewScopeSet())` after building the props and before `bf.PropagatePortals`.

Upgrade the Go runtime (`github.com/barefootjs/runtime/bf`) together with the compiler, and regenerate the components file.

Limits of a Go render, which has no per-request unit context: a unit is read from what the compiler sees in the source (the region or literal permanent key around a call, and the unit a component's own root opens). A callee of another build that opens a unit, a permanent key computed at render and an async streaming boundary (`bfAsyncBoundary` renders in its own set) are not tracked.
