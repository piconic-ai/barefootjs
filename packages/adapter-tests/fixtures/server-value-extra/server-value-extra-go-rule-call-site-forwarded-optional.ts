import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-forwarded-optional',
  description: 'An omitted forwarded prop lets the child default run',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string; label?: string }) {
  return <div><Child value={props.word.split('-')[0]} label={props.label} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-forwarded-optional-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
