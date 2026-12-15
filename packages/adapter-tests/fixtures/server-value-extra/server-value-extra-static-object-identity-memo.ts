import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-identity-memo',
  description: 'An identity memo exposes a member of a settled object signal',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
const CFG = { row: { title: 'x' } }
export function C() {
  const [v] = createSignal(CFG.row)
  const value = createMemo(() => v())
  return <p>{value().title}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
