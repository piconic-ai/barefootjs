import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'optional-chain-signal-seed-index',
  description: 'Optional variable index read in a local helper seeds a signal',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function OptionalChainSignalSeedIndex({ word, index }: { word?: string; index: number }) {
  const pick = () => word?.[index]
  const [picked] = createSignal(pick())
  return <p>{picked() ?? 'none'}</p>
}
`,
  props: { word: 'abc', index: 1 },
  dataPoints: [{ name: 'absent', props: { index: 1 } }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->b<!--/--></p>
  `,
})
