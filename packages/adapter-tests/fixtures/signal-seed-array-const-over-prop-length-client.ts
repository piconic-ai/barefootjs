import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-array-const-over-prop-length-client',
  description: 'The client-directive escape of signal seed array const over prop length',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrayConstOverPropLengthClient(props: { b: string[] }) {
  const { b } = props
  const local = [b.length, 'z']
  const [n] = createSignal(local.length)
  return <p>{/* @client */ n()}</p>
}
`,
  props: { b: ['y'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
