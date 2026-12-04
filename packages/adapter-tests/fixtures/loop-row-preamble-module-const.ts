import { createFixture } from '../src/types'

/**
 * A `.map()` row preamble building an object from a module const's member
 * (`const x = { k: o.k, id: r }`). The client template evaluates the preamble
 * at module scope, so it has to see the const's value, not a name only init
 * declares.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-module-const',
  description: 'A loop row preamble reading a module const renders each row in the client template',
  source: `
'use client'
const o = { k: 1 }
export function LoopRowPreambleModuleConst({ rows }: { rows: string[] }) {
  return <ul>{rows.map((r) => { const x = { k: o.k, id: r }; return <li key={r}>{x.k}:{x.id}</li> })}</ul>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'loop-row-preamble-module-const-client' }],
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="a"><!--bf:s0-->1<!--/-->:<!--bf:s1-->a<!--/--></li>
      <li data-key="b"><!--bf:s0-->1<!--/-->:<!--bf:s1-->b<!--/--></li>
    </ul>
  `,
})
