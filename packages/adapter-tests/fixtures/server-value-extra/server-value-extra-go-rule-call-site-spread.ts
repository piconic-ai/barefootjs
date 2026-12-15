import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-spread',
  description: 'An open spread makes supplied keys uncertain',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(extra: { word: string; label?: string }) {
  return <div><Child value={extra.word.split('-')[0]} label="override" {...extra} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-spread-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></div>
  `,
})
