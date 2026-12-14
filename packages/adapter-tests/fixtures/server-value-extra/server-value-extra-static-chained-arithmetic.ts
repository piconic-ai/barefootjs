import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-chained-arithmetic',
  description: 'A chained memo rounds each operation on a settled number (0.1 * 3 * 10 is 3.0000000000000004, not 3)',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
const CFG = { n: 0.1 }
export function C() {
  const [v] = createSignal<number>(CFG.n)
  const w = createMemo(() => v() * 3)
  const k = createMemo(() => w() * 10)
  return <p>{k()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3.0000000000000004<!--/--></p>
  `,
})
