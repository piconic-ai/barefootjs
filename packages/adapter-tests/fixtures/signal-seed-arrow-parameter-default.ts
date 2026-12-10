import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-seed-arrow-parameter-default',
  description: 'A local helper seeds a signal by mapping an undefined element through a default parameter',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrowParameterDefault() {
  const pick = () => [undefined].map((x = 7) => x ?? 3).join('')
  const [value] = createSignal(pick())
  return <p>{value()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->7<!--/--></p>
  `,
})
