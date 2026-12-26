# BarefootJS

JSX → Marked Template + client JS compiler. Signal-based reactivity for any backend.

## Shared Agent Workflows

This file is the repository instruction source for Claude and Codex. Shared skills
live in `.agents/skills/`; `.claude/skills` is a compatibility link, not another copy.

Claude Code sessions use native `AGENTS.md` discovery (v2.1.281 or later, with
the built-in `agents-md` plugin enabled). Older versions are not supported by this
instruction layout. See `CONTRIBUTING.md` for discovery settings and verification;
do not reintroduce a duplicate `CLAUDE.md` or an import bridge.

- For issue implementation or a tracked-limitation fix through a PR, read
  `.agents/skills/implement-issues/SKILL.md`.
- For finishing a PR, CI failures, or Pullfrog review responses, read
  `.agents/skills/polish-pr/SKILL.md`. Creating or undrafting a PR is not completion.
- Before opening a GitHub issue, read `.agents/skills/create-issues/SKILL.md`: most findings
  are a fixture or a comment on a root-cause tracker, not a new issue. For backlog upkeep
  (Triage Lint findings, folding tracker comments, tracker state), read
  `.agents/skills/triage-issues/SKILL.md`.
- Existing component and adapter workflows live in the `barefootjs` and
  `add-adapter` skills in the same directory.

Use the current session's configured model and available tools. These workflows
do not authorize delegation, model changes, or unrelated external writes. They
authorize a merge only where `.agents/skills/implement-issues/SKILL.md` ("Merge")
says so: the maintainer's standing authorization for the PRs it names. Everything
else is merged only when the person said so.

## Reporting and asking the maintainer

The maintainer runs several projects in parallel and does not remember the
conversation. Write every report and question so it can be read cold.

- **Self-contained.** Do not use words that assume the previous message ("earlier",
  "above", "the previous proposal"). A confirmation or question names its subject
  (issue or PR number and title, file name) and gives the background in the message
  itself.
- **A request for a decision has a fixed order:** the problem (what is happening and
  why a decision is needed), then the options (the effect of each), then your
  recommendation with the reason, then the question. Never ask an open question
  without an opinion, and never list options without the problem. Before asking, run
  the four checks in `.agents/skills/implement-issues/SKILL.md` ("Decisions that need
  a person"); they apply to every session, not only the loop.
- **Act first, then report, for small reversible changes:** a fix inside a PR, a
  document cleanup, a merge that does not reach production, a local setting. Share
  what was done afterwards. **Ask first** only for production or anything public,
  deleting data, permissions or cost, anything hard to undo, and decisions that are
  the maintainer's, such as product direction. This rule only decides whether to
  *report before or after* an action the run is already allowed to take; it grants no
  authority. Whether a run may merge is settled by
  `.agents/skills/implement-issues/SKILL.md` ("Merge"): an ordinary run merges a PR
  that it, or a child it dispatched, opened as that section allows, any other PR only
  when the person said so, and a PR the maintainer merges stays theirs.

## Project Setup / Tech Stack

This project primarily uses TypeScript with Go template adapters. Use `bun` instead of `npm` for package management. For CSS, use UnoCSS — note that UnoCSS alpha modifiers do not work with CSS variables, and files must be explicitly included in UnoCSS scanning config.

## Architecture

2-phase compilation: JSX → IR → Marked Template + Client JS.

- `packages/jsx/src/` — Core compiler. Key files: `jsx-to-ir.ts` (Phase 1), `ir-to-client-js.ts` (Phase 2), `analyzer.ts` (reactivity analysis).
- `packages/client/src/` — Client runtime (`createSignal`, `createEffect`, etc.) with DOM runtime under `./runtime`.
- Adapters: `packages/adapter-hono/` (Hono/JSX), `packages/adapter-go-template/` (Go `html/template`), `packages/adapter-erb/` (Ruby ERB), `packages/adapter-pebble/` (Java/Pebble).

See `spec/compiler.md` for the full pipeline architecture, IR schema, transformation rules, adapter interface, and error codes.

## Code Conventions

- **Never parse imports (or any JS/TS syntax) with regex or string matching.** Regexes false-match inside string/template literals and comments, and miss multi-line clauses, trailing commas, and `import type`. Use the established structural patterns instead:
  - **Source files (.tsx/.ts)**: the IR's parsed metadata (`ir.metadata.imports`, built by the analyzer's TS AST walk — see `collectImport` in `packages/jsx/src/analyzer.ts`).
  - **Compiled client JS**: a TS AST walk over top-level statements (`ts.isImportDeclaration` + span-based splicing). Precedent: `packages/jsx/src/combine-client-js.ts` (the deleted `packages/cli/src/lib/resolve-imports.ts` was migrated from regex to AST for exactly this reason before the sites moved onto `@barefootjs/vite` and it went away).
  - Do not add a second parsing library (e.g. es-module-lexer) — `typescript` is already a direct dependency and the AST walk is the repo-wide idiom.
