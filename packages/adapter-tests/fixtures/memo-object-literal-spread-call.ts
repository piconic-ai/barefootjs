import { createFixture } from '../src/types'

/**
 * A memo returning an object literal that spreads a call the static seed
 * evaluator resolves: `createMemo(() => ({ ...mk() }))` with a module
 * `mk = () => ({ a: 1 })`, read as `m().a`. Hono renders `1`; the DSL
 * adapters render it too; go-template renders the slot empty with no
 * diagnostic (registry entry `object-memo-spread-call-unseeded`). The
 * variant whose helper the evaluator cannot fold is
 * `memo-object-literal-spread-unresolved-call`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-call',
  description: 'A memo returning an object literal that spreads a resolvable call renders the spread entries',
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
