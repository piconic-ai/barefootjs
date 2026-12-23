import { createFixture } from '../src/types'

/**
 * The member read sits in a child input, which has no client-only form (the
 * reference renderer passes the value on whatever the marker says), so it is
 * not refused.
 */
export const fixture = createFixture({
  id: 'memo-props-object-child-input-read',
  description: 'A child input reading a member of a memo holding the props object receives the prop',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function MemoPropsObjectChild(p: { label?: string }) {
  return <i>{p.label}</i>
}
export function MemoPropsObjectChildInputRead(props: { title?: string }) {
  const m = createMemo(() => ({ ...props }))
  return <p><MemoPropsObjectChild label={m().title} /></p>
}
`,
  props: { title: 'hello' },
  expectedHtml: `
    <p bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->hello<!--/--></i></p>
  `,
})
