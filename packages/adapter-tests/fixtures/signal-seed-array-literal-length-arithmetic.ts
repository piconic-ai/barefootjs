import { createFixture } from '../src/types'

/**
 * The arithmetic sibling of `signal-seed-array-literal-length`.
 * go-template refuses it (BF101), typing the seed as an array.
 */
export const fixture = createFixture({
  id: 'signal-seed-array-literal-length-arithmetic',
  description: 'A signal seeded from arithmetic over an array literal length renders it',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrayLiteralLengthArithmetic() {
  const [n] = createSignal(['y', 'z'].length + 1)
  return <p>{n()}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-array-literal-length-arithmetic-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3<!--/--></p>
  `,
})
