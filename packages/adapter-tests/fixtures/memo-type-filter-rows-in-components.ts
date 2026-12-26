import { createFixture } from '../src/types'

/**
 * A memo filtering typed rows with a predicate that calls `.includes()` is a
 * list, not a boolean: a list rendering each row through components reads the
 * row's fields off its element type.
 */
export const fixture = createFixture({
  id: 'memo-type-filter-rows-in-components',
  description: 'Rows of a memo filtering with `.includes()` render through row components',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Order = { id: string; customer: string; amount: number }
function Row(props: { children?: unknown }) { return <tr>{props.children}</tr> }
function Cell(props: { children?: unknown }) { return <td>{props.children}</td> }
const orders: Order[] = [{ id: 'o1', customer: 'Ann', amount: 3 }, { id: 'o2', customer: 'Bob', amount: 4 }]
export function MemoTypeFilterRowsInComponents() {
  const [query] = createSignal('')
  const shown = createMemo(() => orders.filter(o => o.customer.includes(query())))
  return <table><tbody>{shown().map(o => <Row key={o.id}><Cell>{o.id}</Cell><Cell>{o.amount}</Cell></Row>)}</tbody></table>
}
`,
  expectedHtml: `
    <table bf-s="test"><tbody bf="s5"><tr bf-s="Row_*" data-key="o1"><td bf-s="test_s1"><!--bf:^s0-->o1<!--/--></td><td bf-s="test_s3"><!--bf:^s2-->3<!--/--></td></tr><tr bf-s="Row_*" data-key="o2"><td bf-s="test_s1"><!--bf:^s0-->o2<!--/--></td><td bf-s="test_s3"><!--bf:^s2-->4<!--/--></td></tr></tbody></table>
  `,
})
