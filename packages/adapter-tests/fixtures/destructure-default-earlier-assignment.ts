import { createFixture } from '../src/types'

// The JS contract is 2 with b omitted, and 1 with b supplied (including 0).
// The shared BF101 leaves no reference render to regenerate this expectation.
export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment',
  description: 'A later default reads the value assigned to an earlier binding',
  source: `
'use client'
export function DestructureDefaultEarlierAssignment(props: { a?: number; b?: number; c?: number }) {
  let { a = 1, b = (a = 2), c = a } = props
  return <p data-slot="value">{c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: 0 } }],
  expectedHtml: `
    <p data-slot="value" bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
  escapes: [
    { kind: 'rewrite', fixture: 'destructure-default-earlier-assignment-rewrite' },
    { kind: 'client-directive', fixture: 'destructure-default-earlier-assignment-client' },
  ],
})
