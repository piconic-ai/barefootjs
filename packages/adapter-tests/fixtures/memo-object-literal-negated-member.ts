import { createFixture } from '../src/types'

/**
 * A memo's object literal with a negated number member (`offset: -a()`).
 */
export const fixture = createFixture({
  id: 'memo-object-literal-negated-member',
  description: 'A negated number member of an object memo renders',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralNegatedMember() {
  const [a] = createSignal(2)
  const m = createMemo(() => ({ offset: -a() }))
  return <p>{m().offset}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->-2<!--/--></p>
  `,
})
