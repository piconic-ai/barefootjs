import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-unreadable-read-client',
  description: 'The client-directive escape of a component const with a destructured callback parameter',
  source: `
'use client'
export function ComponentConstCallbackUnreadableReadClient(props: { b?: string[] }) {
  const { b = ['yz'] } = props
  const joined = b.map(([first]) => first).join('')
  return <p>{/* @client */ joined}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
