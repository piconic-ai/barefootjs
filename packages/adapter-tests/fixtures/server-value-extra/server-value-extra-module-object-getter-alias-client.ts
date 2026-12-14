import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-object-getter-alias-client',
  description: 'Defer the signal seeded by comparing a module object with its getter alias',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [{ id: 1 }]
export function C(props: { enabled?: boolean }) {
  const [saved] = createSignal(DATA[0])
  const [v] = createSignal(props.enabled ? (DATA[0] === saved() ? 'same' : 'different') : 'same')
  return <p>{/* @client */ v()}</p>
}
`,
  props: { enabled: true },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
