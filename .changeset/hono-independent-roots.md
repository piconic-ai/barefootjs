---
"@barefootjs/hono": minor
"@barefootjs/shared": minor
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

An interactive component that Hono renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node, or placed there by a layout) is now an independent root (spec/scope-ids.md "Ownership across units"): no `bf-h` / `bf-m`, a root marker and a `bf-p` of its own, so the router can replace the region or keep the node without asking a host that is gone or already initialized. An instance in the same unit as its host keeps its host link as before. A function, a signal or a memo given to an independent root now throws at render (`TypeError`, naming the component, the prop and the unit, with the ways out) where the compiler marked the call or the callee received a function; BF121 still reports it at build time where the compiler can prove it. `bfScope` takes the host link and the call's unsendable props, and `__bfUnsendable` joins the hydration props a compiled component accepts. Output changes for a child across a unit boundary: it no longer carries `bf-h` / `bf-m`. `@barefootjs/shared` exports `describeScopeUnit`, `ownershipWaysOut` and `unsendableCrossingMessage`, the words both errors use. `@barefootjs/client` drops the host-link fallback of `$c` / `findCommentChildScope`: a child in another unit carries no host link, so nothing looks it up through one.
