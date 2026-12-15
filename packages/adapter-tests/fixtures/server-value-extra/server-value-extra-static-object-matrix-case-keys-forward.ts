import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-case-keys-forward',
  description: 'Forwarding a settled object to a child keeps differently cased properties distinct',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { row: { Label: 'upper' } }
function Child({ value }: { value: { Label: string; label?: string } }) {
  return <b>{value.label ?? 'missing'}</b>
}
export function C() {
  const [row] = createSignal(CFG.row)
  return <div>
    <p>{row().label ?? 'missing'}</p>
    <Child value={row()} />
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->missing<!--/--></p>
      <b bf-s="test_s2" bf="s1"><!--bf:s0-->missing<!--/--></b>
    </div>
  `,
})
