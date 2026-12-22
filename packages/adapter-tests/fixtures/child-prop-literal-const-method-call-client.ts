import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'child-prop-literal-const-method-call-client',
  description: 'The client-directive escape of child prop literal const method call',
  source: `
'use client'
function Kid(props: { n?: number }) {
  return <i>{props.n}</i>
}

export function ChildPropLiteralConstMethodCallClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count: () => b.length }
  return <div>{/* @client */ b ? <Kid n={api.count()} /> : null}</div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
