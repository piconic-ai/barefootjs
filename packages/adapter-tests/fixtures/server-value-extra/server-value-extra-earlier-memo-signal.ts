import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-earlier-memo-signal',
  description: 'Signal seed reads an earlier prop-dependent memo',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function C(props: { n: number }) {
  const total = createMemo(() => props.n + 2)
  const [v] = createSignal(total())
  return <p>{v()}</p>
}
`,
  props: { n: 6 },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->8<!--/--></p>
  `,
})
