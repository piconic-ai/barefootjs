import { createFixture } from '../src/types'

/**
 * `Object.keys/values(record).map((row, i) => …)`: `row` is the key or value
 * and `i` is the row's position. The component also takes a prop named `i`,
 * which a dropped binding reads instead.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position-record',
  description: 'The position param of a map over Object.keys / values of a record is the row position',
  source: `
'use client'
function LoopIteratorPositionRecord({ counts, i }: { counts: Record<string, number>; i?: string }) {
  return (
    <div title={i}>
      <ul>{Object.keys(counts).map((k, i) => <li key={k}>{i}:{k}</li>)}</ul>
      <ul>{Object.values(counts).map((v, i) => <li key={v}>{i}:{v}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPositionRecord }
`,
  props: { counts: { apple: 3, banana: 5 }, i: 'outer' },
  escapes: [{ kind: 'client-directive', fixture: 'loop-iterator-position-record-client' }],
  expectedHtml: `
    <div bf-s="test" bf="s8" title="outer">
      <ul bf="s3">
        <li bf="s2" data-key="apple"><!--bf:s0-->0<!--/-->:<!--bf:s1-->apple<!--/--></li>
        <li bf="s2" data-key="banana"><!--bf:s0-->1<!--/-->:<!--bf:s1-->banana<!--/--></li>
      </ul>
      <ul bf="s7">
        <li bf="s6" data-key="3"><!--bf:s4-->0<!--/-->:<!--bf:s5-->3<!--/--></li>
        <li bf="s6" data-key="5"><!--bf:s4-->1<!--/-->:<!--bf:s5-->5<!--/--></li>
      </ul>
    </div>
  `,
})
