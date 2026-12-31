/**
 * JSX-Based Conformance Test Runner
 *
 * Compiles JSX source with adapters and compares rendered HTML output.
 * Each adapter provides its own render function.
 */

import { describe, expect } from 'bun:test'
import { serverValueWitnesses } from './server-value-matrix'
import { decodeHtmlEntities } from './render.contract'
import { renderTest } from './render-test'
import { acceptWitnessRenderError, canSkipRenderError } from './render-error-policy'
import type { CompilerError, TemplateAdapter } from '@barefootjs/jsx'
import { compileFixtureJSX, registerFixtureSiblingShapes } from './harness-program'
import { shardFixtures } from './conformance-shard'
import type { ExpectedDiagnostic, JSXFixture } from './types'
import { normalizeHTML, stripConditionalMarkersForCrossAdapter } from './html-normalize'
import { exposureViolations } from './exposure-conformance'

export interface RenderOptions {
  /** JSX source code */
  source: string
  /** Template adapter to use */
  adapter: TemplateAdapter
  /** Props to inject (optional) */
  props?: Record<string, unknown>
  /** Additional component files (filename → source) */
  components?: Record<string, string>
  /**
   * Pre-compiled child SSR modules (import specifier → absolute module
   * path) — #1467 Phase 2a. Consumed by the Hono render to re-anchor
   * child imports to committed modules; other adapters ignore it.
   */
  componentModules?: Record<string, string>
  /**
   * Explicit component name to render when the source declares multiple
   * exports (e.g. `ReactiveProps.tsx` defines both `ReactiveProps` and
   * `PropsReactivityComparison`). Adapters that consume this MUST fall
   * back to their pre-existing first-export selection when omitted.
   */
  componentName?: string
}

export interface RunJSXConformanceOptions {
  /** Factory to create the adapter under test */
  createAdapter: () => TemplateAdapter
  /** Render compiled template to HTML */
  render: (options: RenderOptions) => Promise<string>
  /** Factory to create the reference adapter (optional). If provided, HTML output is compared. */
  referenceAdapter?: () => TemplateAdapter
  /** Render function for reference adapter (required if referenceAdapter is set) */
  referenceRender?: (options: RenderOptions) => Promise<string>
  /** Fixture IDs to skip */
  skip?: string[]
  /**
   * Per-fixture diagnostic expectations for the adapter under test.
   *
   * Keyed by `JSXFixture.id`. When a fixture has an entry here, the
   * runner compiles the fixture, asserts each `{ code, severity }`
   * appears in `ir.errors`, and **skips HTML comparison** for that
   * fixture. Fixtures without an entry render normally.
   *
   * Owned by the adapter test file (not by the fixture) so adding a
   * new adapter doesn't require touching shared fixtures: each adapter
   * declares its own contract for the fixtures it intentionally
   * refuses to lower.
   */
  expectedDiagnostics?: Record<string, ReadonlyArray<ExpectedDiagnostic>>
  /** Optional error handler for render failures. Return true to skip the test. */
  onRenderError?: (err: Error, fixtureId: string) => boolean
}

// `normalizeHTML` / `stripConditionalMarkersForCrossAdapter` live in
// `./html-normalize.ts` (#2481) — a pure module with no `bun:test`
// import, so `oracle.playwright.ts` (a Playwright spec, whose worker
// processes run under Node's `worker_threads` and can't resolve the
// `bun:` URL scheme this file's `bun:test` import needs) can use them
// without pulling in the runner glue below. Re-exported here so every
// existing `bun test` consumer's import path is unchanged.
export { normalizeHTML, stripConditionalMarkersForCrossAdapter }

/**
 * Compile a fixture (parent source + any child components) through the
 * adapter and collect every `CompilerError`. Used by the
 * `expectedDiagnostics` assertion path so the conformance runner can
 * surface adapter-emitted diagnostics without going through the
 * adapter's `render()` (which typically throws on errors).
 */
