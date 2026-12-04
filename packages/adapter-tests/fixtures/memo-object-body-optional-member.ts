import { createFixture } from '../src/types'

/**
 * A memo returning an object literal that omits an optional member of its return type: `createMemo<{ k: number; j?: string }>(() => ({ k: 1 }))`, read with a fallback.
 */
export const fixture = createFixture({
  id: 'memo-object-body-optional-member',
  description: 'A memo returning an object literal that omits an optional member renders the fallback',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoObjectBodyOptionalMember() {
  const m = createMemo<{ k: number; j?: string }>(() => ({ k: 1 }))
  return <p>{m().k}|{m().j ?? 'none'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->1<!--/-->|<!--bf:s1-->none<!--/--></p>
  `,
})
