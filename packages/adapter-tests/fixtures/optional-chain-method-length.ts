import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'optional-chain-method-length',
  description: 'Reading the length after an optional method call falls back when the receiver is absent',
  source: `
'use client'
export function MethodLength({ word }: { word?: string }) {
  return <p>{word?.trim().length ?? 'none'}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'present', props: { word: ' abc ' } }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->none<!--/--></p>
  `,
})
