import { createFixture } from '../src/types'

/**
 * Row preamble locals computed from module consts of each value kind: a
 * string, a number, an object member and an array's length. Each local is
 * read in the row's text, its attribute and a condition.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-module-const-reads',
  description: 'Loop row preamble locals from string, number, object and array module consts render in every position',
  source: `
'use client'
const P = 'p-'
const N = 2
const O = { k: 3 }
const A = ['x', 'y', 'z']
export function LoopRowPreambleModuleConstReads({ rows }: { rows: string[] }) {
  return (
    <ul>
      {rows.map((r) => {
        const label = P + r
        const n = N + O.k
        const len = A.length
        return <li key={r} title={label}>{label}:{n}:{len}{len > 2 ? <b>many</b> : <i>few</i>}</li>
      })}
    </ul>
  )
}
`,
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <ul bf-s="test" bf="s4">
      <li bf="s3" data-key="a" title="p-a"><!--bf:s0-->p-a<!--/-->:<!--bf:s1-->5<!--/-->:<!--bf:s2-->3<!--/--><b>many</b></li>
      <li bf="s3" data-key="b" title="p-b"><!--bf:s0-->p-b<!--/-->:<!--bf:s1-->5<!--/-->:<!--bf:s2-->3<!--/--><b>many</b></li>
    </ul>
  `,
})
