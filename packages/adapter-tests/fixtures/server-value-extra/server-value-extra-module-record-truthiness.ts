import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-record-truthiness',
  description: 'Signal seed tests a dynamically indexed non-empty module record value',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = { first: { id: 1 } }
export function C(props: { key: 'first' | 'missing'; label: string }) {
  const [v] = createSignal(DATA[props.key] ? props.label : 'missing')
  return <p>{v()}</p>
}
`,
  props: { key: 'first', label: 'ready' },
  dataPoints: [{ name: 'missing-key', props: { key: 'missing', label: 'ready' } }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ready<!--/--></p>
  `,
})
