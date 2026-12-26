import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-array-literal-length-arithmetic-client',
  description: 'The client-directive escape of signal seed array literal length arithmetic',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrayLiteralLengthArithmeticClient() {
  const [n] = createSignal(['y', 'z'].length + 1)
  return <p>{/* @client */ n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
