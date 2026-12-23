import { createFixture } from '../src/types'

/**
 * A `.join()` whose argument calls `.includes()` is a string.
 */
export const fixture = createFixture({
  id: 'memo-type-join-separator-includes',
  description: 'A memo passing an `.includes()` result to `.join()` renders the joined string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeJoinSeparatorIncludes() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const joined = createMemo(() => tags().join(rows().includes('x') ? '+' : '-'))
  return <p>{joined()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x+yyy<!--/--></p>
  `,
})
