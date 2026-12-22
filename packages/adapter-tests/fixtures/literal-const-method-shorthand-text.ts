import { createFixture } from '../src/types'

/**
 * The method-shorthand sibling of #3985: refused like an arrow member
 * (`memo-literal-const-method-length`), since a template has no form for it.
 */
export const fixture = createFixture({
  id: 'literal-const-method-shorthand-text',
  description: 'A literal const method written in shorthand renders its result in text',
  source: `
'use client'
export function LiteralConstMethodShorthandText(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count() { return b.length } }
  return <p>{api.count()}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'literal-const-method-shorthand-text-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
