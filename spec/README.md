# Specifications

Design and conformance specifications for the compiler, adapters, and runtime. These are
normative documents for contributors and adapter authors; user-facing docs live under
`docs/core/`.

- [`compiler.md`](./compiler.md) — the full pipeline architecture, IR schema, transformation
  rules, adapter interface, and error codes.
- [`router.md`](./router.md) — the router and `<Region>` page-lifecycle boundary design.
- [`async.md`](./async.md) — the async value model (`createQuery`, `createMutation`, the
  `http` request descriptors); design draft, not yet implemented.
- [`subset-conformance.md`](./subset-conformance.md) — the JSX/expression subset the compiler
  accepts, and the oracle-conformance policy that keeps adapters faithful to it.
- [`testing.md`](./testing.md) — the testing specification: layers, APIs, and patterns.
- [`adapter-architecture.md`](./adapter-architecture.md) — the target architecture for SSR
  adapters, and the reference shape every adapter implements.
- [`dsl-adapter-shared-lowering.md`](./dsl-adapter-shared-lowering.md) — design note (#3426):
  which functions the eight DSL template adapters duplicate, which of them are one
  semantic decision spelled eight times, and the follow-up work to share them.
- [`server-value-evaluation.md`](./server-value-evaluation.md) — design note (#4159): who
  decides the value of each signal seed, memo and const the server render reads, the step
  kinds, the strict evaluator, the shared refusal rule and the ledger test that holds every
  template adapter to "a value or BF101".
- [`js-primitive-semantics.md`](./js-primitive-semantics.md) — design note (#3824): one
  Phase-1 decision per JS primitive operation (native operator or runtime helper), the
  shared helpers, and the vectors that pin them on every runtime.
- [`callback-fidelity.md`](./callback-fidelity.md) — callback-body fidelity across backends.
- [`template-helpers.md`](./template-helpers.md) — the language-independent, JS-normative
  spec for the pure template helpers every adapter ships.
- [`scope-ids.md`](./scope-ids.md) — how a server render mints `bf-s` scope ids:
  deterministic, position-only, unique in the document the router assembles (ids carry
  the unit — region, permanent node — they were minted in), with shared vectors and one
  cross-adapter test that holds every adapter to the same ids as Hono.
- [`slot-unification.md`](./slot-unification.md) — the hydration slot/claim design
  (`bf-s` scopes, claim infrastructure). [`slot-unification.ja.md`](./slot-unification.ja.md)
  is a Japanese overview of the same design.