function collectFixtureDiagnostics(args: {
  source: string
  components?: Record<string, string>
  adapter: TemplateAdapter
}): CompilerError[] {
  const all: CompilerError[] = []
  // Mirrors `bf build`'s real semantics (packages/compat/src/engine.ts): a
  // fixture with sibling `components` compiles them onto one template
  // instance, so cross-template calls from a loop body resolve at render
  // time. Without this, `checkImportedLoopChildComponents` fires BF103 for
  // every adapter even though the shape works in real usage (#2205).
  // Assumes every relative import the fixture's source makes is present in
  // `components` — a fixture that imports a sibling NOT provided there
  // would have its legitimate BF103 suppressed here too, surfacing instead
  // as a murkier render-time "missing template" error. Such a fixture is
  // broken by construction regardless, so this isn't gated further.
  const siblingTemplatesRegistered = Boolean(args.components)
  if (args.components) {
    // Every sibling's shape first, so a sibling that renders another one
    // compiles the same whichever the fixture lists first (#3753).
    registerFixtureSiblingShapes(
      args.adapter,
      Object.fromEntries(Object.entries(args.components).map(([f, s]) => [f, s.trimStart()])),
      { siblingTemplatesRegistered },
    )
    for (const [filename, childSource] of Object.entries(args.components)) {
      const r = compileFixtureJSX(childSource.trimStart(), filename, {
        adapter: args.adapter,
        outputIR: true,
        siblingTemplatesRegistered,
      })
      all.push(...r.errors)
    }
  }
  const result = compileFixtureJSX(args.source.trimStart(), 'component.tsx', {
    adapter: args.adapter,
    outputIR: true,
    siblingTemplatesRegistered,
  })
  all.push(...result.errors)
  return all
}

/**
 * Assert that every expected `{ code, severity, messageIncludes? }` appears
 * at least once in the actual diagnostics. The match is subset — incidental extra
 * diagnostics don't fail the assertion, but every declared expectation
 * must be present.
 */
function assertExpectedDiagnostics(
  fixtureId: string,
  expected: ReadonlyArray<ExpectedDiagnostic>,
  actual: CompilerError[],
): void {
  for (const want of expected) {
    const hit = actual.some(e =>
      e.code === want.code &&
      e.severity === want.severity &&
      (want.messageIncludes === undefined || e.message.includes(want.messageIncludes)))
    if (!hit) {
      const seen = actual
        .map(e => `${e.severity}/${e.code}: ${e.message}`)
        .join('\n  ')
      throw new Error(
        `[${fixtureId}] expected diagnostic ${want.severity}/${want.code}` +
          `${want.messageIncludes === undefined ? '' : ` containing ${JSON.stringify(want.messageIncludes)}`} was not emitted.\n` +
          `Diagnostics seen:\n  ${seen || '(none)'}`,
      )
    }
  }
}

export function compareReferenceHtml(
  actual: string,
  reference: string,
  divergence?: { id: string, ledger: 'renderDivergences' | 'dataPointDivergences' },
): void {
  const normalized = stripConditionalMarkersForCrossAdapter(normalizeHTML(actual))
  const expected = stripConditionalMarkersForCrossAdapter(normalizeHTML(reference))
  if (divergence) {
    if (normalized === expected) {
      throw new Error(
        `[${divergence.id}] declaration is stale: delete the cell from ${divergence.ledger} ` +
        "and remove the fixture from the silent entry's fixture list if this was the last adapter.",
      )
    }
    return
  }
  expect(normalized).toBe(expected)
}

export function runJSXConformanceTests(options: RunJSXConformanceOptions): void {
  const skipSet = new Set(options.skip)

  describe('JSX Conformance Tests', () => {
    for (const fixture of shardFixtures) {
      const skipped = skipSet.has(fixture.id)
      if (skipped && (!serverValueWitnesses.has(fixture.id) || options.expectedDiagnostics?.[fixture.id])) continue
      const description = skipped ? 'declared divergence still diverges from the reference' : fixture.description

      renderTest(`[${fixture.id}] ${description}`, () => checkJSXFixture(fixture, options, skipped))
    }
  })
}

