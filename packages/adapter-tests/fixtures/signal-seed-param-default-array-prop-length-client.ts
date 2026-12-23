import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-param-default-array-prop-length-client',
  description: 'The client-directive escape of signal seed param default array prop length',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedParamDefaultArrayPropLengthClient({ b = ['y'] }: { b?: string[] }) {
  const [n] = createSignal(b.length)
  return <p>{/* @client */ n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
