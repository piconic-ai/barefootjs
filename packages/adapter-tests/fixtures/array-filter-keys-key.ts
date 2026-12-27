import { createFixture } from '../src/types'

/**
 * `keys()` behind a `.filter()` yields the positions in the filtered array:
 * the predicate reads the element, not the key.
 */
export const fixture = createFixture({
  id: 'array-filter-keys-key',
  description: 'filter().keys().map reading the key',
  source: `
'use client'
function ArrayFilterKeysKey({ items }: { items: string[] }) {
  return (
    <ul>
      {items.filter(x => x !== '').keys().map(k => (
        <li key={k}>{k}</li>
      ))}
    </ul>
  )
}
export { ArrayFilterKeysKey }
`,
  props: { items: ['apple', '', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0-->0<!--/--></li>
      <li data-key="1"><!--bf:s0-->1<!--/--></li>
    </ul>
  `,
})
