import { createFixture } from '../src/types'

/**
 * A ternary between two strings, the second ending in `.length`, is a string.
 */
export const fixture = createFixture({
  id: 'memo-type-ternary-length',
  description: 'A memo choosing between two strings renders the chosen one',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeTernaryLength() {
  const [tags] = createSignal(['x', 'yyy'])
  const [empty] = createSignal(true)
  const label = createMemo(() => empty() ? 'none' : 'n=' + tags().length)
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->none<!--/--></p>
  `,
})
