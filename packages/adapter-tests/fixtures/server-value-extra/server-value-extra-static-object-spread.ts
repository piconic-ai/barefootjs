import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-spread',
  description: 'A settled object signal supplies an intrinsic spread',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { row: { title: 'x' } }
export function C() {
  const [v] = createSignal<{ title: string }>(CFG.row)
  return <p {...v()}>{v().title}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1" title="x"><!--bf:s0-->x<!--/--></p>
  `,
})
