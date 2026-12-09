import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'optional-chain-signal-seed-index-attr',
  description: 'An attribute inlines a computed const with an optional variable index read',
  source: `
'use client'

export function OptionalChainSignalSeedIndexAttr({ word, index }: { word?: string; index: number }) {
  const first = word?.[index]
  return <p data-first={first ?? 'none'} />
}
`,
  props: { word: 'abc', index: 1 },
  dataPoints: [{ name: 'absent', props: { index: 1 } }],
  expectedHtml: `
    <p bf-s="test" bf="s0" data-first="b"></p>
  `,
})
