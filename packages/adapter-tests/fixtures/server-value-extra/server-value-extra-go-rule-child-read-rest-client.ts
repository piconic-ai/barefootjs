import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-rest-client',
  description: 'A client-only call with a rest member',
  source: `
'use client'
function Child({ ...rest }: { value: string }) { return <p>{rest.value}</p> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
