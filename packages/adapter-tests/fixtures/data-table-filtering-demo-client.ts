import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'data-table-filtering-demo-client',
  description: 'Defer the rows that read a memo with a chained string-method filter predicate',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const payments = [{ id: 1, email: 'a@example.com' }, { id: 2, email: 'b@example.com' }]
export function Demo() {
  const [filter] = createSignal('')
  const filteredData = createMemo(() =>
    payments.filter(row => row.email.toLowerCase().includes(filter().toLowerCase()))
  )
  return <ul>{/* @client */ filteredData().map(row => <li key={row.id}>{row.email}</li>)}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s1"></ul>
  `,
})
