import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-earlier-assignment-alias',
  description: 'Defaults before and after an assignment read the earlier binding under its alias',
  source: `
'use client'
export function DestructureDefaultEarlierAssignmentAlias(props: { a?: string; before?: string; b?: string; c?: string }) {
  let { a: local = 'start', before = local, b = (local = 'assigned'), c = local } = props
  return <p data-slot="value">{before + '|' + c}</p>
}
`,
  props: {},
  dataPoints: [{ name: 'b-provided-skips-assignment', props: { b: '' } }],
  expectedHtml: `
    <p data-slot="value" bf-s="test" bf="s1"><!--bf:s0-->start|assigned<!--/--></p>
  `,
  escapes: [{ kind: 'rewrite', fixture: 'destructure-default-earlier-assignment-rewrite' }],
})
