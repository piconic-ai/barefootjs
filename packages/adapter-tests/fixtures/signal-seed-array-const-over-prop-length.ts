import { createFixture } from '../src/types'

/**
 * Item 2 of #4016, second shape: `createSignal(local.length)` over `const
 * local = [b.length, 'z']`, with `b` a required prop (no default). go-
 * template rendered the seed empty.
 */
export const fixture = createFixture({
  id: 'signal-seed-array-const-over-prop-length',
  description: 'A signal seeded from the length of an array const that reads a prop renders the length (#4016)',
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-array-const-over-prop-length-client' }],
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedArrayConstOverPropLength(props: { b: string[] }) {
  const { b } = props
  const local = [b.length, 'z']
  const [n] = createSignal(local.length)
  return <p>{n()}</p>
}
`,
  props: { b: ['y'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
