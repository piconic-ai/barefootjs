import { createFixture } from '../src/types'

/**
 * A position param the row never renders leaves `Object.values` rows
 * as they are without one: `v` stays the value.
 */
export const fixture = createFixture({
  id: 'loop-iterator-unused-position-record',
  description: 'An unrendered position param over Object.values keeps the value binding',
  source: `
'use client'
function LoopIteratorUnusedPositionRecord({ counts }: { counts: Record<string, number> }) {
  return (
    <div>
      <ul>{Object.values(counts).map((v, _i) => <li key={v}>{v}</li>)}</ul>
      <ul>{Object.values(counts).map((v, i) => <li key={v} onClick={() => console.log(i)}>{v}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorUnusedPositionRecord }
`,
  props: { counts: { apple: 3, banana: 5 } },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li data-key="3"><!--bf:s0-->3<!--/--></li>
        <li data-key="5"><!--bf:s0-->5<!--/--></li>
      </ul>
      <ul bf="s4">
        <li bf="s3" data-key="3"><!--bf:s2-->3<!--/--></li>
        <li bf="s3" data-key="5"><!--bf:s2-->5<!--/--></li>
      </ul>
    </div>
  `,
})
