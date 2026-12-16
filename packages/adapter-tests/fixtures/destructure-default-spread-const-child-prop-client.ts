import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-spread-const-child-prop-client',
  description: 'Defer the child call in destructure-default-spread-const-child-prop to the client',
  source: `
'use client'
function Kid(props: { n: number }) {
  return <i>{props.n}</i>
}

export function DestructureDefaultSpreadConstChildProp(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const local = [...b, 'z']
  return <div>{/* @client */ b ? <Kid n={local.length} /> : null}</div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
