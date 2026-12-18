import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-reassign-seed-order',
  description: 'Constants, signal seeds and memos read the version in effect at their declarations',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'

export function BodyStatementReassignSeedOrder(props: { initial?: number }) {
  let { initial: x = 1 } = props
  const before = x
  const [earlySeed] = createSignal(x)
  const earlyMemo = createMemo(() => x)
  x = x + 1
  const after = x
  const [lateSeed] = createSignal(x)
  const lateMemo = createMemo(() => x)
  return <p>{before}/{earlySeed()}/{earlyMemo()}/{after}/{lateSeed()}/{lateMemo()}</p>
}
`,
  props: {},
  dataPoints: [
    { name: 'supplied', props: { initial: 7 } },
    { name: 'zero', props: { initial: 0 } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s6"><!--bf:s0-->1<!--/-->/<!--bf:s1-->1<!--/-->/<!--bf:s2-->1<!--/-->/<!--bf:s3-->2<!--/-->/<!--bf:s4-->2<!--/-->/<!--bf:s5-->2<!--/--></p>
  `,
})
