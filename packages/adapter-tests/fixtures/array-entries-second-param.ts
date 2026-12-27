import { createFixture } from '../src/types'

/**
 * The second param of a `.map()` over `.entries()` with the key left out is the
 * row's position.
 */
export const fixture = createFixture({
  id: 'array-entries-second-param',
  description: 'entries() map callback reading the second param beside a left-out key',
  source: `
'use client'
function ArrayEntriesSecondParam({ items }: { items: string[] }) {
  return (
    <ul>
      {items.entries().map(([, v], i) => (
        <li key={v} title={String(i)}>{i}: {v}</li>
      ))}
    </ul>
  )
}
export { ArrayEntriesSecondParam }
`,
  props: { items: ['apple', 'cherry', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s3">
      <li bf="s2" data-key="apple" title="0"><!--bf:s0-->0<!--/-->: <!--bf:s1-->apple<!--/--></li>
      <li bf="s2" data-key="cherry" title="1"><!--bf:s0-->1<!--/-->: <!--bf:s1-->cherry<!--/--></li>
      <li bf="s2" data-key="banana" title="2"><!--bf:s0-->2<!--/-->: <!--bf:s1-->banana<!--/--></li>
    </ul>
  `,
})
