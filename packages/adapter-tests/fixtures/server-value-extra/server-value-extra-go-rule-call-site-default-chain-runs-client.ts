import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-chain-runs-client',
  description: 'Client escape for Omitted intermediate keys read the whole default chain',
  source: `
'use client'
function Child({ a, b = a, c = b }: { a: string; b?: string; c?: string }) { return <p>{c}</p> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child a={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
