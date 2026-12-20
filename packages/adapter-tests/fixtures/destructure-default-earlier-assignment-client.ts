import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-client',
  description: 'A client slot reads the result of ordered destructuring defaults',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentClient(props: { a?: number; b?: number; c?: number }) {
  let { a = 1, b = (a = 2), c = a } = props
  return <p data-slot="value">{/* @client */ c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: 0 } }],
  expectedHtml: `
    <p bf-s="test" bf="s1" data-slot="value"><!--bf:s0--><!--/--></p>
  `,
})
