import { createFixture } from '../src/types'

/**
 * A memo returning a nested object literal under a named return type: `createMemo<Outer>(() => ({ a: { b: props.s } }))`.
 */
export const fixture = createFixture({
  id: 'memo-object-body-nested-named-type',
  description: 'A memo returning a nested object literal under a named return type renders the nested member',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Inner = { b: string }
type Outer = { a: Inner }
export function MemoObjectBodyNestedNamedType(props: { s: string }) {
  const m = createMemo<Outer>(() => ({ a: { b: props.s } }))
  return <p>{m().a.b}</p>
}
`,
  props: { s: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->q<!--/--></p>
  `,
})
