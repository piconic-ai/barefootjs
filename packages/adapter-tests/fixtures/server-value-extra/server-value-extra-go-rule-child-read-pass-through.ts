import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-pass-through',
  description: 'A child reads an input through a child forwarding the prop to a grandchild',
  source: `
'use client'
function Grand({ value }: { value: string }) { return <p>{value}</p> }
function Child({ value }: { value: string }) { return <Grand value={value} /> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-child-read-pass-through-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
