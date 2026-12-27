import { createFixture } from '../src/types'

/**
 * `Object.entries(o).map((row, i) => …)`: `i` is the row's position. The
 * component also takes a prop named `i`, which a dropped binding reads instead.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position',
  description: 'The position param of a map over Object.entries is the row position',
  source: `
'use client'
function LoopIteratorPosition({ counts, i }: { counts: Record<string, number>; i?: string }) {
  return (
    <div title={i}>
      <ul>{Object.entries(counts).map(([k, v], i) => <li key={k}>{i}:{k}={v}</li>)}</ul>
      <ul>{Object.entries(counts).map((pair, i) => <li key={pair[0]}>{i}:{pair[0]}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPosition }
`,
  props: { counts: { apple: 3, banana: 5 }, i: 'outer' },
  escapes: [{ kind: 'client-directive', fixture: 'loop-iterator-position-client' }],
  expectedHtml: `
    <div bf-s="test" bf="s9" title="outer">
      <ul bf="s4">
        <li bf="s3" data-key="apple"><!--bf:s0-->0<!--/-->:<!--bf:s1-->apple<!--/-->=<!--bf:s2-->3<!--/--></li>
        <li bf="s3" data-key="banana"><!--bf:s0-->1<!--/-->:<!--bf:s1-->banana<!--/-->=<!--bf:s2-->5<!--/--></li>
      </ul>
      <ul bf="s8">
        <li bf="s7" data-key="apple"><!--bf:s5-->0<!--/-->:<!--bf:s6-->apple<!--/--></li>
        <li bf="s7" data-key="banana"><!--bf:s5-->1<!--/-->:<!--bf:s6-->banana<!--/--></li>
      </ul>
    </div>
  `,
})
