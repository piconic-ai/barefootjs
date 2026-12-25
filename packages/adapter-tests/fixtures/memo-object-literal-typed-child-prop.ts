import { createFixture } from '../src/types'

/**
 * A memo's whole object literal passed to a child whose required prop has a
 * named object type, read there by member.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-typed-child-prop',
  description: 'A child reads a member of an object memo passed as a prop with a named type',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Data = { label: string }
function Kid(props: { data: Data }) {
  return <i>{props.data.label}</i>
}
export function MemoObjectLiteralTypedChildProp() {
  const [a] = createSignal('v')
  const m = createMemo(() => ({ label: a() }))
  return <p><Kid data={m()} /></p>
}
`,
  expectedHtml: `
    <p bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->v<!--/--></i></p>
  `,
})
