import { createFixture } from '../src/types'

/**
 * A boolean turned into a string by one memo and concatenated by another is
 * spelled `true` / `false`.
 */
export const fixture = createFixture({
  id: 'memo-type-boolean-spelled-through-memo',
  description: 'A memo concatenating a memo of `String()` of an `.includes()` result spells the boolean',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeBooleanSpelledThroughMemo() {
  const [tags] = createSignal(['x', 'yyy'])
  const flag = createMemo(() => String(tags().includes('x')))
  const label = createMemo(() => 't ' + flag())
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->t true<!--/--></p>
  `,
})
