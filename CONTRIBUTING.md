# Contributing to BarefootJS

Thanks for your interest in BarefootJS! This project has a deliberately
unusual contribution model — please read this first.

> [!WARNING]
> **Alpha software.** APIs may change without notice. The contribution
> process below may also evolve as the project matures.

## Contribution policy: issues, not external PRs

**We do not accept unsolicited pull requests from outside the core team.**

This is a conscious decision, not unfriendliness. As a compiler that other
people's apps build on, BarefootJS treats its supply chain seriously, and we
want to keep the codebase free of unreviewed, machine-generated "AI slop."
Accepting arbitrary external PRs works against both goals.

Instead, **design discussions in issues are very welcome**, and they are how
real change happens here:

- Found a bug? **Open an issue.**
- Want a feature, an API change, or a new adapter? **Open an issue** and let's
  discuss the design first.
- Have a fix in mind? Describe it in the issue — code snippets, a diff, a
  reproduction, or a full patch in the issue body are all great.

**Contributions made through issues are credited as co-authors on the
resulting commits.** When a maintainer lands the change, your name goes in the
`Co-authored-by:` trailers. You get credit; the project keeps a reviewed,
trusted history.

If you are a core maintainer (or have been explicitly invited to send a PR for
a specific issue), the rest of this guide is for you.

## Where to start

- **Bug reports** → use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.yml).
- **Feature / design proposals** → use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.yml).
- **Known limitations** live in the registry under
  [`packages/adapter-tests/limitations/`](packages/adapter-tests/limitations/),
  one file per entry — the source of truth for what is limited, and a good
  place to understand current edges. Each entry states the input shape
  (`given`), what the Hono reference renders (`expected`), what the affected
  adapters do instead (`actual`), and the fixtures that reproduce it; `kind`
  classifies it (`silent` = divergence to fix, `refusal` = capability gap
  behind a loud, escapable refusal, `by-design` = accepted permanent position
  with its reason). Every adapter pin cites an entry, and the join is tested
  both ways (`packages/compat/src/__tests__/limitations-join.test.ts`). An
  issue is only for discussing a decision or receiving an outside report; the
  entry, not the issue, records the limitation.

## Project overview

BarefootJS compiles signal-based TSX into a marked template plus client JS for
any backend, using a 2-phase pipeline: **JSX → IR → Marked Template + Client JS**.

- `packages/jsx/` — Core compiler (`jsx-to-ir.ts`, `ir-to-client-js.ts`, `analyzer.ts`).
- `packages/client/` — Client runtime (`createSignal`, `createEffect`, DOM runtime).
- `packages/cli/` — The `bf` CLI.
- Adapters — `packages/adapter-hono/`, `packages/adapter-go-template/`,
  `packages/adapter-mojolicious/`, and others.

See [`spec/compiler.md`](spec/compiler.md) for the full pipeline, IR schema,
transformation rules, adapter interface, and error codes.

## Development setup

Requires **Node 22+** and [Bun](https://bun.sh) (this repo uses `bun`, not `npm`,
for package management).

```sh
git clone https://github.com/piconic-ai/barefootjs.git
cd barefootjs
bun install
bun run build
```

Useful scripts:

| Command | What it does |
|---------|--------------|
| `bun run build` | Build all packages (ordered) |
| `bun test` | Run the root test suite |
| `bun run lint` | Lint / format check with Biome |
| `bun run bf --help` | The `bf` CLI — component APIs, docs, signal graphs |
| `bun run dev:all` | Run the site + example apps locally |

The `bf` CLI is the fastest way to understand a component before touching it —
`bf docs <component>` for the API surface, `bf debug graph <component>` for the
reactive structure of a `"use client"` component.

## Testing

BarefootJS has layered tests; pick the layer that matches your change. Full
details live in [`spec/testing.md`](spec/testing.md).

