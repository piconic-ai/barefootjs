import { createFixture } from '../src/types'

/**
 * An array member of a memo's object literal in child position renders its
 * items one after another (limitation `array-text-child`).
 */
export const fixture = createFixture({
  id: 'memo-object-literal-array-member-text',
  description: 'An array member of an object memo renders its items as a text child',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralArrayMemberText() {
  const [list] = createSignal(['a', 'b'])
  const m = createMemo(() => ({ list: list() }))
  return <p>{m().list}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ab<!--/--></p>
  `,
})
