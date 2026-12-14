import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-loose-array-equality',
  description: 'Signal seed uses JavaScript loose equality to compare a module array with a string',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [[1]]
export function C(props: { enabled?: boolean }) {
  const [v] = createSignal(props.enabled ? (DATA[0] == '1' ? 'same' : 'different') : 'same')
  return <p>{v()}</p>
}
`,
  props: { enabled: true },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-module-loose-array-equality-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->same<!--/--></p>
  `,
})
