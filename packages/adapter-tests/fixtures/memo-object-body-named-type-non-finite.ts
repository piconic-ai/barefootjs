import { createFixture } from '../src/types'

/**
 * A memo returning an object literal of non-finite numbers under a named return type: `createMemo<Obj>(() => ({ inf: 1 / 0, neg: -1 / 0, nan: 0 / 0 }))`. Go converts the evaluated object into the named struct; through JSON, which has no form for a non-finite number, the conversion panicked.
 */
export const fixture = createFixture({
  id: 'memo-object-body-named-type-non-finite',
  description: 'A memo returning non-finite numbers under a named return type renders Infinity, -Infinity and NaN',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Obj = { inf: number; neg: number; nan: number }
export function MemoObjectBodyNamedTypeNonFinite() {
  const m = createMemo<Obj>(() => ({ inf: 1 / 0, neg: -1 / 0, nan: 0 / 0 }))
  return <p>{m().inf}|{m().neg}|{m().nan}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s3"><!--bf:s0-->Infinity<!--/-->|<!--bf:s1-->-Infinity<!--/-->|<!--bf:s2-->NaN<!--/--></p>
  `,
})
