import { createFixture } from '../src/types'

/**
 * The `.some()` sibling of `memo-type-filter-includes-join`: rendered where the
 * nested callback lowers, refused with BF101 where it does not.
 */
export const fixture = createFixture({
  id: 'memo-type-filter-some-join',
  description: 'A memo joining a `.filter()` whose predicate calls `.some()` renders the joined rows',
  escapes: [{ kind: 'client-directive', fixture: 'memo-type-filter-some-join-client' }],
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeFilterSomeJoin() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const picked = createMemo(() => rows().filter(row => tags().some(t => t === row)).join('|'))
  return <p>{picked()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
