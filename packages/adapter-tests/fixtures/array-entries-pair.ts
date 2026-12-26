import { createFixture } from '../src/types'

/**
 * An `arr.entries()` row bound to ONE name: the name is the `[index, value]`
 * pair. Behind a `.filter()`, the predicate reads the element and the index is
 * the row's place among the kept elements.
 */
export const fixture = createFixture({
  id: 'array-entries-pair',
  description: 'filter().entries().map with the pair bound to one name',
  source: `
'use client'
function ArrayEntriesPair({ items }: { items: string[] }) {
  return (
    <ul>
      {items.filter(x => x !== '').entries().map(pair => (
        <li key={pair[0]}>{pair[0]}: {pair[1]}</li>
      ))}
    </ul>
  )
}
export { ArrayEntriesPair }
`,
  props: { items: ['apple', '', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="0"><!--bf:s0-->0<!--/-->: <!--bf:s1-->apple<!--/--></li>
      <li data-key="1"><!--bf:s0-->1<!--/-->: <!--bf:s1-->banana<!--/--></li>
    </ul>
  `,
})
