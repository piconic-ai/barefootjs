import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-number-signal',
  description: 'Static signal preserves JavaScript number formatting',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [v] = createSignal(0.1 + 0.2)
  return <p>{v()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->0.30000000000000004<!--/--></p>
  `,
})
