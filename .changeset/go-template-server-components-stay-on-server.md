---
"@barefootjs/go-template": minor
---

Go: a component without `"use client"` no longer sends its props to the browser, as on Hono. Its template emits no `bf-p` and no `bf-r`, no client JS is built for it, and each `"use client"` component it renders is a hydration root of its own that carries only the props passed to it.

**Breaking.** A server component can no longer contain a function prop to a client component (`BF004`), an event handler or `ref` (`BF005`), a `/* @client */` expression (`BF006`) or a `Context.Provider` (`BF007`). Each error names the fix; adding `"use client"` to the file fixes all four.

Upgrade the Go runtime (`github.com/barefootjs/runtime/bf`) together with the compiler, and regenerate the components file: compiled templates now call `bfServerHostAttrs`, `bfServerScopeComment` and `bf_from_server`, and the Props struct of a server component declares `BfNoHost`. `Renderer.Render`, `RenderFragment` and `Island` settle what those read. An app that executes a component template directly, without a `Renderer`, calls `bf.PropagateServer(&props, scripts)` first, as it calls `bf.PropagatePortals`.

`bf_with_props` now also records the overridden field in the copy's hydration payload, so a client component rendered per row by a server component serializes the row's value.
