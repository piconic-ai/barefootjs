import { createFixture } from '../src/types'

/**
 * A member of a memo's object literal holding `.length`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-length-member',
  description: 'A memo returning an object literal renders its `.length` member',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoObjectLiteralLengthMember() {
  const [tags] = createSignal(['x', 'yyy'])
  const stats = createMemo(() => ({ count: tags().length }))
  return <p>{stats().count}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
