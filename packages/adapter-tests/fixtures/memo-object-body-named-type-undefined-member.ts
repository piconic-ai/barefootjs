import { createFixture } from '../src/types'

/**
 * A memo returning an object literal with an `undefined` member under a named return type: `createMemo<U>(() => ({ k: undefined, s: "x" }))` with `k: number | undefined`, and an optional member `createMemo<O>(() => ({ k: undefined }))`, each tested against `undefined`. Through JSON the member became `null`, which flipped the test.
 */
export const fixture = createFixture({
  id: 'memo-object-body-named-type-undefined-member',
  description: 'A memo returning an undefined member under a named return type keeps it undefined',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type U = { k: number | undefined; s: string }
type O = { k?: number }
export function MemoObjectBodyNamedTypeUndefinedMember() {
  const m = createMemo<U>(() => ({ k: undefined, s: 'x' }))
  const o = createMemo<O>(() => ({ k: undefined }))
  return <p>{m().k === undefined ? 'u' : 'd'}|{m().s}|{o().k === undefined ? 'u' : 'd'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s3"><!--bf-cond-start:s0-->u<!--bf-cond-end:s0-->|<!--bf:s1-->x<!--/-->|<!--bf-cond-start:s2-->u<!--bf-cond-end:s2--></p>
  `,
})
