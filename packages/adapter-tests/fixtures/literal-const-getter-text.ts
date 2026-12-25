import { createFixture } from '../src/types'

/**
 * The getter sibling of `literal-const-method-shorthand-text`.
 */
export const fixture = createFixture({
  id: 'literal-const-getter-text',
  description: 'A literal const getter renders its result in text',
  source: `
'use client'
export function LiteralConstGetterText(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { get count() { return b.length } }
  return <p>{api.count}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'literal-const-getter-text-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
