import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'literal-const-getter-text-client',
  description: 'The client-directive escape of a literal const getter read in text',
  source: `
'use client'
export function LiteralConstGetterTextClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { get count() { return b.length } }
  return <p>{/* @client */ api.count}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
