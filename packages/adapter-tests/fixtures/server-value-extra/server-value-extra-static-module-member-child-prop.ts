import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-module-member-child-prop',
  description: 'A static signal seeded from a module member reaches a numeric child prop',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { n: 2 }
function Child({ value }: { value: number }) {
  return <b>{value}</b>
}
export function C() {
  const [v] = createSignal<number>(CFG.n)
  return <div><Child value={v()} /></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><b bf-s="test_s0" bf="s1"><!--bf:s0-->2<!--/--></b></div>
  `,
})
