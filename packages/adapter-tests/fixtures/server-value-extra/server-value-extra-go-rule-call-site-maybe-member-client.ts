import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-maybe-member-client',
  description: 'Client escape for An optional member lets the child default run',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string; settings: { label?: string } }) {
  return <div>{/* @client */ props.word ? <Child value={props.word.split('-')[0]} label={props.settings.label} /> : null}</div>
}
`,
  props: { word: 'first-second', settings: {} },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
