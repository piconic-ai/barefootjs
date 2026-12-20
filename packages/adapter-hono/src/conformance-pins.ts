/**
 * Per-fixture build-time contracts for shapes the Hono adapter
 * intentionally refuses to lower. Hono's SSR runtime is JS — its
 * `acceptsTemplateCall` is broad enough to cover every adapter-specific
 * lowering gap, so the only pins here are compiler-level refusals that
 * fire ahead of `adapter.generate()` and apply identically everywhere.
 * `date-method-uncatalogued` stays pinned even here: hydrate-init
 * re-evaluates the expression against a JSON-de-riched receiver, so a
 * Hono-specific carve-out was evaluated and rejected (#2356).
 */

import type { ConformancePins } from '@barefootjs/jsx'

export const conformancePins: ConformancePins = {
  'component-const-render-alias-write': [{ code: 'BF101', severity: 'error', limitation: 'component-const-render-reference' }],
  'component-const-render-direct-identity': [{ code: 'BF101', severity: 'error', limitation: 'component-const-render-reference' }],
  'format-date': [{ code: 'BF056', severity: 'error', limitation: 'authored-format-date-call' }],
  'date-method-uncatalogued': [{ code: 'BF021', severity: 'error', limitation: 'ambient-locale-date-formatting' }],
  'date-loop-row-member': [{ code: 'BF021', severity: 'error', limitation: 'date-loop-row-receiver' }],
  'rich-prop-client-read': [{ code: 'BF049', severity: 'error', limitation: 'rich-typed-prop-hydration' }],
  // A ternary or array literal LITERALLY WRAPPING JSX at a non-children prop
  // position (e.g. `header={cond ? <a/> : <b/>}`) is refused ahead of
  // `adapter.generate()` in the shared jsx-to-ir.ts phase, so it is pinned
  // identically on every adapter (including Hono) — same reasoning as
  // `rich-prop-client-read` above. This is the permanent, intended behavior
  // (formerly tracked as #2667, closed): the issue's own acceptance criteria
  // treated a loud refusal as fully resolving the silent-divergence bug, so
  // no open issue tracks further work here.
  'jsx-element-prop-ternary': [{ code: 'BF021', severity: 'error', limitation: 'jsx-wrapped-in-non-children-prop' }],
  'jsx-element-prop-array': [{ code: 'BF021', severity: 'error', limitation: 'jsx-wrapped-in-non-children-prop' }],
  // A reactive primitive invoked through a namespace import
  // (`import * as bf from '@barefootjs/client'`, `bf.createSignal(...)`)
  // that the analyzer's checker-less fast path cannot recognize refuses
  // loudly (BF013) instead of silently dropping the declaration — fired
  // in the shared analyzer pass ahead of any adapter's `adapter.generate()`,
  // so all nine adapters (including Hono) pin this identically. A compile
  // that supplies a shared `ts.Program` (e.g. via `@barefootjs/vite`)
  // resolves the primitive normally and never reaches this refusal (formerly
  // tracked as #2771, closed) — no open issue tracks further work.
  'namespace-import-primitive': [{ code: 'BF013', severity: 'error', limitation: 'namespace-import-primitive-without-program' }],
  // #3063: a client-interactive component with a multi-return chain
  // where one branch is a bare JSX fragment refuses ahead of
  // `adapter.generate()` in the shared jsx-to-ir.ts phase (the client
  // hydration claim can't tell branches apart — see the registry entry),
  // so it is pinned identically on every adapter including Hono.
  'conditional-return-fragment-branch': [
    { code: 'BF029', severity: 'error', limitation: 'fragment-wrapped-conditional-return-branch-scope' },
  ],
  // A `ref` callback writing an attribute on mount that the element's JSX
  // never renders refuses (BF063) in the shared jsx-to-ir.ts phase, ahead
  // of `adapter.generate()` — a ref never runs at SSR, so the attribute
  // could never reach the server HTML on any backend — so it is pinned
  // identically on every adapter including Hono.
  'ref-mount-attr': [
    { code: 'BF063', severity: 'error', limitation: 'ref-effect-attr-state-ssr' },
  ],
  // A component-body destructure with no const form, and a read of a taken
  // key through a props-object body rest, are refused in the shared
  // analyzer, ahead of any adapter (#3854).
  'body-destructure-rest-non-props-source': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'body-destructure-non-literal-default': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'body-destructure-non-identifier-source': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'props-nested-destructure-param': [{ code: 'BF101', severity: 'error', limitation: 'props-nested-destructure' }],
  'props-nested-destructure-body': [{ code: 'BF101', severity: 'error', limitation: 'props-nested-destructure' }],
  'body-rest-taken-key-read': [{ code: 'BF101', severity: 'error', limitation: 'body-rest-taken-key-read' }],
  'body-rest-props-name-shadowed': [{ code: 'BF101', severity: 'error', limitation: 'body-rest-props-name-shadowed' }],
  // A binding a body statement writes after its declaration, read by the
  // markup or by a declaration after the statement, is refused in the shared
  // compile, ahead of any adapter (#3719).
  'destructure-default-earlier-assignment': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-alias': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-helper': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-late-helper': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-body-mutated-memo': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-spread': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-alias': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-memo': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-memo-chain': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-direct-read': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-block-shadowed-callback': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-computed-method-name': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-sibling-getter-spread': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-through-holder': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-reassigned-prop-alias': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-copied-closure-holder': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
}
