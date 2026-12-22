import { createFixture } from '../src/types'

/**
 * `String()` over a filter whose predicate calls `.includes()` is a string.
 */
export const fixture = createFixture({
  id: 'memo-type-string-of-filter-join',
  description: 'A memo passing a joined `.filter()` to `String()` renders the joined rows',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeStringOfFilterJoin() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const picked = createMemo(() => String(rows().filter(row => tags().includes(row)).join('|')))
  return <p>{picked()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
