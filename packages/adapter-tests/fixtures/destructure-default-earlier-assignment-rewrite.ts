import { createFixture } from '../src/types'

// The caller supplies the final value of a when it differs from the default.
export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-rewrite',
  description: 'A default may read an earlier binding without changing it',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentRewrite(props: { a?: number; c?: number }) {
  const { a = 2, c = a } = props
  return <p data-slot="value">{c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'final-value-provided', props: { a: 1 } }],
  expectedHtml: `
    <p bf-s="test" bf="s1" data-slot="value"><!--bf:s0-->2<!--/--></p>
  `,
})
