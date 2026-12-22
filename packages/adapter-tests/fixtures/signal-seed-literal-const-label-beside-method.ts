import { createFixture } from '../src/types'

/**
 * Item 3 of #3985: `createSignal(api.label)` where `api` also holds a
 * function reading a defaulted prop. go-template rendered it empty.
 */
export const fixture = createFixture({
  id: 'signal-seed-literal-const-label-beside-method',
  description: 'A signal seeded from a literal const member renders it when the object also holds a function (#3985)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedLiteralConstLabelBesideMethod(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { label: 'ok', count: () => b.length }
  const [s] = createSignal(api.label)
  return <p>{s()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ok<!--/--></p>
  `,
})
