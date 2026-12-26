import { createFixture } from '../src/types'

/**
 * `.join()` over a filter whose predicate calls `.includes()` is a string: an
 * `.includes()` inside the callback does not type the memo boolean.
 */
export const fixture = createFixture({
  id: 'memo-type-filter-includes-join',
  description: 'A memo joining a `.filter()` whose predicate calls `.includes()` renders the joined rows',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeFilterIncludesJoin() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const picked = createMemo(() => rows().filter(row => tags().includes(row)).join('|'))
  return <p>{picked()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
