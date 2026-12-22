import { createFixture } from '../src/types'

/**
 * The `() => b.length` variant of #3985: `const api = { count: () =>
 * b.length }`, `createMemo(() => api.count())`, over a body-destructured
 * prop with an array default. The `[...b, 'z'].length` variant is
 * `destructure-default-spread-method-memo`.
 */
export const fixture = createFixture({
  id: 'memo-literal-const-method-length',
  description: 'A memo calling a literal const method that reads a defaulted destructured array prop renders its length (#3985)',
  escapes: [{ kind: 'client-directive', fixture: 'memo-literal-const-method-length-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoLiteralConstMethodLength(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count: () => b.length }
  const n = createMemo(() => api.count())
  return <p>{n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
