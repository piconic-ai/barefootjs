import { createFixture } from '../src/types'

/**
 * A memo's whole object literal passed to a child whose prop is a
 * `Record<string, string>`, read there by member.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-record-child-prop',
  description: 'A child reads a member of an object memo passed as a Record prop',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function Kid(props: { data: Record<string, string> }) {
  return <i>{props.data.label}</i>
}
export function MemoObjectLiteralRecordChildProp() {
  const [a] = createSignal('v')
  const m = createMemo(() => ({ label: a() }))
  return <p><Kid data={m()} /></p>
}
`,
  expectedHtml: `
    <p bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->v<!--/--></i></p>
  `,
})
