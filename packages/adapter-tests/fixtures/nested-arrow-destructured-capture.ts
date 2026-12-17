import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'nested-arrow-destructured-capture',
  description: 'An arrow stored in a memo projection reads the row id even with a same-named prop',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function NestedArrowDestructuredCapture(props: { id: string; rows: { id: string }[] }) {
  const projected = createMemo(() => props.rows.map(({ id }) => ({ read: () => id })))
  return <p>{projected()[0]?.read()}</p>
}
`,
  props: { id: 'outer-id', rows: [{ id: 'row-id' }] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->row-id<!--/--></p>
  `,
  escapes: [{ kind: 'client-directive', fixture: 'nested-arrow-destructured-capture-client' }],
})
