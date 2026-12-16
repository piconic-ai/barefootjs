import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-prop-refusal',
  description: 'A server-read child-prop constructor value',
  source: `
'use client'
function Child({ value }: { value: string }) { return <p>{value}</p> }

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  return <div><Child value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second', key: 'b' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-child-prop-refusal-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
