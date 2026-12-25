import { createFixture } from '../src/types'

/**
 * A memo's object literal over a number signal, with a string that holds a
 * hyphen. Nothing in it computes arithmetic.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-hyphen-text-member',
  description: 'A string member holding a hyphen leaves an object memo readable',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralHyphenTextMember() {
  const [a] = createSignal(2)
  const m = createMemo(() => ({ value: a(), name: 'a-b' }))
  return <p>{m().value}{m().name}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->2<!--/--><!--bf:s1-->a-b<!--/--></p>
  `,
})
