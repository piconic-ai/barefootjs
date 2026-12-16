import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-default-runs-marker-first',
  description: 'An omitted label reads its default marker-first',
  source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string; marker?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string }) {
  return <div><Child marker="x" value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-default-runs-marker-first-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
