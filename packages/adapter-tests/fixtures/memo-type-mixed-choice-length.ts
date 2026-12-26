import { createFixture } from '../src/types'

/**
 * A ternary between a string and `.length` is not a number.
 */
export const fixture = createFixture({
  id: 'memo-type-mixed-choice-length',
  description: 'A memo choosing between a string and `.length` renders the chosen string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeMixedChoiceLength() {
  const [tags] = createSignal(['x', 'yyy'])
  const [empty] = createSignal(true)
  const label = createMemo(() => empty() ? 'none' : tags().length)
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->none<!--/--></p>
  `,
})
