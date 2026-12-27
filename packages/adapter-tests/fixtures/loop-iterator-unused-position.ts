import { createFixture } from '../src/types'

/**
 * A position param the row does not read leaves an `Object.entries` loop as
 * it is without one. A nested declaration, an attribute name or a tag spelled
 * like the param is not a read of it.
 */
export const fixture = createFixture({
  id: 'loop-iterator-unused-position',
  description: 'An unread position param over Object.entries changes nothing',
  source: `
'use client'
function LoopIteratorUnusedPosition({ counts }: { counts: Record<string, number> }) {
  return (
    <div>
      <ul>{Object.entries(counts).map(([k, v], _i) => <li key={k}>{k}={v}</li>)}</ul>
      <ul>{Object.entries(counts).map(([k, v], i) => <li key={k}><i>x</i>{v}</li>)}</ul>
      <ul>{Object.entries(counts).map(([k, v], id) => <li key={k} id={k}>{v}</li>)}</ul>
      <ul>{Object.entries(counts).map(([k, v], i) => <li key={k} onClick={() => { const i = k; console.log(i) }}>{v}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorUnusedPosition }
`,
  props: { counts: { apple: 3, banana: 5 } },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s2">
        <li data-key="apple"><!--bf:s0-->apple<!--/-->=<!--bf:s1-->3<!--/--></li>
        <li data-key="banana"><!--bf:s0-->banana<!--/-->=<!--bf:s1-->5<!--/--></li>
      </ul>
      <ul bf="s4">
        <li data-key="apple"><i>x</i><!--bf:s3-->3<!--/--></li>
        <li data-key="banana"><i>x</i><!--bf:s3-->5<!--/--></li>
      </ul>
      <ul bf="s7">
        <li bf="s6" data-key="apple" id="apple"><!--bf:s5-->3<!--/--></li>
        <li bf="s6" data-key="banana" id="banana"><!--bf:s5-->5<!--/--></li>
      </ul>
      <ul bf="s10">
        <li bf="s9" data-key="apple"><!--bf:s8-->3<!--/--></li>
        <li bf="s9" data-key="banana"><!--bf:s8-->5<!--/--></li>
      </ul>
    </div>
  `,
})
