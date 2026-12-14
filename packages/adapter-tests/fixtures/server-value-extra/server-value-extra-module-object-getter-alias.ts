import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-object-getter-alias',
  description: 'Signal seed compares a module record with a getter holding that record',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [{ id: 1 }]
export function C(props: { enabled?: boolean }) {
  const [saved] = createSignal(DATA[0])
  const [v] = createSignal(props.enabled ? (DATA[0] === saved() ? 'same' : 'different') : 'same')
  return <p>{v()}</p>
}
`,
  props: { enabled: true },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-module-object-getter-alias-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->same<!--/--></p>
  `,
})
