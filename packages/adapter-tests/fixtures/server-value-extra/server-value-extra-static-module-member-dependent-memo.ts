import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-module-member-dependent-memo',
  description: 'A memo reads the settled module member from a static signal',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
const CFG = { n: 2 }
export function C() {
  const [v] = createSignal<number>(CFG.n)
  const w = createMemo(() => v() * 10)
  return <p>{v()} {w()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->2<!--/--><!--bf:s1-->20<!--/--></p>
  `,
})
