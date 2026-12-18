# BarefootJS Benchmarks

Performance comparison of **BarefootJS** against **React**, **SolidJS**, and
a **vanilla JS** baseline, measured with the operation set and semantics of
the community-standard [krausest js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
(keyed category), plus an SSR + hydration scenario and a
reactive-primitives microbenchmark.

**A note on intent.** React and Solid are excellent frameworks that we
respect and learn from — BarefootJS's reactivity is openly Solid-inspired.
These benchmarks exist to check that BarefootJS holds its own, not to
diminish anyone. Every implementation here is each framework at its
*idiomatic best* (modeled on the official krausest implementations), the
harness verifies correctness before it accepts a timing, and results are
published as measured — including the ones where BarefootJS loses.

## What is measured

### 1. DOM update suite (`runner/bench-dom.ts`)

The nine krausest keyed operations, driven by real button clicks in
headless Chromium:

| Op | Meaning |
|----|---------|
| create1k | create 1,000 rows from empty |
| replace1k | replace all 1,000 rows with fresh data |
| update10th | append ` !!!` to every 10th label |
| select | highlight one row (class change) |
| swap | swap rows at index 1 and 998 |
| remove | remove one row |
| create10k | create 10,000 rows |
| append1k | append 1,000 rows to 10,000 |
| clear10k | remove all 10,000 rows |

Plus per-framework **startup** (navigation → interactive), **memory**
(JS heap delta for 1,000 rows, after forced GC), and **shipped JS**
(raw + gzip bytes of the production bundle). The memory metric is
sensitive to per-row effect granularity: BarefootJS emits one
consolidated `createEffect` per plain loop row (slot unification row
granularity, `spec/slot-unification.md` §5a), so a compiler change that
splits or multiplies per-row effects shows up here first.

This app exercises the lazy row graph (§9). Its row reads the selection
signal directly (`selected() === row.id`, the same pattern as the SSR app
below); an earlier version went through `createSelector`, an opaque local
whose CALL was the reactive read, which the eligibility gate (§9.4) refused
until the runtime's re-subscribe seam (§9.3a) took over that obligation.
`createSelector` was then removed from `@barefootjs/client` (#3091, no
authored caller besides this benchmark). The lazy row graph is still
exercised through the ordinary primable-signal-getter path.

### 2. SSR + hydration (`ssr/bench-ssr.ts`)

The same 1,000-row table server-rendered, then hydrated:
**server render time** (pure runtime, no browser), **hydration time**
(client-script start → interactive, double-rAF fenced), an
**interactivity gate** (a real click must apply the selection — a
framework that fails gets no timing), and **payload sizes** (client JS and
HTML document, raw + gzip). No vanilla column — there is no meaningful
vanilla hydration story.

### 3. Reactive primitives (`reactive.ts`)

Signal/effect/memo micro-operations, BarefootJS vs SolidJS only. React is
deliberately excluded here: it has no equivalent standalone primitive, so
including it would be a strawman. Because of that, and because it runs
outside a browser, the snapshot below lists it as a table-only appendix
rather than charting it with the other three. Solid's `createComputed` is
used as the synchronous analogue of BarefootJS's `createEffect` (the
file-top comment documents why, with measured evidence).

## Why you can trust the comparison

- **Idiomatic, optimized implementations.** The React app mirrors the
  official krausest `react-hooks` implementation (single `useReducer`,
  stable `dispatch`, `memo`ized row with custom equality, keyed `.map`).
  The Solid app mirrors the official krausest `solid` implementation
  (`<For>`, per-row label signals, `batch`, `createSelector`). Both were
  written against the current upstream sources, not from memory.
- **BarefootJS runs its real pipeline.** The BarefootJS app is a normal
  `"use client"` component compiled by the actual `bf` CLI build — not
  hand-written DOM, not a special benchmark path. What's measured is what
  a user's app ships.
- **Correctness gates.** After every operation the harness asserts row
  counts, ids, labels, selection uniqueness, and swap/remove effects.
  A framework that fails an assertion is reported FAILED with no timing.
- **Keyed-behavior proof.** The BarefootJS smoke test additionally verifies
  by element identity that `swap` moves existing DOM nodes rather than
  rebuilding rows.
