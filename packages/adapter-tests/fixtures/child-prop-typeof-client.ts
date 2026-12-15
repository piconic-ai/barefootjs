import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'child-prop-typeof-client',
  description: 'Defer the child call in child-prop-typeof to the client',
  source: `
'use client'
function Kid(props: { v: unknown }) {
  return <i>{String(props.v)}</i>
}

export function ChildPropTypeof(props: { x: string }) {
  return <div>{/* @client */ props.x ? <Kid v={typeof props.x} /> : null}</div>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
