import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-find-read-client',
  description: 'The client-directive escape of a found element read',
  source: `
'use client'
export function ComponentConstCallbackFindReadClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const found = b.find(s => s !== '')
  return <p>{/* @client */ found}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
