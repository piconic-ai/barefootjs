---
"@barefootjs/rust": minor
---

Rust (minijinja) renders no longer put a random suffix in a component's `bf-s`. The Rust runtime (`barefootjs`) mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md; `barefootjs::scope_id`, held to the shared golden vectors by `tests/scope_id_vectors.rs`): a component placed by a compiled parent takes its host's slot scope and the row path of the loops around the call, a root nothing compiled placed (the page's own component, an `island`) takes an empty call path, and the `RenderSession`'s used-set settles repeats, so the same page renders to the same ids on every request. Ids equal the Hono reference's, including roots. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element. The splitmix64 counter is gone from the runtime.

An interactive component that renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node) is now an independent root, as on Hono: no `bf-h` / `bf-m`, a root marker, a `bf-p` of its own and `bf-call` naming the call site. A signal, a memo or a value read from one given to an independent root fails the render, and so does a function the caller wrote or a host passes; the compiler still reports BF121 where it can prove the crossing. A server component's loop row names its instance below the host's slot scope. The index of a `.filter().map()` row (its explicit index parameter and the index it hashes into a component's scope id) is its place among the kept rows, not in the source array, as in JS.

**Breaking, host API.** The runtime always mints; a host can no longer name a scope id.

- `RenderSession::next_rand_hex6` is removed. A host that wrote a root's markup by hand mints its id with `session.mint_root("Name")` (the document unit, an empty call path, the next occurrence of the name in this session). A host that renders through compiled templates needs neither: the component's own template mints its root id.
- `BfInstance::root(session, scope_id)` is now `BfInstance::root(session)`; drop the id argument (and the `format!("{component}_{}", session.next_rand_hex6())` that built it). `scripts_html`-style readbacks pass nothing either.
- The `bf-render` payload's `scope_id` is optional: absent or `null`, the runtime mints the root id; a string pins it (conformance fixtures that spell `<Name>_test`).

Upgrade `barefootjs` together with the compiler and rebuild your templates: compiled templates now start with `{% set bf = bf.client_root('Name'[, unit]) %}` / `{% set bf = bf.server_root('Name'[, unit]) %}` after their seeds and wrap component loops in `bf.row_push(key)` / `bf.row_pop()`, so a template built by an earlier version renders without a scope id. A hand-written template that calls `bf.render_child` starts with `{% set bf = bf.client_root('Name') %}` (or `server_root`) too, or its scope id is empty.

The axum example app shows the new shape (`integrations/axum/src/render.rs`).
