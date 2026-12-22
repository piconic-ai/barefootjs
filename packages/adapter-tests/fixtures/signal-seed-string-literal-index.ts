import { createFixture } from '../src/types'

/**
 * Item 2 of #4007: `createSignal('abc'[0])`, and the same read through a
 * local helper `const first = () => 'abc'[0]`. go-template rendered the
 * seed empty (`null`) where Hono renders `a`.
 */
export const fixture = createFixture({
  id: 'signal-seed-string-literal-index',
  description: 'A signal seeded by an index read of a string literal renders the character (#4007)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedStringLiteralIndex() {
  const first = () => 'abc'[0]
  const [direct] = createSignal('abc'[0])
  const [viaHelper] = createSignal(first())
  return <p>{direct()}|{viaHelper()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->a<!--/-->|<!--bf:s1-->a<!--/--></p>
  `,
})
