import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-reassign-compound',
  description: 'Compound assignments read the preceding version of a destructured prop',
  source: `
'use client'

export function BodyStatementReassignCompound(props: { initial: number }) {
  let { initial } = props
  const before = initial
  initial += 3
  const added = initial
  initial *= 2
  const doubled = initial
  initial -= 4
  return <p>{before}/{added}/{doubled}/{initial}</p>
}
`,
  props: { initial: 4 },
  dataPoints: [
    { name: 'zero', props: { initial: 0 } },
    { name: 'negative fraction', props: { initial: -2.5 } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s4"><!--bf:s0-->4<!--/-->/<!--bf:s1-->7<!--/-->/<!--bf:s2-->14<!--/-->/<!--bf:s3-->10<!--/--></p>
  `,
})
