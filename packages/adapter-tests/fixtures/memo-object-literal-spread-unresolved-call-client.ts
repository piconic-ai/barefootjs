import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-object-literal-spread-unresolved-call-client',
  description: 'The client-directive escape of a memo spreading a call the static evaluator cannot resolve',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function mk() {
  const o: Record<string, number> = {}
  for (const k of ['a']) o[k] = 1
  return o
}
export function MemoObjectLiteralSpreadUnresolvedCallClient() {
  const m = createMemo(() => ({ ...mk() }))
  return <p>{/* @client */ m().a}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
