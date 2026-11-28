import { createFixture } from '../src/types'

/**
 * A signal seeded from an element of a parameter prop with an array default
 * (`{ b = ['y', 'z'] }`, `createSignal(b[0])`), beside a direct read of the
 * prop: an omitted `b` seeds `y`. The client template reads the seed and the
 * direct read through its one binding of the prop.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-array-signal-seed',
  description: 'A signal seeded from an element of a parameter prop with an array default seeds the default element',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function DestructureDefaultParamArraySignalSeed({ b = ['y', 'z'] }: { b?: string[] }) {
  const [first] = createSignal(b[0])
  return <p>{first()}|{b.length}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->y<!--/-->|<!--bf:s1-->2<!--/--></p>
  `,
  dataPoints: [
    { name: 'b-present', props: { b: ['p'] } },
  ],
})
