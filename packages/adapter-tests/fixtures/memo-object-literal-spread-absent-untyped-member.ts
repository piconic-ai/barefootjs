import { createFixture } from '../src/types'

/**
 * A spread object prop that leaves out an optional member typed as a union:
 * the entry written before the spread stays.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-absent-untyped-member',
  description: 'An absent optional member of a spread prop does not replace the entry before it',
  escapes: [{ kind: 'client-directive', fixture: 'memo-object-literal-spread-absent-untyped-member-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Item = { name: string; size?: string | number }
export function MemoObjectLiteralSpreadAbsentUntypedMember(props: { item: Item }) {
  const m = createMemo(() => ({ size: 'default', ...props.item }))
  return <p>{m().name}|{m().size}</p>
}
`,
  props: { item: { name: 'n' } },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->n<!--/-->|<!--bf:s1-->default<!--/--></p>
  `,
})
