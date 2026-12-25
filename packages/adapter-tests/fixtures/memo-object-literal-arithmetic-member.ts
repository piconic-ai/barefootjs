import { createFixture } from '../src/types'

/**
 * A memo's object literal with an arithmetic member (`total: a() + 1`).
 */
export const fixture = createFixture({
  id: 'memo-object-literal-arithmetic-member',
  description: 'A member of an object memo that computes arithmetic over a number renders',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralArithmeticMember() {
  const [a] = createSignal(2)
  const m = createMemo(() => ({ total: a() + 1 }))
  return <p>{m().total}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3<!--/--></p>
  `,
})
