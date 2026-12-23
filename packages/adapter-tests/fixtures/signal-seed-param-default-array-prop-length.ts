import { createFixture } from '../src/types'

/**
 * The first shape of #4016 item 2 with the default on the parameter:
 * `createSignal(b.length)` with `{ b = ['y'] }`. The body-destructure
 * spelling is `signal-seed-defaulted-array-prop-length`, which every
 * adapter renders. go-template refuses this one (BF101).
 */
export const fixture = createFixture({
  id: 'signal-seed-param-default-array-prop-length',
  description: 'A signal seeded from the length of an array parameter prop with a default renders the length (#4016)',
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-param-default-array-prop-length-client' }],
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedParamDefaultArrayPropLength({ b = ['y'] }: { b?: string[] }) {
  const [n] = createSignal(b.length)
  return <p>{n()}</p>
}
`,
  props: {},
  dataPoints: [
    { name: 'b-present', props: { b: ['p', 'q', 'r'] } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
