import { createFixture } from '../src/types'

/**
 * A member read off a memo that returns an object literal built from a signal,
 * in each server position: text, an attribute, a comparison, a truthiness
 * test, a nested member, a loop row and a child component's prop.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-member-positions',
  description: 'A member of an object memo renders in every server position',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function Kid(props: { label: string }) {
  return <i>{props.label}</i>
}
export function MemoObjectLiteralMemberPositions() {
  const [a] = createSignal('v')
  const [rows] = createSignal(['1', '2'])
  const m = createMemo(() => ({ k: a(), deep: { b: a() } }))
  return (
    <div title={m().k}>
      <p>{m().k}</p>
      <p>{m().k === 'v' ? 'yes' : 'no'}</p>
      <p>{m().k && <b>shown</b>}</p>
      <p>{m().deep.b}</p>
      <ul>{rows().map(row => <li key={row}>{row}{m().k}</li>)}</ul>
      <Kid label={m().k} />
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s13" title="v">
      <p bf="s1"><!--bf:s0-->v<!--/--></p>
      <p bf="s3"><!--bf-cond-start:s2-->yes<!--bf-cond-end:s2--></p>
      <p bf="s5"><b bf-c="s4">shown</b></p>
      <p bf="s7"><!--bf:s6-->v<!--/--></p>
      <ul bf="s11">
        <li bf="s10" data-key="1"><!--bf:s8-->1<!--/--><!--bf:s9-->v<!--/--></li>
        <li bf="s10" data-key="2"><!--bf:s8-->2<!--/--><!--bf:s9-->v<!--/--></li>
      </ul>
      <i bf-s="test_s12" bf="s1"><!--bf:s0-->v<!--/--></i>
    </div>
  `,
})
