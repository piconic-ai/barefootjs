import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-conditional-client',
  description: 'Client escape for A conditional child reads its input in an active branch',
  source: `
'use client'
function Child({ value }: { value: string }) { return <p>{value}</p> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
