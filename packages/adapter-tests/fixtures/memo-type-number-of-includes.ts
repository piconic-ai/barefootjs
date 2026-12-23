import { createFixture } from '../src/types'

/**
 * `Number()` of an `.includes()` result is a number.
 */
export const fixture = createFixture({
  id: 'memo-type-number-of-includes',
  description: 'A memo passing an `.includes()` result to `Number()` renders the number',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeNumberOfIncludes() {
  const [tags] = createSignal(['x', 'yyy'])
  const flag = createMemo(() => Number(tags().includes('x')))
  return <p>{flag()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
