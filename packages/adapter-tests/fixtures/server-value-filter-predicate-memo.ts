import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-filter-predicate-memo',
  description: 'A filter predicate reads a statement-bodied memo',
  escapes: [{ kind: 'client-directive', fixture: 'server-value-filter-predicate-memo-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function Demo(props: { n: number; rows: number[] }) {
  const cutoff = createMemo(() => {
    let value = 1
    value += props.n
    return value
  })
  return <ul>{props.rows.filter(row => row > cutoff()).map(row => <li key={row}>{row}</li>)}</ul>
}
`,
  props: { n: 2, rows: [1, 2, 3, 4] },
  expectedHtml: `
    <ul bf-s="test" bf="s1"><li data-key="4"><!--bf:s0-->4<!--/--></li></ul>
  `,
})
