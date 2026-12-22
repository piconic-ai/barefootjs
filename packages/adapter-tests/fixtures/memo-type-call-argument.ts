import { createFixture } from '../src/types'

/**
 * An `.includes()` call passed to `Number()` does not make the call's result a
 * boolean.
 */
export const fixture = createFixture({
  id: 'memo-type-call-argument',
  description: 'A memo passing an `.includes()` result to `Number()` renders the number',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeCallArgument() {
  const [tags] = createSignal(['x', 'yyy'])
  const flag = createMemo(() => Number(tags().includes('x')))
  return <p>{flag()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
