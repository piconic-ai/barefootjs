import { createFixture } from '../src/types'

/**
 * A memo's object literal with a joined array member (`names: list().join(',')`).
 */
export const fixture = createFixture({
  id: 'memo-object-literal-join-member',
  description: 'A joined member of an object memo renders',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralJoinMember() {
  const [list] = createSignal(['a', 'b'])
  const m = createMemo(() => ({ names: list().join(',') }))
  return <p>{m().names}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->a,b<!--/--></p>
  `,
})
