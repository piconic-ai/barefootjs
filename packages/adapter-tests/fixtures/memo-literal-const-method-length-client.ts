import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-literal-const-method-length-client',
  description: 'The client-directive escape of memo literal const method length',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoLiteralConstMethodLengthClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count: () => b.length }
  const n = createMemo(() => api.count())
  return <p>{/* @client */ n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
