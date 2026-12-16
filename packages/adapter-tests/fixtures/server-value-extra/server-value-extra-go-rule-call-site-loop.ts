import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-loop',
  description: 'A loop child can bypass its default at the call site',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string; rows: string[] }) {
  return <div>{props.rows.map(row => <section key={row}><Child value={props.word.split('-')[0]} label="override" /></section>)}</div>
}
`,
  props: { word: 'first-second', rows: ['one', 'two'] },
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <section data-key="one"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></section>
      <section data-key="two"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></section>
    </div>
  `,
})
