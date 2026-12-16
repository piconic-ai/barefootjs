import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-child-read-props-object',
  description: 'A child reads an input through a props object',
  source: `
'use client'
function Child(props: { value: string }) { return <p>{props.value}</p> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-child-read-props-object-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
