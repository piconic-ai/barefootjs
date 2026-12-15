import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-loop-client',
  description: 'A client-only call with a conditional inside a loop',
  source: `
'use client'
function Child(props: { value: string }) { return <ul>{['row'].map(row => <li key={row}>{row && props.value}</li>)}</ul> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
