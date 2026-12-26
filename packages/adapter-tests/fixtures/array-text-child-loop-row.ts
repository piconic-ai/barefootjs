import { createFixture } from '../src/types'

/**
 * An array read inside a loop row as a text child: a field of the row, a
 * destructured field, a preamble local, a row that is itself an array, a
 * method over a field, an optional field with a fallback, an outer array, a
 * row of an aliased or `readonly` array type, and an untyped literal signal's
 * row. The row parameter `xs` shadows the outer array.
 */
export const fixture = createFixture({
  id: 'array-text-child-loop-row',
  description: 'An array child in a loop row renders its items one after another',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
interface Row { id: string; tags: string[]; notes?: string[]; more?: { tags: string[] } }
type Rows = Row[]
export function ArrayTextChildLoopRow({ rows, aliased, fixed, grid, xs }: {
  rows: Row[]
  aliased: Rows
  fixed: readonly Row[]
  grid: string[][]
  xs: string[]
}) {
  const [items, setItems] = createSignal([{ id: '1', tags: ['a', 'b'] }])
  return (
    <div onClick={() => setItems([])}>
      <ul>{rows.map(row => <li key={row.id}>{row.tags}<b>{row.tags.slice(1)}</b><i>{row.notes ?? 'none'}</i><u>{row.more?.tags}</u></li>)}</ul>
      <ul>{rows.map(({ id, tags }) => <li key={id}>{tags}</li>)}</ul>
      <ul>{rows.map(row => { const local = row.tags; return <li key={row.id}>{local}</li> })}</ul>
      <ul>{rows.map(row => <li key={row.id}>{xs}</li>)}</ul>
      <ul>{rows.map(xs => <li key={xs.id}>{xs.id}</li>)}</ul>
      <ul>{aliased.map((row, i) => <li key={i}>{row.tags}</li>)}</ul>
      <ul>{fixed.map((row, i) => <li key={i}>{row.tags}</li>)}</ul>
      <ul>{grid.map((cells, i) => <li key={i}>{cells}</li>)}</ul>
      <ul>{items().map(item => <li key={item.id}>{item.tags}</li>)}</ul>
    </div>
  )
}
`,
  props: {
    rows: [{ id: '1', tags: ['a', '<b>'], notes: ['n', 'm'], more: { tags: ['r', 's'] } }, { id: '2', tags: [] }],
    aliased: [{ id: '1', tags: ['c', 'd'] }],
    fixed: [{ id: '1', tags: ['e', 'f'] }],
    grid: [['a', 'b'], ['c']],
    xs: ['x', 'y'],
  },
  expectedHtml: `
    <div bf-s="test" bf="s23">
      <ul bf="s4">
        <li data-key="1">
          <!--bf:s0-->a&lt;b&gt;<!--/-->
          <b><!--bf:s1-->&lt;b&gt;<!--/--></b>
          <i><!--bf:s2-->nm<!--/--></i>
          <u><!--bf:s3-->rs<!--/--></u>
        </li>
        <li data-key="2">
          <!--bf:s0-->
          <!--/-->
          <b><!--bf:s1--><!--/--></b>
          <i><!--bf:s2-->none<!--/--></i>
          <u><!--bf:s3--><!--/--></u>
        </li>
      </ul>
      <ul bf="s6">
        <li data-key="1"><!--bf:s5-->a&lt;b&gt;<!--/--></li>
        <li data-key="2"><!--bf:s5--><!--/--></li>
      </ul>
      <ul bf="s8">
        <li data-key="1"><!--bf:s7-->a&lt;b&gt;<!--/--></li>
        <li data-key="2"><!--bf:s7--><!--/--></li>
      </ul>
      <ul bf="s11">
        <li bf="s10" data-key="1"><!--bf:s9-->xy<!--/--></li>
        <li bf="s10" data-key="2"><!--bf:s9-->xy<!--/--></li>
      </ul>
      <ul bf="s14">
        <li bf="s13" data-key="1"><!--bf:s12-->1<!--/--></li>
        <li bf="s13" data-key="2"><!--bf:s12-->2<!--/--></li>
      </ul>
      <ul bf="s16"><li data-key="0"><!--bf:s15-->cd<!--/--></li></ul>
      <ul bf="s18"><li data-key="0"><!--bf:s17-->ef<!--/--></li></ul>
      <ul bf="s20">
        <li data-key="0"><!--bf:s19-->ab<!--/--></li>
        <li data-key="1"><!--bf:s19-->c<!--/--></li>
      </ul>
      <ul bf="s22"><li data-key="1"><!--bf:s21-->ab<!--/--></li></ul>
    </div>
  `,
})
