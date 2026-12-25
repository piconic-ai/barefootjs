import { createFixture } from '../src/types'

/**
 * A memo's object, a part of it and a row of it passed to a child that reads
 * it by member, in a component that also has a loop.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-whole-use',
  description: 'A child reads the members of an object memo passed whole beside a loop',
  escapes: [{ kind: 'client-directive', fixture: 'memo-object-literal-whole-use-client' }],
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function Kid(props: { data: any }) {
  return <i>{props.data.label}</i>
}
export function MemoObjectLiteralWholeUse() {
  const [a] = createSignal('v')
  const m = createMemo(() => ({ label: a(), deep: { label: a() }, rows: [{ label: a() }] }))
  return (
    <div>
      <Kid data={m()} />
      <Kid data={m().deep} />
      <ul>{m().rows.map(row => <li key={row.label}><Kid data={row} /></li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <i bf-s="test_s0" bf="s1"><!--bf:s0-->v<!--/--></i>
      <i bf-s="test_s1" bf="s1"><!--bf:s0-->v<!--/--></i>
      <ul bf="s3"><li data-key="v"><i bf-s="test_s2" bf="s1"><!--bf:s0-->v<!--/--></i></li></ul>
    </div>
  `,
})
