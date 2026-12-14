# Server-Value Evaluation: Every Server Read Is a Value or a BF101

Design note for #4159 ("Server-side seed/memo/const evaluation is fail-open"). It
answers one question: when a template adapter renders a component on the server, who
decides the value of each signal seed, memo and const the markup reads, and what happens
when nobody can?

> **Agreed target, landing in stages.** The seed plan classifies every step.
> The adapters still use lenient stash seeds for `unread` and `refuse`, and the six
> existing refusal passes still emit their diagnostics. Section 8 tracks the remaining
> enforcement work. Section 7 records the historical S4a measurements at `08909d73d`.

Terms:

- **Server read**: a value the server-rendered markup reads (text, an attribute, a loop
  source, a condition, a child-component prop). `walkServerReads` is the one walker that
  answers "does the server render read this name?".
- **Seed**: the initial value of a `createSignal` or `createMemo`, and the value of a
  component-body `const`, as the server render needs it.
- **Step**: one entry of the SSR seed plan (`computeSsrSeedPlan`,
  `packages/jsx/src/ssr-seed-plan.ts`): one signal, memo or prop-derived value, with the
  kind that says how the server obtains it.
- **Adapter**: a template adapter (blade, erb, go-template, jinja, mojolicious, pebble,
  rust, twig, xslate). Hono and the CSR engine run the JS and are not adapters in this
  sense.

## Decisions in this note

1. **One contract.** For every adapter, every value the server render reads is either
   the correct value or a BF101 compile error. A wrong value or a silently missing one
   is a bug, never a documented limitation.
2. **The step kind is decided once, in the shared layer.** The plan's kinds become
   `env-reader`, `derived`, `static`, `unread` and `refuse`. `opaque` is removed.
3. **Static evaluation is strict.** Only a value the evaluator can prove feeds a
   `static` step. The lenient mode stays for stash defaults.
4. **Lowering is not speculative.** When an adapter lowers a `derived` step and its
   emitter refuses, the refusal stays. The five rollbacks go.
5. **Go's constructor rule is general.** A constructor value that falls back to the
   zero value while the template reads the field is a BF101.
6. **A ledger test holds all of this.** For every fixture and every adapter, every
   server-read step ends as a value, as lowered text, or as BF101. Its known-hole set
   only shrinks.
7. **The 107 steps the plan cannot classify and adapters compile today become
   `derived`, not `refuse`.** Section 7 has the measurement; this is the one decision
   the measurement forced.

## 1. The contract

A server render of a component reads values: `{count()}`, `class={classes}`,
`items().map(...)`, `<Child v={expr} />`. For each such read, every template adapter
must produce what Hono produces, or refuse to compile with BF101 and a reason.

