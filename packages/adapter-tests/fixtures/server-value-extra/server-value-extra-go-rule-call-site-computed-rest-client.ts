import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-computed-rest-client',
  description: 'Client escape for A computed rest read can read a supplied rest entry',
  source: `
'use client'
function Child({ pick, ...rest }: { pick: string; [key: string]: string }) { return <p>{rest[pick]}</p> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child pick="value" value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
