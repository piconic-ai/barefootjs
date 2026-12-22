import { createFixture } from '../src/types'

/**
 * A memo filtering a module array of objects, rendered as a list: each row
 * keeps its fields.
 */
export const fixture = createFixture({
  id: 'memo-filtered-module-array-row-fields',
  description: 'Rows of a memo filtering a module array render their fields',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Order = { id: string; amount: number }
const orders: Order[] = [{ id: 'o1', amount: 3 }, { id: 'o2', amount: 4 }]
export function MemoFilteredModuleArrayRowFields() {
  const rows = createMemo(() => orders.filter(o => o.amount > 0))
  return <ul>{rows().map(o => <li key={o.id}>{o.amount}</li>)}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="o1"><!--bf:s0-->3<!--/--></li>
      <li data-key="o2"><!--bf:s0-->4<!--/--></li>
    </ul>
  `,
})
