import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-maybe-member',
  description: 'An optional member lets the child default run',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string; settings: { label?: string } }) {
  return <div><Child value={props.word.split('-')[0]} label={props.settings.label} /></div>
}
`,
  props: { word: 'first-second', settings: {} },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-maybe-member-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
