/**
 * JinjaAdapter — Conformance Tests
 *
 * Runs the shared adapter conformance corpus (JSX fixtures, template
 * primitives, marker conformance) against the Jinja2 adapter, rendering
 * each fixture end-to-end through real Jinja2 + the bundled
 * `barefootjs.backend_jinja.JinjaBackend` via `renderJinjaComponent`.
 *
 * The Jinja adapter was ported from the Text::Xslate (Kolon) adapter, so
 * the skip / diagnostic sets below start from xslate's and diverge only
 * where the engine genuinely differs. Every divergence carries a one-line
 * rationale.
 */

import { describe, test, expect } from 'bun:test'
import { runAdapterConformanceTests, findLimitation } from '@barefootjs/adapter-tests'
import { JinjaAdapter } from '../adapter'
import { renderJinjaComponent, renderJinjaIslands, PythonNotAvailableError } from '../test-render'
import { conformancePins } from '../conformance-pins'
import { renderDivergences, dataPointDivergences, scopeIdLedger } from '../render-divergences'

runAdapterConformanceTests({
  name: 'jinja',
  factory: () => new JinjaAdapter(),
  render: renderJinjaComponent,
  renderIslands: renderJinjaIslands,
  scopeIdLedger,
  // Priority-12 edge-case sweep (炙り出し, #2168): render-level
  // divergences are declared in `../render-divergences` (exported from the
  // package index and published to `ui/compat.lock.json` / the docs
  // compatibility-matrix page by `packages/compat`). Deriving the skip
  // list from that object keeps the public declaration and these test
  // skips from drifting; each entry's rationale lives there.
  skipJsx: Object.keys(renderDivergences),
  // Per-fixture build-time contracts for shapes the Jinja adapter
  // intentionally refuses to lower. Lives in `../conformance-pins` —
  // mirrors xslate's set (the lowering gates are shared code paths in
  // the ported adapter; BF103/BF104 are structural: cross-template
  // child registration / destructure-loop-param limits that apply
  // identically regardless of target template language).
  expectedDiagnostics: conformancePins,
  // Template-primitive registry: `USER_IMPORT_VIA_CONST` and
  // `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` now pass (#2069) — a bespoke user
  // import can never be added to the string-keyed registry, but the
  // shared `RelocateEnv.loweringMatchers` acceptance path recognises it
  // via a `LoweringPlugin` the case setup registers around the compile
  // (see `packages/adapter-tests/src/cases/template-primitives.ts`). No
  // skips left, so `skipTemplatePrimitives` is omitted entirely.
  skipMarkerConformance: new Set([
    // Same as Hono / Xslate: `/* @client */` markers on TodoApp's keyed
    // `.map` intentionally elide a slot id from the SSR template that
    // the IR still declares (s6). See hono-adapter.test for the contract.
    'todo-app',
    // Same `/* @client */` keyed-map elision (data-table).
    'data-table',
  ]),
  skipDataPoints: new Set(Object.keys(dataPointDivergences)),
  onRenderError: (err, id) => {
    if (err instanceof PythonNotAvailableError) {
      console.log(`Skipping [${id}]: ${err.message}`)
      return true
    }
    return false
  },
})

describe('dataPointDivergences', () => {
  for (const [point, { limitation }] of Object.entries(dataPointDivergences)) {
    test(`[${point}] cites an existing limitation`, () => {
      expect(
        findLimitation(limitation),
        `'${point}' cites limitation '${limitation}', which is not in the registry: ` +
          'if it graduated, the data point renders like Hono now, so delete this skip too',
      ).toBeDefined()
    })
  }
})
