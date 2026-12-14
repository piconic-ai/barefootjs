import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-signal-dependent-memo',
  description: 'A memo reads the rounded JavaScript double from a static signal',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function C() {
  const [v] = createSignal(0.1 + 0.2)
  const w = createMemo(() => v() * 10)
  return <p>{v()} {w()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->0.30000000000000004<!--/--><!--bf:s1-->3.0000000000000004<!--/--></p>
  `,
})
