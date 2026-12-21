import { createFixture } from '../src/types'

/**
 * The full repro of #4057: `const o = { k: 1 }`, `createMemo(() => ({ k:
 * o.k }))`, read as `m().k`. go-template failed at render time with a nil
 * pointer where Hono renders `1`.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-module-const-member',
  description: 'A memo returning an object literal that reads a module const member renders the member (#4057)',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const o = { k: 1 }
export function MemoObjectLiteralModuleConstMember() {
  const m = createMemo(() => ({ k: o.k }))
  return <p>{m().k}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
