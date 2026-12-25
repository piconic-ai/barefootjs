import { createFixture } from '../src/types'

/**
 * A component const array one of whose items is the result of an array method
 * with a callback, read as a text child.
 */
export const fixture = createFixture({
  id: 'array-const-callback-item',
  description: 'An array const holding a found element renders it',
  source: `
'use client'
export function ArrayConstCallbackItem(props: { xs: string[] }) {
  const items = ['a', props.xs.find(x => x !== 'b')]
  return <p>{items}</p>
}
`,
  props: { xs: ['b', 'c'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ac<!--/--></p>
  `,
})
