/**
 * Hono Adapter Tests
 *
 * Single mandatory `runAdapterConformanceTests` call below covers every
 * shared conformance suite the adapter contract defines today and any
 * future ones added to that function.
 */

import { HonoAdapter } from '../src/adapter'
import { runAdapterConformanceTests } from '@barefootjs/adapter-tests'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { conformancePins } from '../src/conformance-pins'
import { renderDivergences } from '../src/render-divergences'

runAdapterConformanceTests({
  name: 'hono',
  factory: () => new HonoAdapter(),
  render: renderHonoComponent,
  // No `island(name, props)` API: a Hono app renders a compiled component as
  // JSX (`<Counter initial={1} />`) wherever it wants one, which is the
  // reference render itself.
  renderIslands: null,
  // The reference: its ids are the expectation the other adapters are held to.
  scopeIdReference: true,
  // Hono's SSR runtime is JS — broad `acceptsTemplateCall` covers
  // every conformance case. `conformancePins` is empty (no pins) but
  // still wired through for uniformity with the other 7 adapters.
  expectedDiagnostics: conformancePins,
  skipJsx: Object.keys(renderDivergences),
  skipMarkerConformance: new Set<string>([
    // TodoApp's keyed `.map` carries a `/* @client */` marker, which
    // the compiler intentionally elides on the SSR side (loop body
    // materialises at hydrate time). Marker conformance then sees
    // one fewer slot id in the SSR template than the IR declares
    // (s6 in this case). Real compiler contract, not drift — pin
    // the gap here until the marker checker learns about
    // client-only loops.
    'todo-app',
    // #1467 Phase 2e: DataTablePreviewDemo's keyed `.map` over the
    // `/* @client */`-sorted memo elides its slot id from the SSR
    // template the same way TodoApp's does.
    'data-table',
  ]),
})
