import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-computed-rest',
  description: 'A computed rest read can read a supplied rest entry',
  source: `
'use client'
function Child({ pick, ...rest }: { pick: string; [key: string]: string }) { return <p>{rest[pick]}</p> }

export function Parent(props: { word: string }) {
  return <div><Child pick="value" value={props.word.split('-')[0]} /></div>
}
`,
  props: { word: 'first-second' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-call-site-computed-rest-client' }],
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->first<!--/--></p></div>
  `,
})
