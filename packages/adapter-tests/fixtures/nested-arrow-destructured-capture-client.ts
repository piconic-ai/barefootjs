import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'nested-arrow-destructured-capture-client',
  description: 'A client-deferred memo read calls the arrow that captures the row id',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function NestedArrowDestructuredCaptureClient(props: { id: string; rows: { id: string }[] }) {
  const projected = createMemo(() => props.rows.map(({ id }) => ({ read: () => id })))
  return <p>{/* @client */ projected()[0]?.read()}</p>
}
`,
  props: { id: 'outer-id', rows: [{ id: 'row-id' }] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
