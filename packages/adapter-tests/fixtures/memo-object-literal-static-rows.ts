import { createFixture } from '../src/types'

/**
 * Rows of an object memo whose values are all literals, read through array
 * methods.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-static-rows',
  description: 'Rows of an all-literal object memo are found, sorted and sliced by their members',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoObjectLiteralStaticRows() {
  const m = createMemo(() => ({ rows: [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }] }))
  return (
    <div>
      <p>{m().rows.find(row => row.id === 'a')?.name}|{m().rows.findLast(row => row.id !== 'a')?.name}</p>
      <ul>{m().rows.toSorted((x, y) => x.id.localeCompare(y.id)).map(row => <li key={row.id}>{row.name}</li>)}</ul>
      <ul>{m().rows.slice(1).map(row => <li key={row.id}>{row.name}</li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <p bf="s2"><!--bf:s0-->A<!--/-->|<!--bf:s1-->B<!--/--></p>
      <ul bf="s4">
        <li data-key="a"><!--bf:s3-->A<!--/--></li>
        <li data-key="b"><!--bf:s3-->B<!--/--></li>
      </ul>
      <ul bf="s6"><li data-key="a"><!--bf:s5-->A<!--/--></li></ul>
    </div>
  `,
})
