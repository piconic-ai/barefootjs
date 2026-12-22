import { createFixture } from '../src/types'

/**
 * A sibling of `component-const-mapped-join-read` whose callback has no
 * template form (a destructured parameter): the inline spelling is refused,
 * and so is the read of the const.
 */
export const fixture = createFixture({
  id: 'component-const-callback-unreadable-read',
  description: 'A component const running a callback with a destructured parameter renders its result (#4159)',
  source: `
'use client'
export function ComponentConstCallbackUnreadableRead(props: { b?: string[] }) {
  const { b = ['yz'] } = props
  const joined = b.map(([first]) => first).join('')
  return <p>{joined}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'component-const-callback-unreadable-read-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->y<!--/--></p>
  `,
})
