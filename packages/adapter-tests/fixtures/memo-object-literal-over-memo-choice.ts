import { createFixture } from '../src/types'

/**
 * A memo choosing between two object memos, read by member.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-over-memo-choice',
  description: 'A memo choosing between object memos keeps their members',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralOverMemoChoice() {
  const [a] = createSignal('v')
  const live = createMemo(() => ({ id: a() }))
  const fallback = createMemo(() => ({ id: 'none' }))
  const shown = createMemo(() => (a() ? live() : fallback()))
  return <p>{shown().id}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->v<!--/--></p>
  `,
})
