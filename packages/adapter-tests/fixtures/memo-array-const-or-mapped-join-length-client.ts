import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-array-const-or-mapped-join-length-client',
  description: 'The client-directive escape of memo array const or mapped join length',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoArrayConstOrMappedJoinLengthClient(props: { b?: string }) {
  const pair = [props.b || ['y'].map(s => s).join(''), 'z']
  const n = createMemo(() => pair.length)
  return <p>{/* @client */ n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