- **Never carry mixed content (JS text + JSX) through the compiler as sentinel-bearing strings, and never splice raw source text into emitted artifacts untyped.** This is the write-side twin of the parse rule above: strings are not structure on the way out either. A placeholder convention (`__BF_JSX_N__`-style) distributes a substitution obligation across every emitter — each consumer that doesn't know the convention is a silent leak (raw JSX in the client bundle; the Stage-3 preamble holes closed by the root-cure PR). Instead: carry mixed content as **structured IR** (see `MapCallbackPreamble` segments, `packages/jsx/src/types.ts`) rendered through a **single door** (`renderPreamble`, `packages/jsx/src/ir-to-client-js/html-template.ts`), and **brand** raw source text by its only legal destination (`TsxSourceText` for JSX-runtime SSR adapters) so misuse is a type error. Emitters that can't host the content declare it (`rowConstruction` on loop plan variants) and the dispatcher refuses loudly. The mechanical backstop is `map-body-no-silent-divergence.test.ts` (every `.map()` body shape must be sound-or-loud; its known-hole set is empty and may only shrink).
- **Template literal text is not an interpolation container.** Keep literal text and expressions in distinct `IRTemplatePart` variants; a literal `${...}` remains text. Carry the parsed expression from Phase 1 and emit it through the existing renderers. See `spec/compiler.md`'s template-part contract and output-context escaping rules.
- **Never add compiler options/hooks for tool-specific output rewriting** (e.g. a rewrite callback on `CompileOptions`). Once such a hook exists it reads as a sanctioned extension point and accretes callers. Tools that need to adjust emitted client JS post-process it themselves with the TS AST walk above; an extra `ts.createSourceFile` parse is acceptable off the build hot path (e.g. `bf debug profile`), not in `bf build`.
  - **Structural lowering registration is NOT this** and is allowed: the `LoweringPlugin` registry (`registerLoweringPlugin` in `packages/jsx/src/lowering-registry.ts`, #2057) lets a package recognize a call and return a **backend-neutral `LoweringNode`** — a structured IR node, never a rewritten output string. Each adapter renders the node in its own syntax, so SSR/CSR parity is enforced once (in the neutral layer), not per plugin. Everything flows through this one registry — userland plugins AND first-party built-ins. A built-in like `queryHref` (whose runtime lives in `@barefootjs/client`) is registered by the compiler as a **default-applied plugin** (`packages/jsx/src/builtin-lowering-plugins.ts`, wired up on load in `index.ts`), NOT as a bespoke recognition branch in each adapter. So adapters have one uniform path with no per-API special-casing to keep in sync. A plugin that returns a raw output string, or an adapter renderer that emits an unmapped helper verbatim, defeats the point — return neutral IR and switch on the helper id.
- **Never reintroduce ad-hoc loop-scope tracking** (a mutated `Set`/`Map`/stack of "names a `.map()`/`.filter()` callback binds"). Six independent versions of this caused their own bugs before #2482 collapsed them onto one shared, immutable `BindingScope` (`packages/jsx/src/scope/binding-scope.ts`), threaded as a parameter/field wherever a live scope answer is needed — `enterLoopRow`/`enterCallback` return a NEW scope rather than mutating, so a caller holding an old reference can't observe a wrong scope. Two consumer classes, never conflate them: **shadow guards** (does an outer const/prop need to be shadowed here?) read `isBound()`/`boundNames()`; **reactivity/slot-ID classifiers** (does this expression need its own patchable per-row slot?) read `valueBoundNames()` — folding a preamble local into the latter double-counts it against its own dedicated slot machinery (a real regression class, not hypothetical). See `spec/compiler.md`'s "`BindingScope`: loop/callback binding resolution" section for the full API and the scope-window rule for adapters. Backstopped by `packages/jsx/src/__tests__/binding-scope-ratchet.test.ts`, a shrink-only ledger of direct uses of the legacy devices — now at its floor; every remaining entry is a justified permanent exception, not debt.

## Testing

See `spec/testing.md` for full testing specification with APIs, patterns, and examples.

| Layer | Verifies | Location | Speed |
|-------|----------|----------|-------|
| Compiler unit | Transformation rules, error codes, analysis | `packages/jsx/src/__tests__/` | ms |
| Component IR | Structure, a11y, signals, classes, event wiring | `ui/components/ui/*/index.test.tsx` | ms |
| Adapter conformance | IR → HTML output per adapter | `packages/adapter-tests/fixtures/` | ms |
| CSR conformance | Client JS → correct DOM output | `packages/adapter-tests/src/__tests__/csr-conformance.test.ts` | ms |
| Runtime unit | Signals, DOM ops, hydration primitives | `packages/client/__tests__/` | ms |
| E2E | User interactions, hydration, visual | `site/ui/e2e/` | seconds |

Quick decision guide:
- **New UI component** → Component IR test using `renderToTest()`
- **Compiler internals** (analysis, error codes, codegen) → Compiler unit test
- **Template HTML output** → Adapter conformance fixture
- **Client JS behavior** → CSR conformance fixture
- **Click/keyboard behavior** → E2E test
- **Which handler calls which setter** (event→setter wiring) → Component IR test via `renderToTest().find(...).onClick`. This verifies the compiler-built dependency *path*, not the runtime value — assert the path here, assert the displayed value in E2E.
- **Static attribute / class / ARIA changes** → Component IR test. Do NOT add an E2E test for static-only changes; that's an anti-pattern (see `spec/testing.md`).
- **Hydration correctness** is a compiler invariant. Fix in `packages/jsx/`, verify with E2E.

`renderToTest` resolution semantics: the framework models the component compiled with NO incoming props. `Record<T, string>[key]` indexed lookups DO resolve (structured `lookup` template part, PR #2000) with **union semantics** — for variant components (`const sizeClasses: Record<Size, string> = {...}` + `${sizeClasses[size]}`), `.classes` contains every case's tokens at once (the framework can't pick a concrete key at IR time); inline ternary classNames union both branches the same way. Literal destructure defaults (`{ size = 'md' }`) DO resolve as the prop's value in attributes, template interpolations, and text expressions (so `findByText` sees the zero-props render); non-literal defaults (arrows, computed) stay as expression text. Assert per-variant tokens with `toContain`; verify concrete single-variant output at the adapter conformance layer. Unresolvable dynamic interpolations (e.g. a `${className}` passthrough) are dropped from `.classes`. Regression pins: `packages/test/__tests__/render-to-test.test.ts` (`Record[key]` + default-prop describes) and `ui/components/ui/button/index.test.tsx`.

Tracked limitations across the compiler, adapters, and runtime live in the **known-limitation registry**: one file per entry under `packages/adapter-tests/limitations/<id>.ts` (format: `packages/adapter-tests/src/limitations.ts`). The registry is the source of truth — not a GitHub label, not an issue. An entry declares only what the limitation IS: `title`, `given` (the input shape; names no adapter), `expected` (what the Hono reference renders — the contract), `actual` (`silent`, or a `by-design` output difference; derived from `diagnostic` otherwise), `reason` (`by-design` only), and `fixtures` (the minimal repros in the corpus, never escape twins). No workflow state, no cause analysis for an un-root-caused gap, no issue/PR references (they rot; git history holds the story). `kind` is the compatibility policy's classifier applied to the behaviour: **`silent`** = output silently differs from the contract (a defect); **`refusal`** = a loud, `/* @client */`-escapable refusal (a capability gap); **`by-design`** = accepted permanent position: refused on purpose (`diagnostic`), or rendered differently on purpose (`actual`, e.g. the client-only render of a server component's child). Adapter-internal declarations (`conformancePins[].limitation`, `renderDivergences[id].limitation`, the scope-gate's `KNOWN_UNDECLARED`) and the real-browser e2e quarantine ledgers (`packages/adapter-tests/e2e/{oracle,mutation,pairwise}-quarantine.ts`, for SSR-vs-hydrated / csr-mount divergences no adapter declaration can express) cite the entry by id; affected adapters are DERIVED from those citations, never declared on the entry. The join is tested both ways (`limitations-join.test.ts`: every pin cites an existing entry listing its fixture; every listed fixture is pinned somewhere) and the entry shape is linted (`limitations.test.ts`). A GitHub issue is for discussing a decision or receiving an outside report; when it becomes an entry + fixture, close it pointing at the file. Work is requested per root-cause **tracker** issue (label `tracker`), not per symptom: attach a new symptom to its tracker as a comment instead of filing an issue (`.agents/skills/implement-issues/SKILL.md`, "Findings outside this PR's scope"). Something that needs an issue-shaped record but has no fixture yet is not a registry entry — write the fixture first.

**A reproducible defect lands as a fixture, not a prose report.** When exploration, review, or debugging turns up a divergence, deliver it as the three-piece set: (1) a registry entry under `packages/adapter-tests/limitations/` (or add the fixture to an existing entry it is an instance of); (2) a conformance fixture asserting the CORRECT output — hand-author `expectedHtml` when the reference adapter itself is broken, and register the id in `generate-expected-html.ts`'s `SKIP_AUTO_UPDATE` so auto-update doesn't overwrite the intent; (3) pins on the broken side (`conformancePins` / `renderDivergences` / the e2e oracle quarantine for hydration-parity gaps / the scope-gate's `KNOWN_UNDECLARED`), each citing the entry id. Graduation = fix the emission, regenerate `expectedHtml` from the fixed reference, delete the pins, and drop the fixture from the entry (delete the entry when its list empties) — at that moment the fixture flips into the fix's regression test. Prose is only for what can't execute: DX observations and "verified faithful" inventories go in a PR description or an issue, not committed documents. (Precedent: PR #2461 — six silent gaps landed as pinned fixtures; the #2460/#2468 fixes then graduated their pins with the fixtures already in place as regression armor.)

**A subset extension merges only with fixtures in the same PR** (`spec/subset-conformance.md`'s change-time coupling rule — TC39's stage-4 analogue). Widening what the compiler accepts — a new `ParsedExpr` kind or field, a catalogue entry (an `array-method` member, a sort-comparator form), or a builtin lowering plugin — means adding at least one conformance fixture (`packages/adapter-tests/fixtures/`) that exercises it in the **same** PR; the feature and its coverage land together, never in separate steps. All four named halves are mechanically backstopped: a new `PARSED_EXPR_KINDS` member or `array-method` union method fails its exhaustiveness pin (`expression-parser.ts`); a builtin lowering plugin and a sort-comparator form are floored the same way (`BUILTIN_LOWERING_PLUGINS` and the pinned `SORT_KEY_*` registries are the denominators; the coverage walk recomputes their numerators as `lowering:<plugin>` / `sort-*` axes). In every case the coverage-ledger floor test (`coverage-map.test.ts`) then demands a covering fixture or a documented allowlist exclusion. Only a *genuinely new extension category* — one no registry anticipates yet — has this written rule as its sole backstop, and the way to honor it is to land the category's registry + floor in the same PR as its first member, not to rely on review (the review-only era already leaked once: `queryHref` shipped with zero fixtures, and the first floored fixture immediately surfaced #2741).

Workflow for editing a UI component:
1. Run `bun run bf docs <component>` (and `bf debug graph <component>` if `"use client"`) for the API surface.
2. Add or update the IR test (red).
3. Edit the component.
4. Re-run the IR test (green).
5. Update `site/ui/e2e/<component>.spec.ts` **only if** user-facing interactive behavior (click / keyboard / hover / hydration) changed.

## CLI

The `bf` CLI (`bun run bf`) MUST be your first reference for component APIs, framework docs, and signal graphs — before reading source files. Run `bf --help` for the full command list.

Required usage:
- Before editing a stateful component (`"use client"`): run `bf debug graph <component>` to understand its reactive structure.
- Reading the source is only acceptable when CLI output is insufficient (e.g. class-composition patterns, internal helpers, `...props` spread behavior).

## Keeping Output Small

Every line a command prints costs tokens for the rest of the session. Before reading
a PR's state, a CI log or a large diff, use the tool in `scripts/agent/`:

| Instead of | Run |
|---|---|
| reading the PR, its checks, reviews and comments one by one | `bun scripts/agent/pr-status.ts <PR>` |
| reading a failed job's whole log | `bun scripts/agent/ci-failures.ts <PR or job URL>` |
| reading a whole diff to find what changed | `bun scripts/agent/diff-brief.ts origin/main...HEAD`, then `git diff ... -- <file>` |

These need only `bun` and `gh` (REST), not `bun install`. Fall back to the raw
command when a tool drops something you need.

**Improve the tools as you work.** When you repeat the same read or filtering, or
most of an output was noise, add or fix a tool in `scripts/agent/` (with a test in
`scripts/lib/__tests__/agent-tools.test.ts`) in a separate small PR. If that is out
of scope now, name it in one line at the end of your report. Such a PR is an
improvement-cycle PR (`implement-issues` "Merge").

## Complexity

[cccc](https://github.com/moznion/cccc) measures every function's cognitive and cyclomatic
complexity (the scope is the shipping TypeScript, `packages/*/src`, minus the tests,
fixtures and build output `cccc.toml` excludes). Install the pinned version (`v1.8.0`, the one
`cccc-baseline.json` records) from a GitHub release binary or with
`cargo install cccc-cli --version 1.8.0`.

- `bun run complexity` — the 20 most complex functions, as a table. Read it before a
  refactoring to find where the next fix would be shortest, and report its before/after
  figures for the touched functions in the PR.
- `bun run complexity:check` — the **ratchet**, run by `ci-complexity.yml` on every PR.
  `cccc-baseline.json` records every function above cognitive 25 with its value. The check
  fails when one of them got more complex, when a new function enters above 25, or when the
  baseline is above the tree (a refactoring lowered a function). It never fails on the
  existing hotspots as they are, so it is a floor that only moves down.
- `bun run complexity:baseline` — regenerate the baseline. This is the only way to change
  it: a PR that lowers a hotspot regenerates it and commits the result; nobody edits it by
  hand, and a function is never added to it to get a PR green. Keep new functions under 25
  and split the ones you touch instead. The command only ever lowers the baseline: it refuses
  to write one in which a function above 25 grew or a new one entered (the same test CI runs),
  or in which a file's above-threshold total went up (a hotspot renamed while it grew reads as a
  new entry plus a stale one, and the file total is what catches it), or one measured with a
  cccc other than the baseline's; `--force` overrides all of these, and the PR says why.

The logic and its rationale are in `scripts/lib/complexity-ratchet.ts`.

A second ratchet in the same workflow guards `spec/adapter-architecture.md`'s rule that Phase 2
does not re-parse IR source text. `bun run ratchet:emit-parse` counts, per function, the calls
to `parseExpression` / `parseLiteralExpression` in the client-JS emitter and the template
adapters, and `ts.createSourceFile` in the adapters. With the type checker it also counts regex
and string search over `JsSourceText`, the type the IR's source-text fields carry
(`IRExpression.expr`, `MemoInfo.computation`, a handler, a loop key, …): `replace`, `match`,
`includes`, `startsWith`, `indexOf`, `split` and the like on that text, `RegExp#test` / `exec`
with it as the argument, and `new RegExp(it)`. The text stays `JsSourceText` through
`trim` / `slice` and a `const`. Passing it through to output untouched does not count. Type a
helper parameter or a local mirror of an IR field that holds such text as `JsSourceText` too,
so the ratchet sees what the helper does with it. It fails when a count grows, a new function
gains one, or the baseline (`emit-parse-baseline.json`) is above the tree. As with the complexity
baseline, nobody edits it by hand: `bun run ratchet:emit-parse:baseline` regenerates it, only
ever lower, and `--force` needs a reason in the PR. Read the parsed tree the IR carries instead
of adding a parser call or a text search; the logic is in `scripts/lib/emit-parse-ratchet.ts`.

The same command also rejects internal references to the public string utility `extractFunctionParams` in compiler and adapter sources, including import aliases and re-exports. Use `FunctionInfo.params` / `typedParams` instead. The ratchet is a scoped check, not proof that every helper reachable from emission is free of parsing; review new helper call paths against the same rule.

## Reference Adapter

`packages/adapter-hono/` is the **reference adapter**. Every fixture's `expectedHtml` is
generated from it, so its output *is* the contract the other eight adapters are measured
against.

When two adapter families disagree about the same question, **Hono's answer is correct by
construction** — not because it is better designed, but because it is the definition. Never
resolve such a disagreement by taking the majority answer, and never resolve it by taking
whichever side is easier to keep: unifying onto the DSL adapters' answer silently redefines
the contract for every fixture at once. (#2753 → #2762 → #2772 is the worked example: a
correct-in-intent collapse of sixteen duplicated row-key decisions took the DSL answer,
changed the reference, and put a regression on `main` that only the fixture-drift job saw.)

The one exception is where Hono is *itself* the broken side — then hand-author the fixture's
`expectedHtml` to the correct output and register the id in `generate-expected-html.ts`'s
`SKIP_AUTO_UPDATE` so auto-update does not overwrite the intent. Say so explicitly when you
do; silently regenerating from a broken reference writes the bug in as the expectation.

**One decision, two implementations, no test comparing them** is the defect family this
repo keeps producing. When you find a decision answered in more than one place, the
deliverable is a single shared implementation the sites call — not an Nth copy that happens
to agree today. A cross-adapter test pinning both families to the same answer for the same
input is what makes the drift visible at all.

## Go Build Cache

Go-template conformance (`bun test`, `fixtures:smoke`, `fixtures:regen`) renders each fixture
by building a throwaway program with `go build -o` inside
`packages/adapter-go-template/.render-temp/`, which is deleted afterwards. Do not switch it back
to `go run .`: since Go 1.24, `go run` keeps every linked executable in `GOCACHE`. Every
fixture's program is unique, so one full run used to add several GB of binaries that are never
reused, and long sessions ran out of disk.

If the disk still fills (a cache left over from before the change, or other Go work), check
`du -sh "$(go env GOCACHE)"` and run `go clean -cache`. It is safe; the next build is only
slower.

## When `main` Breaks

A red `main` is an outage, not a task. **Reverting is the first option to consider**, not the
last: `git revert` the offending merge to get `main` green immediately, then fix forward on a
branch at normal pace. If you choose not to revert, say why in the same breath — "the fix is
one line and verified" is a reason; "I have already started writing the fix" is not.

Do not leave `main` red while a fix PR is written, reviewed and CI'd. That trades an hour of
everyone else's red build for your convenience.

Before merging anything to `main`, establish the fixture-drift answer for the PR's own head:
check `update-expected-html` **by name** on that head. `update-fixtures.yml` runs on every
pull request, stacked or not (it has had no `branches` filter since #2780), whenever the diff
touches one of its `paths`: the compiler, the Hono adapter, the client runtime, or the fixture
corpus and its component sources. Green elsewhere plus a missing drift job is not a pass. If
the diff touches those paths and the job did not run, find out why before merging.

To get the answer locally (before pushing, or when the job did not run), run
`bun run packages/adapter-tests/scripts/generate-expected-html.ts` in a real checkout and
confirm `git status --short` is empty. A worktree with symlinked `node_modules` resolves
`@barefootjs/*` to the primary clone's compiler and measures the wrong tree — either give the
worktree its own `bun install` or use the primary clone.

Before #2780 the job was gated `on: pull_request: branches: [main]`, so a stacked PR never
ran it. That gap is how #2762's regression reached `main`: it was a stacked PR, the drift gate
structurally could not see it, and nobody ran the generator by hand. The drift gates stay
ungated under the stacked-PR policy below. They are part of its light set, not its heavy set.

## CI on stacked PRs

A stacked PR (base is another PR's branch, not `main`) runs only a **light set**. The full
matrix runs on **main-based PRs**, so each layer of a stack gets full CI when it becomes
mergeable into `main`, not while all five layers are open at once. Without this, a 5-deep
stack queued 120+ workflow runs and saturated the shared runner pool.

- **Light set** (every PR, stacked or not): the generated-artifact drift gates
  (`update-fixtures.yml`, `update-meta.yml`, `update-doc-snapshots.yml`,
  `update-api-reference.yml`, `update-adapter-docs.yml`), `ci-lint.yml`, `ci-docs.yml`,
  `ci-compat.yml`, `ci-complexity.yml`, and the unit/IR jobs of `ci.yml` (`test (*)`,
  `test-ui`).
- **Heavy set** (main-based PRs only): every other `pull_request` workflow (the per-adapter
  `ci-*.yml`, the integration e2e workflows, `ci-cli`, `ci-form`, `ci-jsr-check`,
  `ci-smoke-publish`, `benchmark.yml`, …) via `branches: [main]` on the trigger with the
  **default** activity types, plus `ci.yml`'s browser jobs (`e2e-site-core`,
  `fixture-hydrate`, `e2e-site-ui`), because `ci.yml` also carries light jobs. Every heavy
  job carries the same job-level `if` (`HEAVY_JOB_IF` in `scripts/lib/heavy-gate.ts`): it
  runs for a main-based PR and, in a GitHub native stack, for the bottom and top layers only
  (below). `changeset-check.yml` was main-only already, for its own reason (see its trigger
  comment), and carries no such `if`. `pkg-pr-new.yml` is outside both sets: it is opt-in by
  label.
- The classification lives in `scripts/lib/heavy-gate.ts` (`EVERY_PR_WORKFLOWS`,
  `CI_YML_LIGHT_JOBS`, `HEAVY_JOB_IF`, `MAIN_ONLY_UNGATED`). The lint in
  `scripts/lib/__tests__/heavy-gate.test.ts` fails on a `pull_request` workflow that is
  neither listed as light nor main-only, and on a heavy job without `if: <HEAVY_JOB_IF>`. So a
  new adapter's `ci-<name>.yml` must carry `branches: [main]` and that `if` on each job. The lint runs as `heavy-set-lint` in
  `ci-heavy-gate.yml` and in `ci.yml`'s `rest` group.

**Retargeting is the dangerous edge, and `ci-heavy-gate.yml` makes it loud.** When the
bottom PR merges, GitHub deletes its branch and retargets the next PR onto `main` without a
push. The default types (`opened, synchronize, reopened`) fire nothing on that, so the heavy
set never runs on that head. The gate job `heavy-ci-ran` runs on those three types plus
`edited`, for base `main` only. It passes when a heavy-trigger event with base `main` has
fired for this PR at the current head SHA. That is either the current event, or an earlier
gate run on the same SHA whose `run-name` records such an event. Otherwise it fails with
"Heavy CI has not run on this head against main — push (e.g. merge main into this branch)
to trigger it." It asserts that heavy CI *ran*; the heavy workflows report pass or fail
under their own names. That event is the one that starts every main-only workflow, with
GitHub applying each workflow's own `paths` filter. So the gate covers `changeset-check.yml`
too, and needs no per-workflow list and no path matching of its own.

**Operational rule:** after a stack's base layer merges, push the next layer (merge `main`
into it, or rebase onto `main`) so the heavy set runs against `main`. Closing and reopening
the PR also works. `heavy-ci-ran` stays red until then. Do not merge a PR to `main` while
`heavy-ci-ran` is red or missing. The gate's only evidence is its own earlier runs, so it
also goes red on the first title or body edit of a main-based PR whose heavy CI ran before
the gate existed, or whose gate runs have aged out of Actions run retention. There the red
does not mean heavy CI is missing on that head, and the same push clears it.

**GitHub's native stacked pull requests are not branch-based stacks.** A PR that belongs to a
GitHub stack (the stack UI or `gh stack`) runs every `pull_request` workflow as if it targeted the
stack's base, so `branches: [main]` matches every layer, and the checkout is the stack applied onto
`main` (a chain of merge refs). `github.base_ref` is still the PR's own base. When a PR joins a
stack GitHub fires the `stacked` action: the heavy workflows (default types) run on it,
`ci-heavy-gate.yml` (explicit `types`) does not (#3480).

Left alone, that runs the heavy set on every layer, which is the cost the light/heavy split
exists to avoid. `HEAVY_JOB_IF` keeps it to two runs per stack:

- **Bottom layer** (`pull_request.stack.position == 1`, base `main`): its own changes against
  `main`, the next thing to merge. When it merges, GitHub rebases the layers above onto `main`
  (a push), so the new bottom gets its own heavy run without a manual push.
- **Top layer** (`position == size`): the whole stack applied onto `main`, which is what lands
  when the stack is merged from the top, and which covers every middle layer.
- **Middle layers**: the light set only.

`heavy-ci-ran` passes on any layer of a stack based on `main`, saying which of the three it is
(it cannot see the `stacked` event that ran the heavy set), and refuses any event whose effective
base (the stack base, else the PR base) is not `main`. A middle layer merged on its own (not as
part of the stack) was covered only by the top layer's run, against the layers above it too. A
branch-based stack (base is another PR's branch, no `stack` field) behaves as described above.

**Do not add `edited` to heavy workflows, or a job-level `if` that skips edits** (the stack
position `if` above is not one: it never depends on the activity type, and a layer it skips is
a middle layer, which the top layer's run covers). Title and
body edits must not re-run the heavy set, and a skip-on-edit `if` is worse: a skipped job
posts a check run under the job's name that counts as success, and GitHub keeps the most
recent check run per name on a commit. So an edit after a failed run would replace the red
result with a green skip, and skipped also satisfies a required status check. The gate
avoids that. It is one job with no job-level `if`, and it recomputes its answer from the
Actions API on every event, so an edit re-derives the same verdict instead of posting a
placeholder. Its concurrency group (`ci-heavy-gate-<PR>`) cancels only older gate runs.

To get heavy results on a stacked PR early, dispatch the workflow against the PR's branch.
The adapter workflows and `benchmark.yml` have a `workflow_dispatch` trigger; for the
adapter workflows it runs the full data-point tier.

## Git Commit

Every commit MUST end with `Co-authored-by:` trailers for **all** participants other than the git author. Place them as the final lines of the message — no blank line or trailing content after them, otherwise GitHub will not recognize them.

List one line per participant, in this order:

1. **The implementer** — the AI that wrote the code (you). Use your model name from the system prompt.
   Use the actual model identity, not a model hard-coded in a workflow. For Codex,
   include both Codex and the model in the name, with `<noreply@openai.com>`;
   for Claude use `<noreply@anthropic.com>`.
2. **Other collaborators** — any other AI that directed, reviewed, or co-implemented the change in this session, and any human collaborator who is not the git author. One trailer per participant.

Never skip step 1, regardless of environment (local, Web, IDE). If you cannot identify your model name from the system prompt, ask the user before committing rather than omitting the trailer.

Preserve the configured git author; do not impersonate another agent or overwrite
the user's identity to match a workflow. If the environment supplies an AI author
(including Claude Code Web), inspect `git log --format='%an <%ae>'` and ask the user
to choose the human collaborator before the first commit. Use the available
question mechanism, not a Claude-specific tool requirement. Remember the choice
for the session and add that human as a co-author on every commit. When the human
is already the git author, do not duplicate their identity in a trailer.