| Layer | Verifies | Location |
|-------|----------|----------|
| Compiler unit | Transformation rules, error codes, analysis | `packages/jsx/src/__tests__/` |
| Component IR | Structure, a11y, signals, classes, event wiring | `ui/components/ui/*/index.test.tsx` |
| Adapter conformance | IR → HTML output per adapter | `packages/adapter-tests/fixtures/` |
| CSR conformance | Client JS → correct DOM output | `packages/adapter-tests/src/__tests__/csr-conformance.test.ts` |
| Runtime unit | Signals, DOM ops, hydration primitives | `packages/client/__tests__/` |
| E2E | User interactions, hydration, visual | `site/ui/e2e/` |

Quick guide:

- **New UI component** → Component IR test using `renderToTest()`.
- **Compiler internals** (analysis, error codes, codegen) → Compiler unit test.
- **Template HTML output** → Adapter conformance fixture.
- **Client JS behavior** → CSR conformance fixture.
- **Click / keyboard behavior** → E2E test.

Run the relevant suite before submitting, and `bun run lint` to keep formatting
consistent.

## Shared coding-agent instructions

Claude and Codex share [AGENTS.md](AGENTS.md) and `.agents/skills/`; Claude's
`.claude/skills` path links to the same skills. This repository intentionally has
no `CLAUDE.md` bridge.

For Claude Code, use **v2.1.281 or later** with the built-in `agents-md` plugin
enabled. Native discovery started in v2.1.277, but some environments required
v2.1.281; see the [official discovery requirements](https://code.claude.com/docs/en/memory#when-agents-md-support-is-unavailable).
Older installations must upgrade. If an ancestor `CLAUDE.md` or a local
`CLAUDE.local.md` shadows this file, select `claude-md-and-agents-md` under Project
instructions in `/config`. Otherwise the default `claude-md-or-agents-md` works.
Start a new session after upgrading and use `/memory` to confirm `AGENTS.md` loads.

## Coding conventions

A few rules the codebase enforces (see [`AGENTS.md`](AGENTS.md) for the full set):

- **Never parse imports or any JS/TS syntax with regex or string matching.**
  Use the established AST-based patterns — the IR's parsed metadata for source
  files, a TS AST walk for compiled client JS. `typescript` is already a
  direct dependency; do not add a second parser.
- **Do not add compiler options/hooks for tool-specific output rewriting.**
  Tools that need to adjust emitted client JS post-process it themselves.
- The codebase is TypeScript. Adapters target a range of backends (Hono,
  Go `html/template`, Mojolicious, and more), so keep core compiler and
  runtime code adapter-agnostic. CSS uses UnoCSS.

## API stability tags

Every export of a documented surface — `@barefootjs/client`, `@barefootjs/vite`,
the compiler directives, each adapter's `/vite` builder, and the adapter
classes — carries stability tags in its JSDoc:

```ts
/**
 * Create a reactive value
 *
 * @example
 * ```ts
 * const [count, setCount] = createSignal(0)
 * setCount(n => n + 1)
 * ```
 *
 * @since 0.1.0
 * @stability beta
 */
export function createSignal<T>(initialValue: T): Signal<T> { ... }
```

- `@since` is the first release that shipped the API (the workspace's single
  version, since changesets are `fixed`).
- `@stability` is `beta` or `alpha`, per the tiers in `README.md`'s stability
  table. An export that is not part of the public surface carries
  `@internal` instead.
- `@example` is a short, copyable snippet. Required for a **beta** function,
  const or class on one of the reference's detail surfaces (Runtime,
  Directives, Vite plugin); types and interfaces are exempt, since their
  shape is the documentation.

### What earns `beta`

`beta` is a promise, so the bar is evidence rather than readiness:

- An API a **component author writes** — with authored call sites in `ui/`,
  `site/` or `integrations/`, or a docs page teaching it. Everything else
  stays `alpha`: shipped and usable, but with a contract we have not frozen.
