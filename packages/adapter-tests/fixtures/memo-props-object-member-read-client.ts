import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-props-object-member-read-client',
  description: 'The client-directive escape of a member read of a memo holding the props object',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoPropsObjectMemberReadClient(props: { title?: string }) {
  const m = createMemo(() => ({ ...props }))
  return <p>{/* @client */ m().title}</p>
}
`,
  props: { title: 'hello' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
