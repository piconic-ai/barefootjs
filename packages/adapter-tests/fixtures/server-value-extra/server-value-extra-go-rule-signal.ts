import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-signal',
  description: 'A server-read signal constructor value',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const labels = { a: 'first', b: 'second' }

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  const [value] = createSignal(labels[props.key])
  return <p>{value()}</p>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->second<!--/--></p>
  `,
})
