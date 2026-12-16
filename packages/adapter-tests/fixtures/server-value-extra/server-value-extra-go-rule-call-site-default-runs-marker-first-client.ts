import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-runs-marker-first-client',
  description: 'Client escape for An omitted label reads its default marker-first',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string }) {
  return <div>{/* @client */ props.word ? <Child marker="x" value={props.word.split('-')[0]} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
