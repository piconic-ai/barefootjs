import { createFixture } from '../src/types'

/**
 * A boolean joined into a string and read back through another memo is spelled
 * `true` / `false`.
 */
export const fixture = createFixture({
  id: 'memo-type-joined-booleans',
  description: 'A memo concatenating a memo that joins an `.includes()` result spells the boolean',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeJoinedBooleans() {
  const [tags] = createSignal(['x', 'yyy'])
  const joined = createMemo(() => [tags().includes('x')].join('|'))
  const label = createMemo(() => 't ' + joined())
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->t true<!--/--></p>
  `,
})
