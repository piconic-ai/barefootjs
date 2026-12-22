import { createFixture } from '../src/types'

/**
 * A method whose result has no kind its syntax tells: whether the server
 * render shows nothing for it cannot be known, so it is not refused.
 */
export const fixture = createFixture({
  id: 'literal-const-method-unknown-result-read',
  description: 'A literal const method returning a list element renders it (#4159)',
  source: `
'use client'
export function LiteralConstMethodUnknownResultRead(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { first() { return b[0] } }
  return <p>{api.first()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->y<!--/--></p>
  `,
})
