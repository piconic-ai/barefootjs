import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-filter-predicate-memo-client',
  description: 'Defer the filtered loop that reads the memo to the client',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function Demo(props: { n: number; rows: number[] }) {
  const cutoff = createMemo(() => {
    let value = 1
    value += props.n
    return value
  })
  return <ul>{/* @client */ props.rows.filter(row => row > cutoff()).map(row => <li key={row}>{row}</li>)}</ul>
}
`,
  props: { n: 2, rows: [1, 2, 3, 4] },
  expectedHtml: `
    <ul bf-s="test" bf="s1"></ul>
  `,
})
