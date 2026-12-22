import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'literal-const-method-shorthand-child-prop-client',
  description: 'The client-directive escape of literal const method shorthand child prop',
  source: `
'use client'
function Kid(props: { n?: number }) {
  return <i>{props.n}</i>
}

export function LiteralConstMethodShorthandChildPropClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count() { return b.length } }
  return <div>{/* @client */ b ? <Kid n={api.count()} /> : null}</div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
