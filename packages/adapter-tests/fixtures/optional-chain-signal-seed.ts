import { createFixture } from '../src/types'

// Compiler unit tests cover call.optional because calls of local values have no
// template lowering with or without optional chaining (?.).
export const fixture = createFixture({
  id: 'optional-chain-signal-seed',
  description: 'Optional member read in a local helper seeds a signal',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function OptionalChainSignalSeed({ word }: { word?: string }) {
  const read = () => word?.length
  const [length] = createSignal(read())
  return <p>{length() ?? 'none'}</p>
}
`,
  props: { word: 'abc' },
  dataPoints: [{ name: 'absent', props: {} }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3<!--/--></p>
  `,
})
