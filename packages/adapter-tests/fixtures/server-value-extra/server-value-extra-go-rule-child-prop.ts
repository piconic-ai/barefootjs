import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-prop',
  description: 'A server-read child-prop constructor value',
  source: `
'use client'
function Child({ value }: { value: string }) { return <p>{value}</p> }

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  return <div><Child value={props.word.length > 1 ? 'long' : 'short'} /></div>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->long<!--/--></p></div>
  `,
})
