import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-literal-const-prop-label-beside-method-client',
  description: 'The client-directive escape of signal seed literal const prop label beside method',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedLiteralConstPropLabelBesideMethodClient(props: { title?: string }) {
  const api = { label: props.title ?? 'ok', count: () => 1 }
  const [s] = createSignal(api.label)
  return <p>{/* @client */ s()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
