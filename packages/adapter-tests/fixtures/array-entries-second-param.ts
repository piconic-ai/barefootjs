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
        <li key={v} title={String(i)}>
          {i === 0 ? <b>first</b> : <i>{i}</i>}: {[v].map(t => <span key={t}>{i}{t}</span>)}
        </li>
      ))}
    </ul>
  )
}
export { ArrayEntriesSecondParam }
`,
  props: { items: ['apple', 'cherry', 'banana'] },
  expectedHtml: `
    <ul bf-s="test" bf="s5">
      <li bf="s4" data-key="apple" title="0">
        <b bf-c="s0">first</b>: 
        <span data-key-1="apple"><!--bf:s2-->0<!--/--><!--bf:s3-->apple<!--/--></span>
      </li>
      <li bf="s4" data-key="cherry" title="1">
        <i bf-c="s0"><!--bf:s1-->1<!--/--></i>: 
        <span data-key-1="cherry"><!--bf:s2-->1<!--/--><!--bf:s3-->cherry<!--/--></span>
      </li>
      <li bf="s4" data-key="banana" title="2">
        <i bf-c="s0"><!--bf:s1-->2<!--/--></i>: 
        <span data-key-1="banana"><!--bf:s2-->2<!--/--><!--bf:s3-->banana<!--/--></span>
      </li>
    </ul>
  `,
})
