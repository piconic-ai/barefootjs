import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-case-keys-spread',
  description: 'Spreading a settled object preserves exact keys in filters, child inputs and member reads',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const CFG = { row: { Label: 'upper' } }
function Child({ value }: { value: string }) {
  return <b>{value}</b>
}
export function C() {
  const [row] = createSignal(CFG.row)
  const count = createMemo(() => [{ ...row(), i: 0 }, { ...row(), i: 1 }].filter(item => item.label).length)
  const upper = createMemo(() => ({ ...row() }).Label)
  const missing = createMemo(() => ({ ...row() }).label ?? 'missing')
  return <div>
    <p>{count()}</p>
    <Child value={missing()} />
    <p>{upper()}:{missing()}</p>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->0<!--/--></p>
      <b bf-s="test_s2" bf="s1"><!--bf:s0-->missing<!--/--></b>
      <p bf="s5"><!--bf:s3-->upper<!--/-->:<!--bf:s4-->missing<!--/--></p>
    </div>
  `,
})
