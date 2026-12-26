import { createFixture } from '../src/types'

/**
 * Item 2 of #4016, first shape: `createSignal(b.length)` with `const { b =
 * ['y'] } = props`. go-template rendered `0`.
 */
export const fixture = createFixture({
  id: 'signal-seed-defaulted-array-prop-length',
  description: 'A signal seeded from the length of a defaulted destructured array prop renders the length (#4016)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedDefaultedArrayPropLength(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const [n] = createSignal(b.length)
  return <p>{n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
