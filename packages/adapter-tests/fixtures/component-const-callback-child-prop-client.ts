import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-child-prop-client',
  description: 'The client-directive escape of a callback-computed const handed to a child',
  source: `
'use client'
function Kid(props: { label?: string }) {
  return <i>{props.label}</i>
}

export function ComponentConstCallbackChildPropClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <div>{/* @client */ b ? <Kid label={joined} /> : null}</div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
