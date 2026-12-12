import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-number-memo',
  description: 'Static memo preserves JavaScript number formatting',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function C() {
  const v = createMemo(() => 0.1 + 0.2)
  return <p>{v()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->0.30000000000000004<!--/--></p>
  `,
})
