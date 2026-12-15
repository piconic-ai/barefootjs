import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-spread-style',
  description: 'A settled object signal supplies a style object and scalar attributes to an intrinsic spread',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { attrs: { id: 'ok', style: { color: 'red' }, hidden: true, 'data-count': 2 } }
export function C() {
  const [attrs] = createSignal(CFG.attrs)
  return <p {...attrs()} />
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s0" data-count="2" hidden id="ok" style="color:red"></p>
  `,
})
