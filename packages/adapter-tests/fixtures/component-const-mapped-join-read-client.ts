import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-mapped-join-read-client',
  description: 'The client-directive escape of a callback-computed component const read',
  source: `
'use client'
export function ComponentConstMappedJoinReadClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <p>{/* @client */ joined}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
