import { createFixture } from '../src/types'

/**
 * A row preamble reading a parameter prop whose default allocates
 * (`marks = ['*']`), read nowhere else: the client template binds the prop
 * with its default, so an omitted prop renders the default.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-param-default',
  description: 'A loop row preamble reading a parameter prop with an array default renders the default in the client template',
  source: `
'use client'
export function LoopRowPreambleParamDefault({ rows, marks = ['*'] }: { rows: string[]; marks?: string[] }) {
  return <ul>{rows.map((r) => { const label = r + marks[0]; return <li key={r}>{label}</li> })}</ul>
}
`,
  props: { rows: ['a', 'b'] },
  dataPoints: [{ name: 'marks-supplied', props: { rows: ['c'], marks: ['#'] } }],
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="a"><!--bf:s0-->a*<!--/--></li>
      <li data-key="b"><!--bf:s0-->b*<!--/--></li>
    </ul>
  `,
})
