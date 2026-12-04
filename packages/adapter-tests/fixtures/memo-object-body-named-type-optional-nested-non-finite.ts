import { createFixture } from '../src/types'

/**
 * A memo returning an object literal under a named return type whose optional nested objects, array elements and record values hold non-finite numbers: `createMemo<Obj>(() => ({ inner: { k: 1 / 0 }, arr: [{ k: -1 / 0 }], rec: { a: { k: 1 / 0 } }, anon: { k: 0 / 0 } }))`. Go types an optional nested object as `bf.Opt[*T]`; converting the evaluated object into it fell back to JSON, which has no form for a non-finite number, and panicked.
 */
export const fixture = createFixture({
  id: 'memo-object-body-named-type-optional-nested-non-finite',
  description: 'A memo returning non-finite numbers in optional nested objects, array elements and record values under a named return type keeps them',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Inner = { k: number }
type Obj = { inner?: Inner; arr: Inner[]; rec: Record<string, Inner>; anon?: { k: number } }
export function MemoObjectBodyNamedTypeOptionalNestedNonFinite() {
  const m = createMemo<Obj>(() => ({ inner: { k: 1 / 0 }, arr: [{ k: -1 / 0 }], rec: { a: { k: 1 / 0 } }, anon: { k: 0 / 0 } }))
  return <p>{m().inner?.k > 1e308 ? 'inf' : 'fin'}|{m().arr[0].k < -1e308 ? 'neg' : 'fin'}|{m().rec.a.k > 1e308 ? 'inf' : 'fin'}|{m().anon?.k}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s4"><!--bf-cond-start:s0-->inf<!--bf-cond-end:s0-->|<!--bf-cond-start:s1-->neg<!--bf-cond-end:s1-->|<!--bf-cond-start:s2-->inf<!--bf-cond-end:s2-->|<!--bf:s3-->NaN<!--/--></p>
  `,
})