- **Same workload everywhere.** All apps share one data generator
  (`apps/shared/data.ts`, krausest's adjective/colour/noun tables) and one
  stylesheet. The SSR bench uses a single fixed `data.json` for
  byte-identical server workloads.
- **Same page everywhere.** Layout is a large share of click-to-frame time
  on a 1,000-row table, so the runner checks that the shared stylesheet
  actually applied before timing an app and reports every op FAILED when it
  did not. This gate exists because the BarefootJS app once linked its
  stylesheet with a root-absolute href that 404'd under the runner's
  `/<app>/` mount, and its whole DOM column was measured on an unstyled
  table (`update10th` read ~1.8x vanilla from the extra layout work alone).
- **Statistics, not single numbers.** Warmup iterations are discarded;
  medians with quartile spread are reported; raw per-iteration data,
  library versions, Chromium version, and CPU model are written to
  `results/*.json`.

## Timing methodology

Measured time = in-page `performance.now()` from the button `.click()`
call to a **double-`requestAnimationFrame` fence** after it — i.e. event
handling, framework work, style/layout, and a produced frame.

Chromium runs with `--disable-gpu-vsync --disable-frame-rate-limit
--run-all-compositor-stages-before-draw`. Without these flags the bare
fence costs ~33 ms (two 60 Hz frames) in this environment, which would
swamp sub-frame operations; with them the bare-fence floor is < 1 ms —
verified by `runner/fence-floor-check.ts`, which you can run yourself.
Between iterations the harness resets state to the operation's
precondition and forces GC via CDP (`HeapProfiler.collectGarbage`).

This is wall-clock click-to-frame timing, not the CPU-trace slicing the
krausest harness uses, so absolute numbers are not comparable to the
published krausest tables — the cross-framework *ratios* under an
identical harness are the meaningful output.

## Running

```sh
bun install
bun run --filter '@barefootjs/shared' build && \
bun run --filter '@barefootjs/streaming' build && \
bun run --filter '@barefootjs/jsx' build && \
bun run --filter '@barefootjs/vite' build && \
bun run --filter '@barefootjs/client' build

bun benchmarks/runner/build.ts          # build all four DOM-suite apps (+ size table)
bun benchmarks/ssr/apps/react/build.ts  # SSR apps (also built on demand by bench-ssr.ts)
bun benchmarks/ssr/apps/solid/build.ts
bun benchmarks/ssr/apps/barefoot/build.ts

bun benchmarks/runner/bench-dom.ts      # full DOM suite (~10 min)
bun benchmarks/runner/bench-dom.ts --quick --md   # reduced iterations, markdown
bun benchmarks/ssr/bench-ssr.ts         # SSR + hydration
bun benchmarks/ssr/bench-ssr-memory.ts  # SSR post-hydration heap
bun benchmarks/reactive.ts              # reactive primitives microbench
```

Every bench accepts `--md` (GitHub-flavored markdown instead of the plain
table); `bench-dom.ts`, `bench-ssr.ts` and `bench-ssr-memory.ts` also take
`--framework=a,b`, and
`bench-dom.ts` takes `--op=x,y`. The `@barefootjs/vite` build is required:
the BarefootJS apps are compiled through its `barefoot()` plugin.

Each bench writes its raw per-iteration data, library versions, Chromium
version and CPU model to `benchmarks/results/` (gitignored):
`latest.json` (DOM), `ssr-latest.json`, `ssr-memory-latest.json`,
`reactive-latest.json`. Those four files feed the snapshot below and the
charts it embeds (`charts/*.svg`, a light and a dark variant each):

```sh
bun benchmarks/runner/update-readme.ts            # rewrite the Results block from results/*.json
bun benchmarks/runner/update-readme.ts --dry-run  # print the block instead
```

The script replaces only the text between the `benchmark-results` HTML
comment markers, rewrites `charts/`, and refuses a `--quick` DOM run. Every
table and chart lists BarefootJS, React, Solid, then the Vanilla JS
baseline, each in its brand colour (`runner/frameworks.ts`).

Per-app Playwright smoke tests (correctness only):
`bun benchmarks/apps/<react|solid|barefoot>/smoke.ts`. The one-off
investigation scripts under `ssr/measure-*.ts` and
`ssr/apps/barefoot/measure-*.ts` are documented in their file headers; they
are not part of the suite.

Chromium is resolved by `runner/chromium.ts`: a pre-provisioned build at
`$PLAYWRIGHT_BROWSERS_PATH/chromium` (the managed dev environment) wins,
otherwise Playwright's own install (`bunx playwright install chromium`).

### CI

Two workflows:

- **`.github/workflows/benchmark.yml`** checks a PR for regressions. It
  builds BarefootJS from the PR and from the PR's base in the same job, runs
  the full DOM suite, the SSR bench and the SSR heap bench for BarefootJS
  alone on each, alternating base and PR over 5 rounds, and posts
  `runner/compare.ts`'s report as a PR comment: base, this PR, the change and
  the run-to-run spread per metric. A timing is marked only when every PR
  round is beyond every base round and the medians differ by at least 5 %
  (1 % for heap); sizes are exact, so any byte is marked. On identical code
  this marks nothing in practice. React and Solid are not run there; how
  BarefootJS compares with them is the Results snapshot below. It runs on
  main-based PRs touching the BarefootJS packages (`client`, `jsx`, `vite`,
  `shared`, `streaming`, `adapter-hono`) or `benchmarks/**`. A timing or heap
  metric with a failed run on either side is shown with ❔ and never marked;
  sizes are exact, so they are still compared from any run that succeeded. A stacked PR (base is not
  `main`) does not run it; dispatch it by hand against the branch when you
  need the numbers early, which compares with `main` (see AGENTS.md, "CI on
  stacked PRs"). Locally:
  `bun benchmarks/runner/compare.ts --base=<checkout of the base, built>`.
- **`.github/workflows/update-benchmark-results.yml`** runs all four benches
  in full weekly (and on `workflow_dispatch`), regenerates the Results block
  below with `runner/update-readme.ts`, and opens or refreshes a PR on the
  `benchmark-results/update` branch with the diff. Review the diff against
  the previous snapshot before merging: single cells swing between runs on
  shared runners, so compare whole columns. With the default `GITHUB_TOKEN`
  the PR gets no `pull_request` workflow runs (so no `heavy-ci-ran`); push
  to the branch to start them, or set the `BENCHMARK_RESULTS_TOKEN` secret
  so the workflow opens the PR as a contributor (details in the workflow's
  header comment).

Two different memory numbers appear in both places, and they are not
comparable: the DOM suite's **memory** row is a heap DELTA around a
client-side create of 1,000 rows, while **SSR post-hydration heap**
(`ssr/bench-ssr-memory.ts`) is the ABSOLUTE heap after hydrating a
server-rendered 1,000-row table. The second isolates per-row hydration
bookkeeping — signals, effects, claim tables — for a DOM both sides already
have, which is why it is the metric the lazy row graph moves most.

## Results

<!-- benchmark-results:start -->
<!-- Generated by `bun benchmarks/runner/update-readme.ts` from benchmarks/results/*.json. Do not edit by hand. -->

Snapshot from one full run on 2026-12-14. Environment: headless Chromium 160.0.8195.19, Bun 1.3.14,
React 19.3.1, Solid 1.9.21, AMD EPYC 7763 64-Core Processor (containerized
CI-class hardware — rerun locally for your own numbers; ratios are the signal, wall-clock
will differ).

### DOM update suite

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="charts/dom-dark.svg">
  <img alt="DOM update suite: median time per operation relative to Vanilla JS, for BarefootJS, React and Solid" src="charts/dom.svg">
</picture>

<details>
<summary>Table: median per operation, ×factor vs Vanilla JS</summary>

| Operation | BarefootJS | React | Solid | Vanilla JS |
|---|---|---|---|---|
| create1k | 76.10 ms (0.98x) | 92.45 ms (1.18x) | 63.35 ms (0.81x) | 78.05 ms |
| replace1k | 75.30 ms (1.10x) | 74.80 ms (1.09x) | 72.50 ms (1.06x) | 68.70 ms |
| update10th | 12.45 ms (0.97x) | 14.25 ms (1.10x) | 11.60 ms (0.90x) | 12.90 ms |
| select | 3.45 ms (1.01x) | 4.50 ms (1.32x) | 3.75 ms (1.10x) | 3.40 ms |
| swap | 16.20 ms (1.13x) | 63.80 ms (4.43x) | 16.00 ms (1.11x) | 14.40 ms |
| remove | 20.25 ms (0.94x) | 21.55 ms (1.00x) | 21.50 ms (0.99x) | 21.65 ms |
| create10k | 879.20 ms (0.91x) | 1020.50 ms (1.06x) | 743.70 ms (0.77x) | 963.80 ms |
| append1k | 221.60 ms (1.06x) | 209.00 ms (1.00x) | 187.10 ms (0.90x) | 208.90 ms |
| clear10k | 51.70 ms (0.92x) | 99.70 ms (1.76x) | 56.80 ms (1.01x) | 56.50 ms |
| startup | 38.30 ms (1.38x) | 64.40 ms (2.32x) | 25.70 ms (0.92x) | 27.80 ms |
| memory (1k rows) | 754.3KB (2.98x) | 2050.6KB (8.09x) | 1474.4KB (5.82x) | 253.3KB |
| shipped JS | 38.9KB raw / 13.3KB gzip (11.69x) | 212.7KB raw / 68.3KB gzip (60.16x) | 17.9KB raw / 7.1KB gzip (6.21x) | 2.7KB raw / 1.1KB gzip |

</details>

### Payload & memory (DOM suite)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="charts/payload-dark.svg">
  <img alt="Shipped JS (gzip) and JS heap after creating 1,000 rows, for BarefootJS, React and Solid" src="charts/payload.svg">
</picture>

Exact values are in the last two rows of the DOM update suite table above.

### SSR + hydration (1,000-row table)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="charts/ssr-dark.svg">
  <img alt="SSR + hydration: server render, hydration, client JS and post-hydration heap, for BarefootJS, React and Solid" src="charts/ssr.svg">
</picture>

<details>
<summary>Table: SSR + hydration and post-hydration heap</summary>

| Metric | BarefootJS | React | Solid |
|---|---|---|---|
| Server render (median, n=20) | 6.76 ms | 19.33 ms | 0.41 ms |
| Hydration time (median, n=10) | 14.50 ms | 27.55 ms | 18.20 ms |
| Interactivity gate | PASS | PASS | PASS |
| Client JS (raw / gzip) | 36.5KB / 12.6KB | 210.9KB / 67.6KB | 17.7KB / 6.8KB |
| HTML document (raw / gzip) | 318.6KB / 19.1KB | 220.0KB / 14.7KB | 235.9KB / 18.5KB |
| Post-hydration heap (median, n=3) | 1675.5KB | 3506.9KB | 2574.1KB |
| Post-hydration heap stdev | 0.0KB | 0.2KB | 0.2KB |

</details>

### Appendix: reactive primitives (BarefootJS vs Solid)

Signal / effect / memo micro-operations on Bun, not in a browser — no DOM, paint or
rendering tree. React has no comparable standalone primitive, so it is not part of
this one. Which framework leads a case changes between runs; read it as a regression
guard for the runtime, not as part of the comparison above.

<details>
<summary>Table: reactive primitives (median ms)</summary>

| Case | BarefootJS (ms) | Solid (ms) |
|---|---|---|
| Create 100,000 signals | 1.475 | 1.701 |
| Read 100,000 signals | 0.644 | 1.350 |
| Write 100,000 signals (no sub) | 0.589 | 0.994 |
| Update signal -> 1 effect x 10,000 | 1.151 | 1.020 |
| Fan-out: 1 signal -> 1,000 effects | 0.062 | 0.078 |
| Deep chain (100 memos) x 1,000 updates | 11.071 | 12.873 |
| Deep chain batched (100 memos) x 1,000 | 0.023 | 0.064 |
| 1,000 independent signal->memo->effect | 0.009 | 0.013 |
| Partial update: 100 of 1000 rows | 0.012 | 0.019 |

</details>
<!-- benchmark-results:end -->

The block above is generated; what follows is hand-written against the
snapshot dated there and may lag it — the tables are the source of truth.

**DOM update suite.** Compare whole columns, not single cells: individual
cells swing between runs on shared hardware (the vanilla `startup` cell
moved by ten milliseconds between two runs an hour apart). In this snapshot
BarefootJS sits within roughly 1.0-1.3x of the vanilla baseline on every
operation, in the same band as Solid and ahead of React on the paths where
React's reconciliation shows (`swap`, `create10k`, `clear10k`, `startup`).
Its heap per 1,000 rows is the lowest of the three frameworks — the
compiler emits one consolidated `createEffect` per plain loop row
(`spec/slot-unification.md` §5a) on top of the lazy row graph (§9), which is
what moved this column from the ~1.5MB of earlier snapshots. Shipped JS
sits above Solid's. The creation-path numbers of the first published run
were at 1.4-1.5x before the hoisted shared loop template (one HTML parse per
loop, clone per row), the generation-stamped dependency tracking, and
tree-shaking of the runtime bundle to each project's used exports landed.

A note on the snapshot before this one: it had `update10th` at ~1.8x and
`select` at ~0.1x for BarefootJS. Both were artifacts of the app being
measured without the shared stylesheet (see "Same page everywhere" above):
an unstyled auto-layout table is far more expensive to relayout after a
text change, and far cheaper to restyle for a class change. With the
stylesheet applied both cells sit in the same band as the rest of the
column.

**SSR + hydration.** Solid's sub-millisecond server render (precompiled
string templates) is a genuine strength of its SSR design. Its render
returns a lazily concatenated string, so the timing ends at the encoded
UTF-8 bytes a server writes, not at the returned string; stopping at the
string left out about half of Solid's work (see `ssr/bench-ssr.ts`). Ending
at the bytes also adds the encode itself to every framework, in proportion
to its HTML. BarefootJS
renders faster than React and hydrates between the two, with a client
payload in Solid's range; its HTML is the largest because props ride in the
`bf-p` attribute (see limitations). The post-hydration heap is where the
lazy row graph shows most clearly: BarefootJS hydrates the same 1,000-row
DOM with the smallest JS heap of the three.

**Reactive primitives (appendix).** The appendix table compares BarefootJS
with Solid only, on Bun/JSC rather than in a browser, so it is kept out of
the charts. Which framework leads a case has flipped between snapshots (raw
no-subscriber writes and batched deep-chain propagation have gone both
ways); read it as a regression guard for the runtime's reactive graph, not
as browser frame cost.

## Honest limitations

- **Microbenchmarks are not app performance.** This suite measures list
  rendering hot paths; real applications are dominated by other things.
- **Headless, containerized hardware.** Numbers vary by machine; ratios
  are the signal. Environment details are captured in `results/*.json`.
- **Double-rAF fencing** measures through frame production but is not a
  paint-trace; it can differ from krausest's tracing-based numbers by a
  small constant.
- **Hydration strategies differ by design** (React reconciles a fresh
  VDOM against existing DOM; Solid attaches via hydration markers;
  BarefootJS attaches effects/listeners to marked scopes without
  re-rendering). The reported metric is user-experienced cost-to-
  interactive on the same page, not a claim that the internal work is
  equivalent.
- **BarefootJS SSR HTML is larger** in the hydration scenario: the
  framework serializes component props (here, all 1,000 rows) into the
  `bf-p` scope attribute, while the React/Solid pages deliver the same
  data via a `window.__DATA__` script. That's the real mechanism each
  framework ships; we did not hand-optimize around it.
- **Selection fan-out**: the BarefootJS app expresses selection as
  `selected() === row.id` per row (the natural user pattern), which
  subscribes every row to one signal; Solid's `createSelector` is O(1) by
  design. The measured `select` numbers include this difference.
- Findings that came out of building this suite (a CLI sibling-import gap
  in `clientOnly` builds, an O(n²) bulk-dispose pattern in the reactive
  core, list-reconciler move batching) are documented in the code and
  addressed where in scope — the benchmark reflects the framework as it
  is, improvements and all.