export async function checkJSXFixture(
  fixture: JSXFixture,
  options: RunJSXConformanceOptions,
  skipped: boolean,
): Promise<void> {
  const { createAdapter, render, referenceAdapter, referenceRender, expectedDiagnostics: diagnosticsMap } = options
  const divergence = skipped ? { id: fixture.id, ledger: 'renderDivergences' as const } : undefined
  // expectedDiagnostics path: compile-only, no HTML comparison.
  // The adapter test file declares the contract per fixture id
  // (e.g. `static-array-children` → BF103 for this adapter).
  // We assert those diagnostics fired and skip rendering —
  // the adapter would either throw or emit invalid template
  // syntax for these intentionally-refused shapes.
  const expectedDiagnostics = diagnosticsMap?.[fixture.id]
  if (expectedDiagnostics && expectedDiagnostics.length > 0) {
    const adapter = createAdapter()
    const diagnostics = collectFixtureDiagnostics({
      source: fixture.source,
      components: fixture.components,
      adapter,
    })
    assertExpectedDiagnostics(fixture.id, expectedDiagnostics, diagnostics)
    return
  }

  const adapter = createAdapter()

  // 1. Render with the adapter under test.
  //
  // `structuredClone` isolates the prop object per render so a
  // mutating method in the fixture's source (e.g. `.reverse()`,
  // `.sort()`) can't poison subsequent renders against the same
  // fixture object — same fixture instance is shared by the
  // reference render below and by csr-conformance, so without
  // the clone the second run sees an already-mutated array.
  // CI didn't catch this previously because each adapter
  // package's tests run in a separate `bun test` process, but a
  // local `bun test packages/` across packages would.
  let html: string
  try {
    html = await render({
      source: fixture.source,
      adapter,
      props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
      components: fixture.components,
      componentModules: fixture.componentModules,
      componentName: fixture.componentName,
    })
  } catch (err) {
    const acceptsError = divergence ? acceptWitnessRenderError : canSkipRenderError
    if (acceptsError(err, fixture.id, options.onRenderError, adapter.name)) return
    throw err
  }
  // Compare HTML output against the reference.
  if (referenceAdapter && referenceRender) {
    // Live reference: render with reference adapter and compare.
    // Strip the conditional-branch marker divergence on both sides
    // so the Hono `bf-c="sN"` attribute and Go comment-pair forms
    // collapse to the same canonical shape (#1266).
    const refAdapter = referenceAdapter()
    const refHtml = await referenceRender({
      source: fixture.source,
      adapter: refAdapter,
      // Same prop-mutation isolation as the adapter-under-test
      // call above (see comment there).
      props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
      components: fixture.components,
      componentModules: fixture.componentModules,
      componentName: fixture.componentName,
    })

    compareReferenceHtml(html, refHtml, divergence)
  } else if (fixture.expectedHtml !== undefined) {
    compareReferenceHtml(html, fixture.expectedHtml, divergence)
  } else if (divergence) {
    throw new Error(`[${fixture.id}] missing reference HTML for declared divergence`)
  }
  if (divergence) return

  expect(html).toBeTruthy()

  // 2. bf-p contract: children must not leak scope IDs (#1952).
  //    Rendered children are already in the DOM; serialising them
  //    into bf-p leaks nested scope IDs (bf-s=) and causes the
  //    router's region diff to false-swap on every navigation.
  for (const m of html.matchAll(/bf-p="([^"]*)"/g)) {
    const raw = decodeHtmlEntities(m[1])
    try {
      const obj = JSON.parse(raw)
      if (obj && typeof obj === 'object' && 'children' in obj && typeof obj.children === 'string') {
        expect(obj.children).not.toMatch(/bf-s=/)
      }
    } catch { /* not JSON — skip */ }
  }

  // 2b. Exposure contract (#4100): the hydration roots, their
  //     serialized props, and the values that must never reach the
  //     browser. Read off the raw HTML, before `normalizeHTML` erases
  //     `bf-r` and `bf-p`.
  if (fixture.exposure) {
    const violations = exposureViolations(html, fixture.exposure)
    if (violations.length > 0) {
      throw new Error(`[${fixture.id}] exposure contract broken:\n- ${violations.join('\n- ')}\n\nHTML:\n${html}`)
    }
  }
}
