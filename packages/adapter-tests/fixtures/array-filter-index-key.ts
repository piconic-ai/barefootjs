import { createFixture } from '../src/types'

/**
 * The index of a `.map()` behind a `.filter()` is the row's place among the
 * kept elements, not among the source's.
 */
export const fixture = createFixture({
  id: 'array-filter-index-key',
  description: 'filter().map reading the index',
  source: `
'use client'
function ArrayFilterIndexKey({ items }: { items: string[] }) {
  return (
    <ul>
      {items.filter(x => x !== '').map((x, i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  )
}
export { ArrayFilterIndexKey }
`,
  props: { items: ['apple', '', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0-->0<!--/--></li>
      <li data-key="1"><!--bf:s0-->1<!--/--></li>
    </ul>
  `,
})
