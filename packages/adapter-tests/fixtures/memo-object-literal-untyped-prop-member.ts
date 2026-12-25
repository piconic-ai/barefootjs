import { createFixture } from '../src/types'

/**
 * A member of an `any` prop holding an object with its source keys, read
 * directly and through a memo's object literal.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-untyped-prop-member',
  description: 'A member of an untyped prop renders, read directly and through an object memo',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoObjectLiteralUntypedPropMember(props: { data: any }) {
  const m = createMemo(() => ({ data: props.data }))
  return <p>{props.data.label}|{m().data.label}</p>
}
`,
  props: { data: { label: 'L' } },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->L<!--/-->|<!--bf:s1-->L<!--/--></p>
  `,
})
