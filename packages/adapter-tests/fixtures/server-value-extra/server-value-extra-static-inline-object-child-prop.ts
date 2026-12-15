import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-inline-object-child-prop',
  description: 'A signal seeded from a module member reaches a child through an inline object prop',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { label: 'ready' }
function Child({ value }: { value: { title: string } }) {
  return <b>{value.title}</b>
}
export function C() {
  const [label] = createSignal<string>(CFG.label)
  return <div><Child value={{ title: label() }} /></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><b bf-s="test_s0" bf="s1"><!--bf:s0-->ready<!--/--></b></div>
  `,
})
