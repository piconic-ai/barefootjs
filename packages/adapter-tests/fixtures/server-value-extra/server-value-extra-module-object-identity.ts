import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-object-identity',
  description: 'Signal seed compares two reads of the same module object',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [{ id: 1 }]
export function C(props: { enabled?: unknown }) {
  const [v] = createSignal(props.enabled === false ? 'disabled' : DATA[0] === DATA[0] ? 'same' : 'different')
  return <p>{v()}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-module-object-identity-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->same<!--/--></p>
  `,
})
