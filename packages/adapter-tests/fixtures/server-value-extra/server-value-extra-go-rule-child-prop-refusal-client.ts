import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-prop-refusal-client',
  description: 'A client-only child-prop constructor value',
  source: `
'use client'
function Child({ value }: { value: string }) { return <p>{value}</p> }

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
