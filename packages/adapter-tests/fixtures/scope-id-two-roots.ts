import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a component the host places itself, twice in one page.
 * A root has no compiled parent, and a host's roots carry an empty call
 * path (a template runtime tracks none, `hono/jsx` used directly tracks
 * none), so the two are told apart by the occurrence number: `k = 0` for the
 * first, `k = 1` for the second, in render order. The suite renders it
 * through each runtime's `island(name, props)` (Hono: two siblings), not as
 * a harness root.
 */
export const fixture = createFixture({
  id: 'scope-id-two-roots',
  description: 'Two roots of one component on one page get ids told apart by the occurrence number',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function Clock({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(v => v + 1)}>{label}{n()}</button>
}
`,
  componentName: 'Clock',
  props: { label: 'tick' },
  expectedHtml: `
    <button bf-s="test" bf="s2"><!--bf:s0-->tick<!--/--><!--bf:s1-->0<!--/--></button>
  `,
})
