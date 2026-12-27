import { createFixture } from '../src/types'

/**
 * The second param of a `.map()` over `.entries()` / `.keys()` is the row's
 * position, whatever the first param binds. Behind a `.filter()` it counts the
 * kept rows.
 */
export const fixture = createFixture({
  id: 'array-entries-second-param',
  description: 'entries()/keys() map callbacks reading the second param',
  source: `
'use client'
function ArrayEntriesSecondParam({ items }: { items: string[] }) {
  return (
    <div>
      <ul>
        {items.filter(x => x !== '').entries().map(([k, v], i) => (
          <li key={k}>{i}: {k}={v}</li>
        ))}
      </ul>
      <ul>
        {items.filter(x => x !== '').entries().map(([, v], i) => (
          <li key={v}>{i}: {v}</li>
        ))}
      </ul>
      <ul>
        {items.entries().map((pair, i) => {
          const next = i + 1
          return <li key={pair[0]} title={String(i)}>{next}: {pair[1]}</li>
        })}
      </ul>
      <ul>
        {items.keys().map((k, i) => (
          <li key={k}>{i}</li>
        ))}
      </ul>
    </div>
  )
}
export { ArrayEntriesSecondParam }
`,
  props: { items: ['apple', '', 'banana'] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s3">
        <li data-key="0"><!--bf:s2-->0<!--/-->: <!--bf:s0-->0<!--/-->=<!--bf:s1-->apple<!--/--></li>
        <li data-key="1"><!--bf:s2-->1<!--/-->: <!--bf:s0-->1<!--/-->=<!--bf:s1-->banana<!--/--></li>
      </ul>
      <ul bf="s6">
        <li data-key="apple"><!--bf:s4-->0<!--/-->: <!--bf:s5-->apple<!--/--></li>
        <li data-key="banana"><!--bf:s4-->1<!--/-->: <!--bf:s5-->banana<!--/--></li>
      </ul>
      <ul bf="s10">
        <li bf="s8" data-key="0" title="0"><!--bf:s9-->1<!--/-->: <!--bf:s7-->apple<!--/--></li>
        <li bf="s8" data-key="1" title="1"><!--bf:s9-->2<!--/-->: <!--bf:s7--><!--/--></li>
        <li bf="s8" data-key="2" title="2"><!--bf:s9-->3<!--/-->: <!--bf:s7-->banana<!--/--></li>
      </ul>
      <ul bf="s12">
        <li data-key="0"><!--bf:s11-->0<!--/--></li>
        <li data-key="1"><!--bf:s11-->1<!--/--></li>
        <li data-key="2"><!--bf:s11-->2<!--/--></li>
      </ul>
    </div>
  `,
})
