import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-seed-default-bypassed',
  description: 'A seed used only by a bypassed child default stays client side',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }

export function Parent(props: { word: string }) {
  const [seed] = createSignal(props.word.split('-')[0])
  return <div><Child value={seed()} label="override" /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->override<!--/--></p></div>
  `,
})
