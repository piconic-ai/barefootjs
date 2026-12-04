import { createFixture } from '../src/types'

/**
 * A memo returning an array of object literals under a named element type that read a module const member: `createMemo<Row[]>(() => [{ id: "a", k: o.k }, { id: "b", k: 2 }])`, rendered in a loop.
 */
export const fixture = createFixture({
  id: 'memo-array-of-objects-named-type',
  description: 'A memo returning an array of object literals under a named element type renders each row',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Row = { id: string; k: number }
const o = { k: 1 }
export function MemoArrayOfObjectsNamedType() {
  const rows = createMemo<Row[]>(() => [{ id: 'a', k: o.k }, { id: 'b', k: 2 }])
  return <ul>{rows().map(r => <li key={r.id}>{r.id}{r.k}</li>)}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li data-key="a"><!--bf:s0-->a<!--/--><!--bf:s1-->1<!--/--></li>
      <li data-key="b"><!--bf:s0-->b<!--/--><!--bf:s1-->2<!--/--></li>
    </ul>
  `,
})
