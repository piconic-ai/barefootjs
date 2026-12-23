import { createFixture } from '../src/types'

/**
 * A literal that spreads the props object beside its own entry. The entry's
 * reads render correctly on some adapters, so the memo is not refused; the
 * spread prop's read is empty (or fails at render).
 */
export const fixture = createFixture({
  id: 'memo-props-object-mixed-member-read',
  description: 'A literal spreading the props object beside another entry renders both',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoPropsObjectMixedMemberRead(props: { title?: string }) {
  const m = createMemo(() => ({ ...props, n: 1 }))
  return <p>{m().title}-{m().n}</p>
}
`,
  props: { title: 'hello' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->hello<!--/-->-<!--bf:s1-->1<!--/--></p>
  `,
})
