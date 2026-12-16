import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-chain-broken',
  description: 'A supplied middle key cuts the default chain',
  source: `
'use client'
function Child({ a, b = a, c = b }: { a: string; b?: string; c?: string }) { return <p>{c}</p> }

export function Parent(props: { word: string }) {
  return <div><Child a={props.word.split('-')[0]} b="middle" /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->middle<!--/--></p></div>
  `,
})
