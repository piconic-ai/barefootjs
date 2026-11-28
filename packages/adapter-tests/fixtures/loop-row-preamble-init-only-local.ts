import { createFixture } from '../src/types'

/**
 * A row preamble reading a const that only init can compute (its initializer
 * calls a block-bodied local function). The client template cannot evaluate
 * the preamble, so it leaves the rows to the loop's first run in init.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-init-only-local',
  description: 'A loop row preamble reading an init-only const leaves the rows to init instead of throwing in the client template',
  source: `
'use client'
export function LoopRowPreambleInitOnlyLocal({ rows }: { rows: string[] }) {
  function suffix() {
    const s = '!'
    return s
  }
  const mark = suffix()
  return <ul>{rows.map((r) => { const label = r + mark; return <li key={r}>{label}</li> })}</ul>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'loop-row-preamble-init-only-local-client' }],
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="a"><!--bf:s0-->a!<!--/--></li>
      <li data-key="b"><!--bf:s0-->b!<!--/--></li>
    </ul>
  `,
})
