import { createFixture } from '../src/types'

/**
 * The arithmetic sibling of `signal-seed-array-literal-length`.
 * The seed only starts with an array literal; it is a number.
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
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3<!--/--></p>
  `,
})
