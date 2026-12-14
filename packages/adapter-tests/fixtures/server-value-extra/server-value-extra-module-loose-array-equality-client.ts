import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-loose-array-equality-client',
  description: 'Defer the signal seeded by loose equality between a module array and a string',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [[1]]
export function C(props: { enabled?: boolean }) {
  const [v] = createSignal(props.enabled ? (DATA[0] == '1' ? 'same' : 'different') : 'same')
  return <p>{/* @client */ v()}</p>
}
`,
  props: { enabled: true },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
