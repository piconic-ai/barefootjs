import { createFixture } from '../src/types'

/**
 * The `/* @client *\/` escape of `memo-object-literal-printed-whole`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-printed-whole-client',
  description: 'The client-directive escape of an array member as an attribute and a row object as text',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralPrintedWhole() {
  const [a] = createSignal('v')
  const [list] = createSignal(['a', 'b'])
  const m = createMemo(() => ({ list: list(), rows: [{ id: a() }] }))
  return (
    <div title={/* @client */ m().list}>
      <ul>{m().rows.map(row => <li key={row.id}>{/* @client */ row}</li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s2"><ul bf="s1"><li data-key="v"><!--bf:s0--><!--/--></li></ul></div>
  `,
})
