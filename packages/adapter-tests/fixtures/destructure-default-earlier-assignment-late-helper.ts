import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-late-helper',
  description: 'A client default calls a helper whose initializer sorts after the call',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentLateHelper(props: { a?: number; b?: number; c?: number; flag?: boolean }) {
  let { a = 1, b = (a = value()), c = a } = props
  function value() { return props.flag ? c : 2 }
  return <p data-slot="value">{/* @client */ c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: 0 } }],
  expectedHtml: `
    <p bf-s="test" bf="s1" data-slot="value"><!--bf:s0-->2<!--/--></p>
  `,
})
