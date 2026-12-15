import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-spread-client',
  description: 'Client escape for An open spread makes supplied keys uncertain',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(extra: { word: string; label?: string }) {
  return <div>{/* @client */ extra.word ? <Child value={extra.word.split('-')[0]} label="override" {...extra} /> : null}</div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
