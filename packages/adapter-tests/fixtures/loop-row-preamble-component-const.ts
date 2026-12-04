import { createFixture } from '../src/types'

/**
 * Row preamble locals computed from component consts: an object, and a
 * string reading a prop.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-component-const',
  description: 'A loop row preamble reading component consts, one over a prop, renders each row in the client template',
  source: `
'use client'
export function LoopRowPreambleComponentConst({ rows, tag = 't' }: { rows: string[]; tag?: string }) {
  const o = { k: 1 }
  const prefix = tag + ':'
  return <ul>{rows.map((r) => { const label = prefix + r + o.k; const k = o.k + 1; return <li key={r}>{label}|{k}</li> })}</ul>
}
`,
  props: { rows: ['a', 'b'] },
  dataPoints: [{ name: 'tag-supplied', props: { rows: ['c'], tag: 'u' } }],
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="a"><!--bf:s0-->t:a1<!--/-->|<!--bf:s1-->2<!--/--></li>
      <li data-key="b"><!--bf:s0-->t:b1<!--/-->|<!--bf:s1-->2<!--/--></li>
    </ul>
  `,
})
