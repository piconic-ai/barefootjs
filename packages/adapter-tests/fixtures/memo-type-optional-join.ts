import { createFixture } from '../src/types'

/**
 * An optional `.join()` can be `undefined`, not the empty string.
 */
export const fixture = createFixture({
  id: 'memo-type-optional-join',
  description: 'A memo of an optional `.join()` over an absent list is not the empty string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeOptionalJoin() {
  const [tags] = createSignal(['x', 'yyy'])
  const [list] = createSignal<string[] | undefined>(undefined)
  const picked = createMemo(() => list()?.filter(item => tags().includes(item)).join('|'))
  return <p>{picked() === '' ? 'empty' : 'other'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf-cond-start:s0-->other<!--bf-cond-end:s0--></p>
  `,
})
