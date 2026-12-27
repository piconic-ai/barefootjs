import { createFixture } from '../src/types'

/**
 * An unfiltered `keys()` yields the array's positions: the row's param is the
 * index, in the server render and the client's rows alike.
 */
export const fixture = createFixture({
  id: 'array-keys-map',
  description: 'keys().map reading the key',
  source: `
'use client'
function ArrayKeysMap({ items }: { items: string[] }) {
  return (
    <ul>
      {items.keys().map(k => (
        <li key={k}>{k}</li>
      ))}
    </ul>
  )
}
export { ArrayKeysMap }
`,
  props: { items: ['apple', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0-->0<!--/--></li>
      <li data-key="1"><!--bf:s0-->1<!--/--></li>
    </ul>
  `,
})
