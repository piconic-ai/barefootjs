import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-child-prop',
  description: 'A settled object signal forwards into a required inline child prop',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
interface Row { title: string }
const CFG = { row: { title: 'x' } }
function Child({ value }: { value: { title: string } }) {
  return <b>{value.title}</b>
}
export function C() {
  const [v] = createSignal<Row>(CFG.row)
  return <div><Child value={v()} /></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><b bf-s="test_s0" bf="s1"><!--bf:s0-->x<!--/--></b></div>
  `,
})
