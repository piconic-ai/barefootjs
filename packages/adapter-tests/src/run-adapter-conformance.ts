/**
 * Single mandatory entry point for per-adapter conformance.
 *
 * Each adapter package's test file calls this exactly once. The
 * function bundles every conformance suite the adapter contract
 * defines today, plus future ones added here. Adapter authors do not
 * choose which suites to run — they only declare what to skip.
 *
 * Why this shape:
 *
 * - Adding a new suite is a single-place edit (this file). Every
 *   adapter automatically picks it up on the next test run, with the
 *   suite's case set fully exercised unless the adapter explicitly
 *   opts out.
 * - The "I forgot to wire up the new conformance suite" failure mode
 *   becomes impossible: there's nothing to wire up in the adapter's
 *   own test file.
 * - Skip sets are typed per-suite, so a typo in an opt-out is a TS
 *   error rather than a silent miss.
 *
 * Adapter authors graduate a case by removing it from the matching
 * skip set; the next test run picks it up.
 */

import { describe, test, expect } from 'bun:test'
import type { TemplateAdapter } from '../../jsx/src/types'
import { runJSXConformanceTests, type RenderOptions } from './jsx-runner'
import { runConformanceSuite } from './conformance'
import { runDataPointConformance } from './data-point-conformance'
import { runMarkerConformance } from './marker-conformance'
import { runClaimPlanConformance } from './claim-plan-conformance'
import { runHydrationPayloadConformance } from './hydration-payload-conformance'
import type { ExpectedDiagnostic } from './types'
import {
  templatePrimitiveCases,
  runTemplatePrimitiveCase,
  type TemplatePrimitiveCaseId,
  type TemplatePrimitiveInput,
} from './cases/template-primitives'
import { assertRenderContract } from './render.contract'
import { fixture as counterButtonsFixture } from '../fixtures/counter-buttons'
import { memoizeRender } from './render-memo'
import { runIslandConformance, type IslandCaseId, type IslandRenderer } from './island-conformance'
import { runScopeIdConformance } from './scope-id-conformance'
import type { ScopeIdLedger } from '@barefootjs/jsx'

export interface RunAdapterConformanceOptions {
  /** Short lowercase label used in `describe` headings. */
  name: string
  /**
   * Fresh-instance factory called per test. Each test gets its own
   * adapter so per-instance state doesn't bleed across cases.
   */
  factory: () => TemplateAdapter
  /** Renderer for JSX-fixture-based conformance. */
  render: (opts: RenderOptions) => Promise<string>
  /** Reference adapter for HTML-diff conformance (optional). */
  referenceAdapter?: () => TemplateAdapter
  referenceRender?: (opts: RenderOptions) => Promise<string>
  /**
   * Optional escape hatch for renderer-level errors (e.g. Go runtime
   * not installed in CI). Return true to skip the failing fixture.
   */
  onRenderError?: (err: Error, fixtureId: string) => boolean

  /**
   * Per-suite opt-outs. Each new conformance suite added to this
   * function adds a new typed skip field. Adapters declare only the
   * skip sets they need; missing fields default to "skip nothing".
   */
  skipJsx?: ReadonlyArray<string>
  skipTemplatePrimitives?: ReadonlySet<TemplatePrimitiveCaseId>
  /**
   * Fixture ids whose marker shape is consciously drifting on this
   * adapter (e.g. a marker the adapter does not yet emit). Each entry
   * should be paired with a comment naming the missing marker and the
   * follow-up issue; missing entries default to "skip nothing".
   *
   * Marker conformance asserts that for each fixture, the IR layer's
   * slot / conditional / loop ids appear in the adapter's emitted
   * template — different syntactic shapes (attribute vs comment) are
   * allowed, missing ids are not. See `marker-conformance.ts`.
   */
  skipMarkerConformance?: ReadonlySet<string>
  /**
   * Fixture ids whose claim-plan-vs-real-SSR-DOM check (slot unification
   * Step B, spec item (d) — `claim-plan-conformance.ts`) is consciously
   * drifting on this adapter. Each entry should be paired with a comment
   * naming the divergence and the follow-up issue; missing entries default
   * to "skip nothing".
   */
  skipClaimPlanConformance?: ReadonlySet<string>
  /**
   * Skip the render-stage contract suite (#2158) for this adapter.
   * Each skip must carry a comment naming the follow-up issue that will
   * bring the adapter's render pipeline up to the contract. Default:
   * run the suite.
   */
  skipRenderContract?: boolean
  /**
   * Per-fixture diagnostic contracts owned by this adapter. Keyed by
   * `JSXFixture.id`; the runner compiles the fixture and asserts each
   * `{ code, severity }` appears in `ir.errors`, then skips HTML
   * comparison. Lives on the adapter side (not on the shared fixture)
   * so adding a new adapter doesn't touch any fixture file.
   */
  expectedDiagnostics?: Record<string, ReadonlyArray<ExpectedDiagnostic>>
  /**
   * Data points (`spec/subset-conformance.md`) whose oracle comparison
   * is consciously diverging on this adapter, keyed
   * `${fixtureId}:${pointName}`. Each entry should be paired with a
   * comment naming the divergence and the follow-up `known-limitation`
   * issue; missing entries default to "skip nothing". Fixtures already
   * in `skipJsx` / `expectedDiagnostics` are excluded wholesale — their
   * primary point cannot gate anything.
   */
  skipDataPoints?: ReadonlySet<string>
  /**
   * Renders islands through the runtime's `island(name, props)` API from a
   * host the app owns (see `island-conformance.ts`). Required, so a new
   * adapter states its answer: `null` only for an adapter whose runtime
   * has no `island` API (Hono, where a component is plain JSX).
   */
  renderIslands: IslandRenderer | null
  /** Island cases this adapter cannot render yet, each with a reason. */
  skipIslands?: ReadonlySet<IslandCaseId>
  /**
   * What this adapter declares about the scope ids it renders for the
   * scope-id corpus (`scope-id-conformance.ts`): its `scopeIdLedger` from
   * `render-divergences.ts`, shrink-only. Required, so a new adapter states
   * its answer: `null` only for the reference itself (Hono), which is the
   * expectation.
   */
  scopeIdLedger: ScopeIdLedger | null
}

