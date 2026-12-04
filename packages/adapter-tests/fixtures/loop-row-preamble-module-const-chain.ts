import { createFixture } from '../src/types'

/**
 * Row preamble locals reading module consts that read other module consts: a
 * number derived from an object's member and an object built from that
 * number.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-module-const-chain',
  description: 'A loop row preamble reading module consts derived from other module consts renders each row',
  source: `
'use client'
const base = { k: 1 }
const next = base.k + 1
const wrapped = { k: next }
export function LoopRowPreambleModuleConstChain({ rows }: { rows: string[] }) {
  return <ul>{rows.map((r) => { const n = next + wrapped.k; const label = r + base.k; return <li key={r}>{label}:{n}</li> })}</ul>
}
`,
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="a"><!--bf:s0-->a1<!--/-->:<!--bf:s1-->4<!--/--></li>
      <li data-key="b"><!--bf:s0-->b1<!--/-->:<!--bf:s1-->4<!--/--></li>
    </ul>
  `,
})
