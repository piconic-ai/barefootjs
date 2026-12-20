import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-event',
  description: 'An event-only snapshot is taken after a destructuring default writes its binding',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentEvent(props: { a?: number; b?: number }) {
  let { a = 1, b = (a = 2) } = props
  const saved = a
  return <button onClick={() => console.log(saved)}>Read</button>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: 0 } }],
  expectedHtml: `
    <button bf-s="test" bf="s0">Read</button>
  `,
})
