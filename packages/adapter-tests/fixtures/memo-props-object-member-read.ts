import { createFixture } from '../src/types'

/**
 * A memo whose value is the whole props object, read by member. A `(props)`
 * component's template binds each prop as its own variable and nothing for
 * `props` itself, so the value cannot be built on the server. Stash-template
 * adapters refuse with BF101 (`unbound-name`).
 */
export const fixture = createFixture({
  id: 'memo-props-object-member-read',
  description: 'A member read of a memo holding the props object renders the prop',
  escapes: [{ kind: 'client-directive', fixture: 'memo-props-object-member-read-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoPropsObjectMemberRead(props: { title?: string }) {
  const m = createMemo(() => ({ ...props }))
  return <p>{m().title}</p>
}
`,
  props: { title: 'hello' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->hello<!--/--></p>
  `,
})
