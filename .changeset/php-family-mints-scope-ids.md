---
"@barefootjs/php": minor
"@barefootjs/twig": minor
"@barefootjs/blade": minor
---

Twig and Blade renders no longer put a random suffix in a component's `bf-s`. The PHP runtime (`@barefootjs/php`) mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md; `Barefoot\ScopeId`, held to the shared golden vectors by `tests/test_scope_id_vectors.php`): a component placed by a compiled parent takes its host's slot scope and the row path of the loops around the call, a root nothing compiled placed (the page's own component, an `island`) takes an empty call path, and a per-render used-set settles repeats, so the same page renders to the same ids on every request. Ids equal the Hono reference's, including roots. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element. `random_bytes` / `random_int` suffixes are gone from the runtime.

An interactive component that renders in another unit than the component that rendered it (a child written inside a `<Region>` or a `data-bf-permanent` node) is now an independent root, as on Hono: no `bf-h` / `bf-m`, a root marker, a `bf-p` of its own and `bf-call` naming the call site. A signal, a memo or a value read from one given to an independent root raises a `TypeError` at render, and so does a function a host passes; the compiler still reports BF121 where it can prove the crossing. A server component's loop row names its instance below the host's slot scope. The index of a `.filter().map()` row (its explicit index parameter and the index it hashes into a component's scope id) is its place among the kept rows, not in the source array, as in JS.

**Breaking, host API.** The runtime always mints; a host can no longer name a scope id. `$bf->_scope_id(...)` is for the runtime and tests only, and `rand_suffix()` helpers in a host's child renderers are gone. Upgrade `@barefootjs/php` together with the compiler and rebuild your templates: compiled templates now start with `bf.client_root('Name'[, unit])` / `bf.server_root('Name'[, unit])` (Twig) or `$bf->client_root(...)` / `$bf->server_root(...)` (Blade) after their seeds and wrap component loops in `row_push(key)` / `row_pop()`, so a template built by an earlier version renders without a scope id.

- A page root: create the `BarefootJS` and render. Do not call `_scope_id(...)` or build a suffix with `random_bytes`.
- A hand-written child renderer registered with `register_child_renderer`: build the child with `$bf->child_of($caller, $props)` (it takes the placement keys, the callback marks (a function the caller wrote is passed as a `CallbackMark` in its place) and the JSX `key` off `$props`, places the child by host scope and slot, row path and unit, and shares the render's script / preload / portal collectors, renderer registry and used-set) and render its template. Do not set the child's scope id, `_is_child`, `_bf_parent` or `_bf_mount`, and do not read `_bf_slot` from the props. `manifestChildRenderer` no longer takes a scope name.
- Several roots in one response, or an island built by hand: share the page's collectors with `$root->shareWith($island)` instead of copying them one by one.
- `$bf->island(name, props)` and the manifest renderers need no change. Two islands of one component are told apart by render order.

The Twig, Blade and Laravel example apps show the new shape.
