import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'literal-const-method-shorthand-text-client',
  description: 'The client-directive escape of a literal const shorthand method read in text',
  source: `
'use client'
export function LiteralConstMethodShorthandTextClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count() { return b.length } }
  return <p>{/* @client */ api.count()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
