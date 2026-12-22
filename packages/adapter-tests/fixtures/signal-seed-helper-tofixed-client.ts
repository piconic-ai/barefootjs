import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-helper-tofixed-client',
  description: 'The client-directive escape of signal seed helper tofixed',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedHelperToFixedClient() {
  const fixed = () => (1 + 2).toFixed(1)
  const [v] = createSignal(fixed())
  return <p>{/* @client */ v()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
