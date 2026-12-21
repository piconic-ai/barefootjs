import { createFixture } from '../src/types'

/**
 * The shape of #4077: `createMemo(() => ({ ...mk() }))` where the static
 * seed evaluator cannot resolve the spread of a call. The DSL adapters
 * rendered the memo empty with no diagnostic where Hono renders the
 * computed value; go-template refuses it with BF101
 * (`refuseUnseededObjectMemo`). The report names the shape but gives no
 * source: `mk` is a module function returning `{ a: 1 }`, read as `m().a`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-call',
  description: 'A memo returning an object literal that spreads a call renders the spread entries (#4077)',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const mk = () => ({ a: 1 })
export function MemoObjectLiteralSpreadCall() {
  const m = createMemo(() => ({ ...mk() }))
  return <p>{m().a}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
