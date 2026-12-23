import { createFixture } from '../src/types'

/**
 * An object-literal memo stays untyped: typed `object`, go-template would refuse
 * it although a later memo reads its member correctly.
 */
export const fixture = createFixture({
  id: 'memo-type-object-literal-chain',
  description: 'A memo reading a member of an object-literal memo renders the value',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeObjectLiteralChain() {
  const [count] = createSignal(5)
  const box = createMemo(() => ({ n: count() }))
  const doubled = createMemo(() => box().n * 2)
  return <p>{doubled()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->10<!--/--></p>
  `,
})
