import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-spread-before-override',
  description: 'A later literal overrides the spread and bypasses the child default',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string; label?: string }) {
  return <div><Child value={props.word.split('-')[0]} {...props} label="override" /></div>
}
`,
  props: { word: 'first-second', label: 'earlier' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></div>
  `,
})
