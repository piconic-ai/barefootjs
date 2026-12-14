import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-const-array-spread-unresolved-client',
  description: 'Defer the memo reading the length of a module array containing a Set spread',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const ALL = [...new Set(['y', 'y']), 'z']
export function ModuleConstArraySpreadUnresolved() {
  const n = createMemo(() => ALL.length)
  return <p>{/* @client */ n()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