- Never the compiler's own ABI. `provideContext`, `forwardProps` and `unwrap`
  are emitted into a bundle from `@barefootjs/client/runtime`; an author
  writes `<Ctx.Provider>`, a `{...rest}` spread, or nothing at all. Those
  carry `@internal`, so the reference does not list them.
- The beta set is **closed under the types its own signatures name**. A beta
  API whose signature names an `alpha`, `@internal` or untiered type fails the
  generator: the caller has to name that type to hold the value, so claiming
  stability for the function but not the type promises nothing. A parameter
  named `__bf…` is exempt — that prefix is the convention for an argument only
  the compiler passes, so its type is not part of the promise.
- When the honest answer is that a beta API's promise covers only part of its
  signature, say so in the surface's `betaClosureExceptions` rather than
  promoting the type. The entry names the API, the type and the reason; the
  reason is rendered into the reference so a reader sees the same carve-out
  the check does, and the generator fails once the signature stops naming that
  type, so the exception cannot outlive its reason. `render()`'s
  `ComponentDef` overload is the one entry today.

`scripts/generate-api-reference.ts` renders them into
`docs/core/advanced/api-reference.md` — one `###` section per API, so each one
is linkable and lands in the page's table of contents — and refuses to run
while any export of those surfaces is untagged, a beta promotion has no
example, two headings would claim one anchor, or a link into the page (from
the README's stability table, say) points at a heading that does not exist.
Run it after touching one of those surfaces and commit the result; CI checks
the same thing (`.github/workflows/update-api-reference.yml`).

Two characters cannot appear literally in a JSDoc example: the `*/` that
would close the comment, and a space-preceded `@`, which TypeScript's JSDoc
scanner reads as the start of a new tag and which silently truncates the
example there. Write either with a zero-width space (U+200B) in front of the
character that needs hiding — the generator strips every U+200B, so the
published snippet is the real syntax. `packages/jsx/src/directives.ts` is the
worked example.

## Changesets

This repo uses [Changesets](https://github.com/changesets/changesets) for
versioning. If your change affects a published package, add a changeset:

```sh
bun changeset
```

Describe the change and pick the appropriate semver bump. Internal-only
packages are ignored (see `.changeset/config.json`).

A changeset is written into the `CHANGELOG.md` of every package it names, and
the release PR description is built from it (`scripts/release-pr-body.ts`).
Write it for someone who uses the package:

- **The first line is the entry.** One sentence that says what changed for
  the user. The release PR lists that line alone, so it has to stand on its
  own. Details, if any, go in the paragraphs below it, briefly; the pull
  request holds the rest.
- **Name only the packages whose users see the change.** The fixed group
  bumps every package together anyway, and each package named repeats the
  text in another `CHANGELOG.md`.
- **Mark a breaking change with a paragraph that starts with `**Breaking.**`**
  and say how to migrate in it and in the paragraphs and lists after it. The
  release PR lists the change under "Breaking changes" and shows that text,
  from the `**Breaking` paragraph to the end, as its migration.

```md
---
"@barefootjs/go-template": minor
---

Go: scope ids no longer change between requests.

**Breaking.** A host can no longer pass a scope id:

- Delete `ScopeID: ...` from `<Name>Input` literals.
- `RenderFragment(opts, scripts, portals)` is now `RenderFragment(opts, islands)`.
```

What the changesets cannot say (what the release is about, a "before you
upgrade" table, known limitations) goes in `.github/release-highlights.md`,
which opens the release PR description and the GitHub Release. The release PR
resets that file, so each release starts empty.

## Commit conventions

Every commit ends with `Co-authored-by:` trailers for **all** participants
other than the git author — including issue contributors whose design or patch
landed in the commit. Place them as the final lines of the message, with no
blank line or trailing content after them, or GitHub will not recognize them:

```
Fix signal dependency tracking in nested effects

Co-authored-by: Some Contributor <contributor@example.com>
```

## Code of Conduct & Security

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). To
report a security vulnerability, follow the [Security Policy](SECURITY.md) —
**please do not open a public issue for security reports.**

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE) that covers the project.
