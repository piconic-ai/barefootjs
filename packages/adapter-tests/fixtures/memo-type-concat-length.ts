import { createFixture } from '../src/types'

/**
 * A concatenation that ends in `.length` is a string: the memo's type is its
 * root's, not that of the text's last member.
 */
export const fixture = createFixture({
  id: 'memo-type-concat-length',
  description: 'A memo concatenating a string with `.length` is typed a string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeConcatLength() {
  const [tags] = createSignal(['x', 'yyy'])
  const label = createMemo(() => 'n=' + tags().length)
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->n=2<!--/--></p>
  `,
})
