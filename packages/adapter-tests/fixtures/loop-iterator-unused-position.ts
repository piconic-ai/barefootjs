import { createFixture } from '../src/types'

/**
 * A position param the row never reads leaves the loop as it is without one:
 * `k` / `v` keep naming the key and the value.
 */
export const fixture = createFixture({
  id: 'loop-iterator-unused-position',
  description: 'An unread position param over keys/values/entries calls changes nothing',
  source: `
'use client'
function LoopIteratorUnusedPosition({ counts, items }: { counts: Record<string, number>; items: string[] }) {
  return (
    <div>
      <ul>{Object.entries(counts).map(([k, v], _i) => <li key={k}>{k}={v}</li>)}</ul>
      <ul>{Object.keys(counts).map((k, _i) => <li key={k}>{k}</li>)}</ul>
      <ul>{Object.values(counts).map((v, _i) => <li key={v}>{v}</li>)}</ul>
      <ul>{items.keys().map((n, _i) => <li key={n}>{n}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorUnusedPosition }
`,
  props: { counts: { apple: 3, banana: 5 }, items: ['x', 'y'] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s2">
        <li data-key="apple"><!--bf:s0-->apple<!--/-->=<!--bf:s1-->3<!--/--></li>
        <li data-key="banana"><!--bf:s0-->banana<!--/-->=<!--bf:s1-->5<!--/--></li>
      </ul>
      <ul bf="s4">
        <li data-key="apple"><!--bf:s3-->apple<!--/--></li>
        <li data-key="banana"><!--bf:s3-->banana<!--/--></li>
      </ul>
      <ul bf="s6">
        <li data-key="3"><!--bf:s5-->3<!--/--></li>
        <li data-key="5"><!--bf:s5-->5<!--/--></li>
      </ul>
      <ul bf="s8">
        <li data-key="0"><!--bf:s7-->0<!--/--></li>
        <li data-key="1"><!--bf:s7-->1<!--/--></li>
      </ul>
    </div>
  `,
})
