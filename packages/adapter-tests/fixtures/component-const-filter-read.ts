import { createFixture } from '../src/types'

/**
 * A component const computed by `.filter()` with a callback, read as a text
 * child.
 */
export const fixture = createFixture({
  id: 'component-const-filter-read',
  description: 'A component const holding a filtered array renders its items',
  source: `
'use client'
export function ComponentConstFilterRead(props: { xs: string[] }) {
  const tags = props.xs.filter(x => x !== 'b')
  return <p>{tags}</p>
}
`,
  props: { xs: ['a', 'b', 'c'] },
  escapes: [{ kind: 'client-directive', fixture: 'component-const-filter-read-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ac<!--/--></p>
  `,
})
