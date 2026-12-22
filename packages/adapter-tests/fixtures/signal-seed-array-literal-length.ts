import { createFixture } from '../src/types'

/**
 * Item 4 of #3985: `createSignal(['y', 'z'].length)`. go-template
 * rendered `0`.
 */
export const fixture = createFixture({
  id: 'signal-seed-array-literal-length',
  description: 'A signal seeded from the length of an array literal renders it (#3985)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrayLiteralLength() {
  const [n] = createSignal(['y', 'z'].length)
  return <p>{n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