export function runAdapterConformanceTests(
  opts: RunAdapterConformanceOptions,
): void {
  // One render per distinct input across every suite below (#3667): the
  // JSX suite, claim-plan conformance, the data-point gate and the render
  // contract all render some fixtures with the same props.
  const render = memoizeRender(opts.render)

  runJSXConformanceTests({
    createAdapter: opts.factory,
    render,
    referenceAdapter: opts.referenceAdapter,
    referenceRender: opts.referenceRender,
    onRenderError: opts.onRenderError,
    skip: opts.skipJsx ? [...opts.skipJsx] : undefined,
    expectedDiagnostics: opts.expectedDiagnostics,
  })

  runConformanceSuite<TemplatePrimitiveCaseId, TemplatePrimitiveInput, string>({
    name: 'template primitives conformance',
    issue: '#1187 phase 3',
    adapter: {
      name: opts.name,
      factory: opts.factory,
      skip: new Set(opts.skipTemplatePrimitives ?? []),
    },
    cases: templatePrimitiveCases,
    run: runTemplatePrimitiveCase,
  })

  runMarkerConformance({
    name: opts.name,
    factory: opts.factory,
    skipFixtures: opts.skipMarkerConformance,
  })

  runClaimPlanConformance({
    name: opts.name,
    factory: opts.factory,
    render,
    onRenderError: opts.onRenderError,
    // Fixtures the adapter already refuses at compile time (`skipJsx` /
    // `expectedDiagnostics`) can't render at all — mirrors
    // `runDataPointConformance`'s identical exclusion below, so adapters
    // don't need a second, redundant skip entry for the same refusal.
    skipFixtures: new Set([
      ...(opts.skipJsx ?? []),
      ...Object.keys(opts.expectedDiagnostics ?? {}),
      ...(opts.skipClaimPlanConformance ?? []),
    ]),
  })

  runDataPointConformance({
    name: opts.name,
    factory: opts.factory,
    render,
    onRenderError: opts.onRenderError,
    skipFixtures: new Set([
      ...(opts.skipJsx ?? []),
      ...Object.keys(opts.expectedDiagnostics ?? {}),
    ]),
    skipDataPoints: opts.skipDataPoints,
  })

  runHydrationPayloadConformance({
    factory: opts.factory,
    render,
    onRenderError: opts.onRenderError,
    skipFixtures: new Set([
      ...(opts.skipJsx ?? []),
      ...Object.keys(opts.expectedDiagnostics ?? {}),
    ]),
  })

  runIslandConformance({
    name: opts.name,
    factory: opts.factory,
    renderIslands: opts.renderIslands,
    skip: opts.skipIslands,
    onRenderError: opts.onRenderError,
  })

  runScopeIdConformance({
    name: opts.name,
    factory: opts.factory,
    render: opts.render,
    renderIslands: opts.renderIslands,
    ledger: opts.scopeIdLedger,
    onRenderError: opts.onRenderError,
  })

  if (opts.skipRenderContract) return

  // Render-stage conformance contract (#2158): renders the
  // `counter-buttons` corpus fixture through this adapter's OWN real
  // render pipeline (fresh adapter instance, no special props) and
  // asserts the five `assertRenderContract` checks. Reuses the same
  // `onRenderError` escape hatch as the JSX suite above — a
  // `*NotAvailableError` (runtime not installed) skips rather than
  // fails, matching `runJSXConformanceTests`'s render-error handling.
  describe('render contract (#2158)', () => {
    test(
      'Counter+Button satisfies the render contract',
      async () => {
        const adapter = opts.factory()
        let html: string
        try {
          html = await render({
            source: counterButtonsFixture.source,
            adapter,
            components: counterButtonsFixture.components,
            componentName: counterButtonsFixture.componentName,
          })
        } catch (err) {
          if (opts.onRenderError?.(err as Error, counterButtonsFixture.id)) return
          throw err
        }
        expect(html).toBeTruthy()
        assertRenderContract(html)
      },
      30_000,
    )
  })
}
