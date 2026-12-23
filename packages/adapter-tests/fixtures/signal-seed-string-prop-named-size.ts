import { createFixture } from '../src/types'

/**
 * A prop named `size` is not a collection's size: its declared type is `string`.
 */
export const fixture = createFixture({
  id: 'signal-seed-string-prop-named-size',
  description: 'A signal seeded from a string prop named `size` renders the passed string',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedStringPropNamedSize(props: { size?: string }) {
  const [size] = createSignal(props.size)
  return <p>{size()}</p>
}
`,
  props: { size: 'sm' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->sm<!--/--></p>
  `,
})
