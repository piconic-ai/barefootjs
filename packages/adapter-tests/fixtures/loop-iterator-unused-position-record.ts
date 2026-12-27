import { createFixture } from '../src/types'

/**
 * A position param the row never renders leaves `Object.keys` / `values` rows
 * as they are without one: `k` stays the key and `v` the value.
 */
export const fixture = createFixture({
  id: 'loop-iterator-unused-position-record',
  description: 'An unrendered position param over Object.keys / values keeps the key and value bindings',
  source: `
'use client'
function LoopIteratorUnusedPositionRecord({ counts }: { counts: Record<string, number> }) {
  return (
    <div>
      <ul>{Object.keys(counts).map((k, _i) => <li key={k}>{k}</li>)}</ul>
      <ul>{Object.keys(counts).map((k, i) => <li key={k} onClick={() => console.log(i)}>{k}</li>)}</ul>
      <ul>{Object.values(counts).map((v, _i) => <li key={v}>{v}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorUnusedPositionRecord }
`,
  props: { counts: { apple: 3, banana: 5 } },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li data-key="apple"><!--bf:s0-->apple<!--/--></li>
        <li data-key="banana"><!--bf:s0-->banana<!--/--></li>
      </ul>
      <ul bf="s4">
        <li bf="s3" data-key="apple"><!--bf:s2-->apple<!--/--></li>
        <li bf="s3" data-key="banana"><!--bf:s2-->banana<!--/--></li>
      </ul>
      <ul bf="s6">
        <li data-key="3"><!--bf:s5-->3<!--/--></li>
        <li data-key="5"><!--bf:s5-->5<!--/--></li>
      </ul>
    </div>
  `,
})
