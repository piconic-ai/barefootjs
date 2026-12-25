import { createFixture } from '../src/types'

/**
 * An array member of a memo's object literal as an attribute value takes the
 * string JavaScript makes of it, the items joined with commas.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-array-member-attribute',
  description: 'An array member of an object memo stringifies as an attribute value',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralArrayMemberAttribute() {
  const [list] = createSignal(['a', 'b'])
  const m = createMemo(() => ({ list: list() }))
  return <p title={m().list}>x</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s0" title="a,b">x</p>
  `,
})
