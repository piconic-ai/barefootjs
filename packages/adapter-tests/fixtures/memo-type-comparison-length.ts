import { createFixture } from '../src/types'

/**
 * A comparison that ends in `.length` is a boolean, which renders nothing.
 */
export const fixture = createFixture({
  id: 'memo-type-comparison-length',
  description: 'A memo comparing with `.length` is a boolean and renders nothing',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeComparisonLength() {
  const [tags] = createSignal(['x', 'yyy'])
  const [limit] = createSignal(5)
  const over = createMemo(() => limit() > tags().length)
  return <p>{over()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
