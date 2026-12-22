import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-module-helper-const-member-client',
  description: 'The client-directive escape of signal seed module helper const member',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const V = 'v'
const mk = () => ({ k: V })
const B = mk()
export function SignalSeedModuleHelperConstMemberClient() {
  const [s] = createSignal(B.k)
  return <p title={/* @client */ s()}>{/* @client */ s()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
