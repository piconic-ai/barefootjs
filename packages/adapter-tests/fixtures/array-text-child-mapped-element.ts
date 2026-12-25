import { createFixture } from '../src/types'

/**
 * One element of a `.map()` result whose callback returns an array, read by
 * index and by `.at()` (limitation `array-text-child`).
 */
export const fixture = createFixture({
  id: 'array-text-child-mapped-element',
  description: 'An element of a mapped array that is itself an array renders its items',
  source: `
'use client'
export function ArrayTextChildMappedElement(props: { rows: { tags: string[] }[] }) {
  return <div><p>{props.rows.map(r => r.tags)[0]}</p><p>{props.rows.map(r => r.tags).at(1)}</p></div>
}
`,
  props: { rows: [{ tags: ['a', 'b'] }, { tags: ['c', 'd'] }] },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->ab<!--/--></p>
      <p bf="s3"><!--bf:s2-->cd<!--/--></p>
    </div>
  `,
})
