import { createFixture } from '../src/types'

/**
 * The `/* @client *\/` escape of `memo-object-literal-spread-absent-untyped-member`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-absent-untyped-member-client',
  description: 'The client-directive escape of a spread that follows another entry',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Item = { name: string; size?: string | number }
export function MemoObjectLiteralSpreadAbsentUntypedMember(props: { item: Item }) {
  const m = createMemo(() => ({ size: 'default', ...props.item }))
  return <p>{/* @client */ m().name}|{/* @client */ m().size}</p>
}
`,
  props: { item: { name: 'n' } },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0--><!--/-->|<!--bf:s1--><!--/--></p>
  `,
})
