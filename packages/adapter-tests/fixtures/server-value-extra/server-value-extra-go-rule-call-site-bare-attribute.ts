import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-bare-attribute',
  description: 'A bare attribute supplies true and bypasses the child default',
  source: `
'use client'
function Child({ value, label = value }: { value: boolean; label?: boolean }) { return <p>{label ? "yes" : "no"}</p> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0] === 'first'} label /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf-cond-start:s0-->yes<!--bf-cond-end:s0--></p></div>
  `,
})
