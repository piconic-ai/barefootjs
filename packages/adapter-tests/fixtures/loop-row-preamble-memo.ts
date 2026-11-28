import { createFixture } from '../src/types'

/**
 * A row preamble local reading a memo over a signal (the memo twin of
 * `keyed-row-branch-preamble-signal`): the client template computes it from
 * the signal's initial value.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-memo',
  description: 'A loop row preamble reading a memo renders each row from the initial value in the client template',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function LoopRowPreambleMemo({ rows }: { rows: string[] }) {
  const [mark, setMark] = createSignal('!')
  const doubled = createMemo(() => mark() + mark())
  return (
    <div>
      <button className="more" onClick={() => setMark(mark() + '?')}>more</button>
      <ul>{rows.map((r) => { const label = r + doubled(); return <li key={r}>{label}</li> })}</ul>
    </div>
  )
}
`,
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <div bf-s="test">
      <button bf="s0" class="more">more</button>
      <ul bf="s2">
        <li data-key="a"><!--bf:s1-->a!!<!--/--></li>
        <li data-key="b"><!--bf:s1-->b!!<!--/--></li>
      </ul>
    </div>
  `,
})
