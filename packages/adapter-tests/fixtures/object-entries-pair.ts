import { createFixture } from '../src/types'

/**
 * An `Object.entries(o)` row bound to ONE name: the name is the
 * `[key, value]` pair, not the value the backend's own map loop yields.
 */
export const fixture = createFixture({
  id: 'object-entries-pair',
  description: 'Object.entries(prop).map with the pair bound to one name',
  source: `
'use client'
function ObjectEntriesPair({ counts }: { counts: Record<string, number> }) {
  return (
    <ul>
      {Object.entries(counts).map(pair => (
        <li key={pair[0]}>{pair[0]}: {pair[1]}</li>
      ))}
    </ul>
  )
}
export { ObjectEntriesPair }
`,
  props: { counts: { apple: 3, banana: 5 } },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="apple"><!--bf:s0-->apple<!--/-->: <!--bf:s1-->3<!--/--></li>
      <li data-key="banana"><!--bf:s0-->banana<!--/-->: <!--bf:s1-->5<!--/--></li>
    </ul>
  `,
})
