---
"@barefootjs/erb": minor
---

ERB: scope ids follow the position-only contract of spec/scope-ids.md, so `bf-s` ids equal Hono's and two renders of one page are byte-identical. The runtime no longer draws `rand(1_000_000)` suffixes, and it ports `fnv1a32`, the id mint and the per-render used-set as `BarefootJS::ScopeId` (`lib/barefoot_js/scope_id.rb`), held to the shared scope-id vectors by `test/scope_id_vectors_test.rb`.

A `"use client"` child written in another unit than its host (inside a `<Region>` or a `data-bf-permanent` node) or rendered by a server component is now an independent root: it takes a scope id of its own, no `bf-h` / `bf-m`, `bf-r`, a `bf-p` of its own and `bf-call` (the call site), as on Hono. A server component in a loop row names its instance below the host's slot scope. A prop that cannot be sent to an independent root (a function, a signal, a memo) raises a `TypeError` at render time when the compiler could not prove the crossing (BF121).

**Breaking, host API.** A host no longer states a scope id. Compiled templates name their instance first (`bf.client_root(...)` / `bf.server_scope(...)`, emitted by the compiler), and the runtime derives the id from where the instance sits, so the compiler and `barefoot_js.rb` must be upgraded together.

- A page root: create the `Context` and render. Do not call `bf._scope_id(...)` or build a suffix with `rand`; `_scope_id` only pins an id in a test.
- Several roots in one response: call `bf.new_root` for each (it shares the page's scripts, child renderers, portal collector and used ids) instead of `Context.new` plus copying those collectors.
- A hand-written child renderer registered with `register_child_renderer`: build the child with `caller.child_context` and render its template. Do not set the child's scope id, `_is_child`, `_bf_parent` or `_bf_mount`, and do not read `_bf_slot` from the props: the runtime strips the placement keys and the template names itself from them.
- `bf.island(name, props)` and the manifest renderers need no change. Two islands of one component are told apart by render order.
