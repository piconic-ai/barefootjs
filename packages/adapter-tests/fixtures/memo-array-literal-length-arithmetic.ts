import { createFixture } from '../src/types'

/**
 * The memo sibling of `signal-seed-array-literal-length`:
 * go-template renders the slot empty with no diagnostic.
 */
export const fixture = createFixture({
  id: 'memo-array-literal-length-arithmetic',
  description: 'A memo adding to an array literal length renders the sum',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoArrayLiteralLengthArithmetic() {
  const n = createMemo(() => ['y', 'z'].length + 1)
  return <p>{n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3<!--/--></p>
  `,
})
