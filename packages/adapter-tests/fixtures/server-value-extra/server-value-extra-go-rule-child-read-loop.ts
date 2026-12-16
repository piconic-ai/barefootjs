import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-loop',
  description: 'A child reads an input through a conditional inside a loop',
  source: `
'use client'
function Child(props: { value: string }) { return <ul>{['row'].map(row => <li key={row}>{row && props.value}</li>)}</ul> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-child-read-loop-client' }],
  expectedHtml: `
    <div bf-s="test"><ul bf-s="test_s0" bf="s2"><li data-key="row"><!--bf-cond-start:s0--><!--bf:s1-->first<!--/--><!--bf-cond-end:s0--></li></ul></div>
  `,
})
