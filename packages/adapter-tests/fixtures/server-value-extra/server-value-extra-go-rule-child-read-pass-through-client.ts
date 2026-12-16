import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-pass-through-client',
  description: 'A client-only call with a child forwarding the prop to a grandchild',
  source: `
'use client'
function Grand({ value }: { value: string }) { return <p>{value}</p> }
function Child({ value }: { value: string }) { return <Grand value={value} /> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
