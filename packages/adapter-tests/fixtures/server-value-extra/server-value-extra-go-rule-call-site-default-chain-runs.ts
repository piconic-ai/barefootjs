import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-chain-runs',
  description: 'Omitted intermediate keys read the whole default chain',
  source: `
'use client'
function Child({ a, b = a, c = b }: { a: string; b?: string; c?: string }) { return <p>{c}</p> }

export function Parent(props: { word: string }) {
  return <div><Child a={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-default-chain-runs-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
