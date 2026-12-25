import { createFixture } from '../src/types'

/**
 * An array member of a memo's object literal, whose rows a loop, a sort, a
 * slice, a `find` and a second memo's filter read by their source keys.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-member-rows',
  description: 'The rows of an array member of an object memo keep their fields',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Row = { id: string; on: boolean }
export function MemoObjectLiteralMemberRows() {
  const [rows] = createSignal<Row[]>([{ id: 'x', on: true }, { id: 'y', on: false }])
  const m = createMemo(() => ({ rows: rows() }))
  const picked = createMemo(() => m().rows.filter(row => row.on))
  return (
    <div>
      <ul>{m().rows.map(row => <li key={row.id}>{row.id}{row.on ? 'on' : 'off'}</li>)}</ul>
      <ul>{m().rows.toSorted((a, b) => b.id.localeCompare(a.id)).map(row => <li key={row.id}>{row.id}</li>)}</ul>
      <ul>{m().rows.slice(0, 1).map(row => <li key={row.id}>{row.id}</li>)}</ul>
      <ul>{picked().map(row => <li key={row.id}>{row.id}</li>)}</ul>
      <p>{m().rows.find(row => row.id === 'y')?.id}</p>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s2">
        <li data-key="x"><!--bf:s0-->x<!--/--><!--bf-cond-start:s1-->on<!--bf-cond-end:s1--></li>
        <li data-key="y"><!--bf:s0-->y<!--/--><!--bf-cond-start:s1-->off<!--bf-cond-end:s1--></li>
      </ul>
      <ul bf="s4">
        <li data-key="y"><!--bf:s3-->y<!--/--></li>
        <li data-key="x"><!--bf:s3-->x<!--/--></li>
      </ul>
      <ul bf="s6"><li data-key="x"><!--bf:s5-->x<!--/--></li></ul>
      <ul bf="s8"><li data-key="x"><!--bf:s7-->x<!--/--></li></ul>
      <p bf="s10"><!--bf:s9-->y<!--/--></p>
    </div>
  `,
})
