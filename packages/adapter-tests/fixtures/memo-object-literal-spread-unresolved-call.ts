import { createFixture } from '../src/types'

/**
 * The shape of #4077: a memo returning an object literal that spreads a
 * call the static seed evaluator cannot resolve. `mk` builds its object in
 * a loop, a statement kind the evaluator bails on, so the memo's value is
 * known only to the JavaScript that runs it. Hono renders `1`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-unresolved-call',
  description: 'A memo returning an object literal that spreads a call the static evaluator cannot resolve renders the spread entries (#4077)',
  escapes: [{ kind: 'client-directive', fixture: 'memo-object-literal-spread-unresolved-call-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function mk() {
  const o: Record<string, number> = {}
  for (const k of ['a']) o[k] = 1
  return o
}
export function MemoObjectLiteralSpreadUnresolvedCall() {
  const m = createMemo(() => ({ ...mk() }))
  return <p>{m().a}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