Today that holds only where an adapter happens to refuse. Five routes produce a wrong or
missing value without an error (the findings table of #4159): the static evaluator
returns a value for an expression it did not evaluate; a seed the adapter cannot lower
is dropped (the DSL rollbacks); a constructor value falls back to the zero value (Go);
an unlowerable plan step keeps the lenient stash seed; and a few
sibling routes (markup const inlining, the nested-arrow rewriter) substitute names that
are not what the source meant.

The fix is not a second checker beside the emitters. It is making the one place that
decides, decide completely, and making each adapter's refusal count.

## 2. The decision, made once

`computeSsrSeedPlan` produces one step per signal, memo and prop-derived value. Each
step has exactly one kind:

| Kind | Meaning | Who acts |
|---|---|---|
| `env-reader` | A signal whose seed is read from the host environment (cookies, request data). The plan carries its reader descriptor with method names as a JSON array. | The adapter emits its reader. |
| `static` | The plan carries the strict JSON seed. Previously constant seeds containing JS `undefined` use the stash’s lossless undefined-member encoding, marked on the step. | The adapter seeds the value and lowers nothing. |
| `derived` | A supported shape whose free names are all in scope. | The adapter lowers the expression. Its emitter may refuse. |
| `unread` | An unlowerable seed has no transitive server read (`walkServerReads`). | The adapter keeps the stash seed where it already uses one. |
| `refuse` | An unlowerable seed with a reason and a declaration location when available. | The adapter keeps its existing fallback. S5a-5b will record a BF101 for each refused declaration across the template adapters. |

From metadata alone, `computeSsrSeedPlan` classifies unlowerable seeds as `refuse`
using the cause table below. The compiler settles that plan on the live render IR.
The walk records server reads on `static` and `derived` steps and classifies the
remaining seeds as `unread` when unreachable. A read seed with a proven static value
becomes `static` as before. A seed that remains `refuse` takes the first legacy
pass reason attributed to its declaration, if any.

| Internal cause | Default reason |
|---|---|
| `block-body` | `statement-body` |
| `out-of-scope-free`, `unanalyzable-free-set` | `unbound-name` |
| `unsupported-shape`, `empty-init`, `elided-getter` | `unsupported-shape` |

The exact cause stays internal to metadata classification. The widening pass retries
`out-of-scope-free` specifically. The legacy reasons, in precedence order, are
`operator`, `uninlinable-call`, `array-element`, `iife`, `inherited-const`, and
`prop-default`. Adapter fallbacks for hand-built IR use the metadata-only plan and
therefore lack render-based classification.

S5a-5a preserves the classifications reached by the compiler at the start of
the change. The S4a inventory proposed outcomes before the strict folds and scope
widening landed. The form summary memos now settle as `static`, the data-table
filter and selection memos as `derived`, and the calendar boundary memos as
`refuse: statement-body`. The ledger keys are source and binding identities, so
the new refusal reasons do not change the hole files.

**Refusals without a step.** Some of today's BF101s have no declaration in the plan.
Examples include a const IIFE, a const inherited from a parent, a prop default applied
nowhere, and an unsupported operator in an inline child prop
(`<Child v={a.localeCompare(b)} />`). The legacy passes still emit these diagnostics.
When they are consolidated, the unit of refusal is a source expression. A site refusal
carries the same record as a step refusal, with no step attached. Each pass is retired
only when tests pin its site refusals, including the inline child-prop operator, on the
unchanged message.

### The strict evaluator's invariant

`evaluateSeeds(metadata, { strict: true })` in `packages/jsx/src/ssr-defaults.ts`
returns a value only for what it evaluated. It returns `UNRESOLVED` for:

- a prop read, an unresolved operand (including the left of `??` and `||`), a module
  `let`, a mutated binding;
- a function value, except that a memo's own computation arrow is unwrapped once;
- a function stored as an object member or array element, which becomes an
  `UNRESOLVED` hole inside a container that keeps its evaluated shape, so siblings stay
  readable.

`UNRESOLVED` is the evaluator's universal unknown: every operation propagates it, so no
operation can turn it into a known value. A container holding a hole is not a complete
value (`holdsUnresolved`), and the plan cannot classify it as
`static`. Only the strict mode feeds the plan. The lenient mode stays for
`extractSsrDefaults`, where "the value when the caller passes nothing" is the intended
meaning (prop defaults and the pre-seed of a `derived` step, which the template
overwrites), and declarations the render never reads. Until S5a-5b, the stash fallback also covers
`refuse` steps. The new folds enter the emitted stash through a proven static step.

Strict evaluation admits same-type relational comparisons on finite numbers and strings,
`void` of an evaluated operand, and the finite numeric results of `Math.round`, `floor`,
`ceil`, `trunc`, `abs`, `min` and `max` on the global Math object. A resolved array
also supports a mapping arrow that ignores its parameters. The existing expression-bodied
single-element mapping remains supported. A prototype member outside this vocabulary is
unresolved. An inherited-key BF101 therefore remains attributed to its declaration.

## 3. The division of labour

- **The shared layer decides** read-ness (`walkServerReads`), the static value (the
  strict evaluator), and name binding (which free names are in scope for a lowering).
  It holds no adapter names and no per-adapter capability table.
- **The adapter's emitter is its capability declaration.** Each adapter lowers the
  expressions it has a form for and records BF101 for the rest. Per-adapter loud gaps
  are acceptable: a `refusal` entry in the limitations registry, pinned on the adapters
  that refuse. A silent gap is not.
- **A refusal while lowering a server-read step is kept.** Today blade, twig, pebble,
  rust and jinja truncate `ctx.errors` back to where it was before the attempt
  (`ctx.errors.length = errorsBefore; continue` in each `memo/seed.ts`), so a step the
  emitter refused is dropped and the template reads an unset name. ERB, mojolicious and
  xslate already keep the refusal, and that is the rule for all eight DSL adapters. One
  shared function in the DSL base walks the plan's `derived` steps and calls each adapter's two hooks
  ("lower this expression", "spell this assignment"). Adapter specifics stay in the
  hooks. If the eight copies are too different for one change, the shared function lands
  first with the five rollback adapters and the other three follow.
- **Go's constructor.** The Go adapter computes constructor values by shape matching.
  Its one existing idiom, "the bake failed and the template reads the field, so BF101"
  (`refuseUnbakeableDerivedObjectLiteral`, `props/ctor-field-inits.ts`), is generalized
  to every constructor value: a field the template reads whose value fell back to zero
  is a BF101.

Hono and CSR are unchanged by any of this: they run JS and never consult the plan. The
CSR template's own binding gaps are a separate tracker (#4160).

## 4. The ledger

`packages/compat/src/__tests__/server-value-ledger.test.ts`. For every fixture in
the corpus and every template adapter (the list comes from the adapter registry, not
from a hand-written array), compile only, and for each server-read step assert exactly
one outcome. A BF101 settles only the declaration that produced it.

On the eight stash adapters, `seeded` means the compiler wrote a value for the
declaration into the component's emitted `ssrDefaults`. On Go it means the
constructor selected a value for the static declaration before its zero-value fallback.

- `static`: the seed value is present;
- `derived`: the adapter reports that it lowered the step, or its emitter refused with a
  BF101 attributed to that declaration. The shared adapter base keeps a
  per-compile record (`serverValueSettlements`, keyed by component, origin and name) that
  the seed paths fill, so the test never matches template text;
- `refuse`: the final errors contain the recorded BF101 object. The seed emitter
  supplies its identity directly; the six refusal passes match its declaration
  by location or diagnostic owner. Rolled-back diagnostics count as dropped;
- The ledger ignores `unread` steps.
- any required outcome that is missing is a hole.

Known holes are a per-adapter, shrink-only set declared in each adapter's own package,
not in the shared test. A new adapter starts with none and adds none. The set is empty
when the last step of S5 lands. The ledger follows the pattern of
`map-body-no-silent-divergence.test.ts`.

**What the ledger does not prove.** It accounts for every server read; it is not a value
check. It cannot see a lowering that was recorded and still renders an empty or wrong
value, and it does not look at reads outside the plan (inline child props). Value
correctness stays with the render comparison that already exists: each fixture is
rendered by every adapter and compared with Hono (`jsx-runner.ts`), and the matrix of
section 7 puts every position and shape through it, including the child-prop position.
Where Hono is still wrong, the fixture carries a hand-verified expectation. The
`ui/` and `site/` components are compiled by the ledger but rendered nowhere in this
suite, so for them the ledger is the only check; section 7 says what that means for the
compatibility baseline.

## 5. Out of scope

- **Hono and the CSR engine.** They evaluate JS. A server-value bug there is a different
  bug.
- **CSR template binding (#4160).** How the client-side-rendered template binds names is
  tracked separately.
- **Accepting new shapes.** This note makes the existing gaps loud. Lowering more shapes
  is a per-adapter feature, one registry entry at a time.

## 6. Sibling routes

Two routes put a wrong name in the output without going through the plan; both are in
scope because the contract is about the output:

- **Markup const inlining (#4045).** A component-body const inlined into markup must
  keep the value the source gave it, including module-level property writes
  (`O.k = 2`) the analyzer does not record today.
- **The nested-arrow rewriter** (`substituteDestructuredFields`) substitutes a
  destructured field for the name it came from and must stop at a binding that shadows
  it.

Reassignment of a component-body binding (`x = expr`, `x += expr`) is supported in
straight-line top-level code by versioning the binding in the analyzer. Writes anywhere
else stay refused under `body-statement-write-read-as-declared`.

## 7. Measurement

Two instruments produced the numbers below. Both are in the tree and re-runnable.

**The matrix** (S3, `packages/adapter-tests/src/server-value-matrix.ts`,
`bun run scripts/generate-server-value-matrix.ts`): generated fixtures
`server-value-<position>-<shape>` crossing five positions (signal seed, memo body,
component const, module const, child prop) with the shapes above (`props.x ?? 'd'`,
`props.x.length`, `Math.max(...)`, a module const member, a module helper call,
`S.at(1) || 'none'`, a method outside the vocabulary, `typeof`, and others). Each cell
is declared in the registry: loud cells as `refusal` pins, silent ones as
`renderDivergences` under a `silent` entry. Three cells are withheld
(`method-out-of-vocabulary` in child-prop, memo-body and signal-seed): the method is
loud on some adapters and silent on others, and the registry cannot give one fixture
both owners. They return as loud pins when S5b and S5c make every adapter loud.

**The historical shadow report** (S4a) classified the former `opaque` steps and
recorded which adapters emitted BF101 per source file. The current command,
`bun run packages/adapter-tests/scripts/server-value-plan-report.ts`, reads the settled
plan and reports per-source adapter acceptance for its refusals. The S4a report counted
the following steps across the adapter-test fixtures, UI and site components:

| | Steps |
|---|---|
| `opaque` steps | 355 |
| classified `unread` | 58 |
| classified `static` | 69 |
| classified `refuse` | 228 |
| of which reason `unresolved` | 199 |
| of which `operator` / `uninlinable-call` / `array-element` / `inherited-const` | 16 / 6 / 6 / 1 |

Of the 199 `unresolved` steps, 92 are in a source that already gets a BF101 today. The
other **107 compile without error on at least one adapter, and 77 of them on all nine**.
They are real components: charts, the calendar, data-table, the social messages demo,
`ui/` building blocks, plus fixtures. This is a **compile-acceptance inventory**: the
report does not render, so it says nothing about whether those compiles produce the right
value. The report also attributes a BF101 to every refusal row of its source file, so a
source with one BF101 hides which declaration caused it.

| Cause the plan could not lower | Steps (of the 107) |
|---|---|
| the memo or seed body is a block (`() => { const parts = []; ... }`) | 39 |
| a free name is a module-level data const, a module helper, or a component-body const the plan does not put in scope | 62 |
| a shape the plan does not recognise (`new Date(...)`, `(void 0) ?? 'a'`, ...) | 6 |

**The decision taken.** Turning every `unresolved` step into `refuse` would newly
reject 107 shapes that compile today, some unknown share of which render correctly. That
is not a fix; it breaks working components to reach a classification. The design
therefore treats these steps as `derived` with a **widened plan scope**: block bodies are walked, and module
data consts and helpers become names the plan binds. An adapter that has no form for
the widened shape then refuses through its emitter (section 3), which is the same
outcome as any other `derived` step. Only what stays outside the widened scope after
that is `refuse`.

**The compatibility requirement.** A compile that succeeds today keeps succeeding, unless
the value it produces is wrong. Widening the scope does not stop an emitter from
refusing, so some of the 107 will start to refuse on some adapters. S5a classifies every
such pair (declaration, adapter) before the PR is ready, and each is one of two things:
a **previously silent wrong value**, where the new BF101 is the fix and the registry
entry moves from `silent` to `refusal`; or a **regression**, where a correct render is
lost and the emitter or the scope is fixed instead. Where the declaration is in an
adapter-tests fixture, the render comparison decides which; for `ui/` and `site/`
components, which no suite renders, S5a renders the affected component on the adapter
once by hand and records the result in the PR body. The fixture runner returns as soon
as a pinned diagnostic is found and never renders, so the evidence has to be captured
before the pin goes in: S5a renders the declaration on the pre-S5a revision with the same
inputs and compares it with the Hono reference (or a hand-verified expectation). That
comparison is what separates an existing wrong value from a newly rejected correct
render. Nothing is accepted on the ground that it "probably" rendered right.

What this changes in the plan of work: S5a is larger than first sketched (the plan
scope widens, not just a relabel), and the refusals S5a introduces are the 16 + 6 + 6 + 1
steps whose reason a pass already names, plus the `unresolved` steps still outside the
widened scope. Any refusal S5a introduces that is not in the shadow report is a bug in
S5a.

## 8. Status

| Piece | State |
|---|---|
| Strict evaluator (`evaluateSeeds(..., { strict })`, registry entry `static-seed-fallback-over-unresolved`) | landed |
| Nested props destructuring refused (S1b) | landed |
| Generated matrix and its declarations (S3) | landed; three cells withheld |
| Shadow classifier and corpus report (S4a) | superseded by the settled plan and plan report |
| This note | this PR |
| Static seed steps, strict vocabulary and the shrink-only ledger (S5a-1 to S5a-3) | landed; the plan carries the value for stash adapters and records server reads on static and derived steps |
| Derived seeds over module literals and earlier memos (S5a-4) | the eight DSL templates consume the substituted expression in dependency order |
| Settle the seed plan and remove `opaque` and the shadow (S5a-5a) | landed with template output and diagnostics preserved |
| Emit a BF101 for each `refuse` step across template adapters (S5a-5b) | planned |
| Remove the five DSL rollbacks; one shared `derived` walker (S5b) | not started |
| Go constructor rule (S5c) | not started |
| Fold the six refusal passes into `refuse` reasons (S5d) | not started |
| Sibling routes: markup const inlining, the nested-arrow rewriter, reassignment support | not started |
| Graduate the `silent` registry entries of this class | not started |

When S5d lands this table is updated; when the last `silent` entry of the class is
gone, the status line at the top changes to **implemented**.

### Module data in derived seeds

A signal or memo can read a module constant containing literal data. The plan
substitutes its parsed value into the seed. This adds no template binding. Existing module string constants retain their
compile-time inlining path. Component bindings take precedence, callback parameters retain lexical scope,
and recorded writes exclude a constant. Literal member, index and length
reads fold before emission. An existing strict result keeps its classification,
including values that the stash cannot represent losslessly.
The analyzer does not yet record module-level property writes such as
`O.k = 2` (#4045). Both substitution and strict evaluation can therefore see
the initializer after such a write. S6a addresses both paths.

A dynamic key outside the literal's own keys (an inherited member name such as
`toString`) reads `undefined` on the template adapters. The declared prop type
is the contract. S5a-4 leaves this behavior in place. A refusal for it belongs
to the S5d/S6 work on key sets.

An available memo declared before a signal can supply its seed. The plan moves
the required memo chain immediately before the consuming signal and preserves
the previous order elsewhere. A forward dependency or cycle keeps its previous
ordering and scope failure. The DSL emitters attempt the newly derived assignment.
If a new candidate exceeds an emitter's vocabulary, its previous stash seed and
ledger hole remain. Pre-existing derived assignments retain their diagnostic
policy. Go continues to use its existing constructor input until S5c-1.
