import { createFixture } from '../src/types'

/**
 * Item 2 of #4016, third shape: `createMemo(() => x.length)` over `const x
 * = 'k'`. go-template rendered `0`.
 */
export const fixture = createFixture({
  id: 'memo-string-const-length',
  description: 'A memo reading the length of a string const renders the length (#4016)',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoStringConstLength() {
  const x = 'k'
  const n = createMemo(() => x.length)
  return <p>{n()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
