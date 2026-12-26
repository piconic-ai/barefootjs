import { createFixture } from '../src/types'

/**
 * A `[key, value]` pair pattern that leaves one slot out: each name binds the
 * slot it stands in, not the backend's next loop variable.
 */
export const fixture = createFixture({
  id: 'object-entries-hole',
  description: 'entries().map with a hole or a missing slot in the pair pattern',
  source: `
'use client'
function ObjectEntriesHole({ counts, items }: { counts: Record<string, number>; items: string[] }) {
  return (
    <div>
      <ul>{Object.entries(counts).map(([, value]) => <li key={value}>{value}</li>)}</ul>
      <ul>{Object.entries(counts).map(([key]) => <li key={key}>{key}</li>)}</ul>
      <ul>{items.entries().map(([, item]) => <li key={item}>{item}</li>)}</ul>
      <ul>{items.entries().map(([i]) => <li key={i}>{i}</li>)}</ul>
    </div>
  )
}
export { ObjectEntriesHole }
`,
  props: { counts: { apple: 3, banana: 5 }, items: ['x', 'y'] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li data-key="3"><!--bf:s0-->3<!--/--></li>
        <li data-key="5"><!--bf:s0-->5<!--/--></li>
      </ul>
      <ul bf="s3">
        <li data-key="apple"><!--bf:s2-->apple<!--/--></li>
        <li data-key="banana"><!--bf:s2-->banana<!--/--></li>
      </ul>
      <ul bf="s5">
        <li data-key="x"><!--bf:s4-->x<!--/--></li>
        <li data-key="y"><!--bf:s4-->y<!--/--></li>
      </ul>
      <ul bf="s7">
        <li data-key="0"><!--bf:s6-->0<!--/--></li>
        <li data-key="1"><!--bf:s6-->1<!--/--></li>
      </ul>
    </div>
  `,
})
