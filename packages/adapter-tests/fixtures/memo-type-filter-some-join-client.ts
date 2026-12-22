import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-type-filter-some-join-client',
  description: 'The client-directive escape of memo-type-filter-some-join',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeFilterSomeJoinClient() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const picked = createMemo(() => rows().filter(row => tags().some(t => t === row)).join('|'))
  return <p>{/* @client */ picked()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
