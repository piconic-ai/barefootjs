import { createFixture } from '../src/types'

/**
 * The `/* @client *\/` escape of `memo-object-literal-whole-use`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-whole-use-client',
  description: 'The client-directive escape of an object memo passed whole to a child',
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
      {/* @client */ a() ? <Kid data={m()} /> : null}
      {/* @client */ a() ? <Kid data={m().deep} /> : null}
      <ul>{m().rows.map(row => <li key={row.label}>{row.label}</li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s6"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s2--><!--bf-cond-end:s2--><ul bf="s5"><li data-key="v"><!--bf:s4-->v<!--/--></li></ul></div>
  `,
})
