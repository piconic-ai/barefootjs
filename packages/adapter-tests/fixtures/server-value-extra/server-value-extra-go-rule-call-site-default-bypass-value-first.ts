import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-bypass-value-first',
  description: 'A supplied label bypasses its default value-first',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0]} label="override" /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></div>
  `,
})
