import { createFixture } from '../src/types'

/**
 * An array member of an object memo as an attribute value, and a row object of
 * it as a text child, in a component with a loop.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-printed-whole',
  description: 'An array member as an attribute joins its items, and a row object as text renders nothing',
  escapes: [{ kind: 'client-directive', fixture: 'memo-object-literal-printed-whole-client' }],
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralPrintedWhole() {
  const [a] = createSignal('v')
  const [list] = createSignal(['a', 'b'])
  const m = createMemo(() => ({ list: list(), rows: [{ id: a() }] }))
  return (
    <div title={m().list}>
      <ul>{m().rows.map(row => <li key={row.id}>{row}</li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s2" title="a,b"><ul bf="s1"><li data-key="v"><!--bf:s0--><!--/--></li></ul></div>
  `,
})
