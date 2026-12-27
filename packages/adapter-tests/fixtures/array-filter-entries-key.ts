import { createFixture } from '../src/types'

/**
 * The key of a destructured `entries()` pair behind a `.filter()` is the row's
 * place among the kept elements, not among the source's.
 */
export const fixture = createFixture({
  id: 'array-filter-entries-key',
  description: 'filter().entries().map reading the destructured key',
  source: `
'use client'
function ArrayFilterEntriesKey({ items }: { items: string[] }) {
  return (
    <ul>
      {items.filter(x => x !== '').entries().map(([k, v]) => (
        <li key={k}>{k}: {v}</li>
      ))}
    </ul>
  )
}
export { ArrayFilterEntriesKey }
`,
  props: { items: ['apple', '', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="0"><!--bf:s0-->0<!--/-->: <!--bf:s1-->apple<!--/--></li>
      <li data-key="1"><!--bf:s0-->1<!--/-->: <!--bf:s1-->banana<!--/--></li>
    </ul>
  `,
})
