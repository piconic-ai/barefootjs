import { createFixture } from '../src/types'

/**
 * A concatenation that ends in an `.includes()` call is a string, not a boolean.
 */
export const fixture = createFixture({
  id: 'memo-type-concat-includes',
  description: 'A memo concatenating a string with an `.includes()` result renders the text',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeConcatIncludes() {
  const [tags] = createSignal(['x', 'yyy'])
  const label = createMemo(() => 'has=' + tags().includes('x'))
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->has=true<!--/--></p>
  `,
})
