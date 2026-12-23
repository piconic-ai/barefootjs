import { createFixture } from '../src/types'

/**
 * Booleans kept by a `.filter()`, joined into a string and read back through
 * `String()`, are spelled `true` / `false`.
 */
export const fixture = createFixture({
  id: 'memo-type-filtered-booleans-join',
  description: 'A memo joining filtered `.includes()` results spells the boolean when read through `String()`',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeFilteredBooleansJoin() {
  const [tags] = createSignal(['x', 'yyy'])
  const kept = createMemo(() => [tags().includes('x'), tags().includes('q')].filter(Boolean).join('|'))
  return <p>{String(kept())}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->true<!--/--></p>
  `,
})
