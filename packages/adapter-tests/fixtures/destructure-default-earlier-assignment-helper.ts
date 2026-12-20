import { createFixture } from '../src/types'

// The assignment through assign() runs only when b is omitted.
export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-helper',
  description: 'A destructuring default writes an earlier binding through a local call',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentHelper(props: { a?: number; b?: number; c?: number }) {
  const assign = () => (a = 2)
  let { a = 1, b = assign(), c = a } = props
  return <p data-slot="value">{c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: 0 } }],
  expectedHtml: `
    <p bf-s="test" bf="s1" data-slot="value"><!--bf:s0-->2<!--/--></p>
  `,
})
