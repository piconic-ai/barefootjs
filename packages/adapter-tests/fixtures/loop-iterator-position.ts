import { createFixture } from '../src/types'

/**
 * `.map((row, i) => …)` over `entries()` / `keys()` / `Object.entries()` /
 * `Object.keys()` / `Object.values()`: `i` is the row's position. The
 * component also takes a prop named `i`, which a dropped binding reads instead.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position',
  description: 'The position param of a map over an entries/keys/values call is the row position',
  source: `
'use client'
function LoopIteratorPosition({ counts, items, i }: { counts: Record<string, number>; items: string[]; i?: string }) {
  return (
    <div title={i}>
      <ul>{Object.entries(counts).map(([k, v], i) => <li key={k}>{i}:{k}={v}</li>)}</ul>
      <ul>{Object.keys(counts).map((k, i) => <li key={k}>{i}:{k}</li>)}</ul>
      <ul>{Object.values(counts).map((v, i) => <li key={v}>{i}:{v}</li>)}</ul>
      <ul>{items.entries().map(([n, item], i) => <li key={n}>{i}:{item}</li>)}</ul>
      <ul>{items.keys().map((n, i) => <li key={n}>{i}:{n}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPosition }
`,
  props: { counts: { apple: 3, banana: 5 }, items: ['x', 'y'], i: 'outer' },
  escapes: [{ kind: 'client-directive', fixture: 'loop-iterator-position-client' }],
  expectedHtml: `
    <div bf-s="test" bf="s21" title="outer">
      <ul bf="s4">
        <li bf="s3" data-key="apple"><!--bf:s0-->0<!--/-->:<!--bf:s1-->apple<!--/-->=<!--bf:s2-->3<!--/--></li>
        <li bf="s3" data-key="banana"><!--bf:s0-->1<!--/-->:<!--bf:s1-->banana<!--/-->=<!--bf:s2-->5<!--/--></li>
      </ul>
      <ul bf="s8">
        <li bf="s7" data-key="apple"><!--bf:s5-->0<!--/-->:<!--bf:s6-->apple<!--/--></li>
        <li bf="s7" data-key="banana"><!--bf:s5-->1<!--/-->:<!--bf:s6-->banana<!--/--></li>
      </ul>
      <ul bf="s12">
        <li bf="s11" data-key="3"><!--bf:s9-->0<!--/-->:<!--bf:s10-->3<!--/--></li>
        <li bf="s11" data-key="5"><!--bf:s9-->1<!--/-->:<!--bf:s10-->5<!--/--></li>
      </ul>
      <ul bf="s16">
        <li bf="s15" data-key="0"><!--bf:s13-->0<!--/-->:<!--bf:s14-->x<!--/--></li>
        <li bf="s15" data-key="1"><!--bf:s13-->1<!--/-->:<!--bf:s14-->y<!--/--></li>
      </ul>
      <ul bf="s20">
        <li bf="s19" data-key="0"><!--bf:s17-->0<!--/-->:<!--bf:s18-->0<!--/--></li>
        <li bf="s19" data-key="1"><!--bf:s17-->1<!--/-->:<!--bf:s18-->1<!--/--></li>
      </ul>
    </div>
  `,
})
