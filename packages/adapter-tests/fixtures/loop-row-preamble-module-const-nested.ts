import { createFixture } from '../src/types'

/**
 * A nested loop whose inner row preamble reads a module const and the outer
 * row's item, beside an outer row preamble reading another module const.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-module-const-nested',
  description: 'Outer and inner loop row preambles reading module consts render every row',
  source: `
'use client'
const SEP = '/'
const STEP = { by: 10 }
export function LoopRowPreambleModuleConstNested({ rows }: { rows: { id: string; ns: number[] }[] }) {
  return (
    <ul>
      {rows.map((row) => {
        const head = row.id + SEP
        return (
          <li key={row.id}>
            {head}
            {row.ns.map((n) => { const v = n * STEP.by; return <span key={n}>{head}{v}</span> })}
          </li>
        )
      })}
    </ul>
  )
}
`,
  props: { rows: [{ id: 'a', ns: [1, 2] }, { id: 'b', ns: [3] }] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li bf="s0" data-key="a">
        <!--bf:s1-->a/<!--/-->
        <span data-key-1="1">a/10</span>
        <span data-key-1="2">a/20</span>
      </li>
      <li bf="s0" data-key="b"><!--bf:s1-->b/<!--/--><span data-key-1="3">b/30</span></li>
    </ul>
  `,
})
