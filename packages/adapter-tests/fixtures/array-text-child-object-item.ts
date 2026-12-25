import { createFixture } from '../src/types'

/**
 * A plain object among the items of an array child renders nothing, and the
 * other items render as usual.
 */
export const fixture = createFixture({
  id: 'array-text-child-object-item',
  description: 'A plain object among the items of an array child renders nothing',
  source: `
'use client'
export function ArrayTextChildObjectItem({ xs }: { xs: any[] }) {
  return <p>{xs}</p>
}
`,
  props: { xs: [{ a: 1 }, 'b'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->b<!--/--></p>
  `,
})
