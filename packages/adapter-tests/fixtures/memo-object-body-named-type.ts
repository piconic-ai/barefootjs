import { createFixture } from '../src/types'

/**
 * A memo returning an object literal under a named return type, reading a
 * module const member and a prop: `type Obj = { k: number; s: string }`,
 * `createMemo<Obj>(() => ({ k: o.k, s: props.s }))`. Go types the field as
 * the named struct, so the evaluated object is converted into it (the raw
 * `any` failed the Go build). The DSL adapters seeded the memo statically,
 * with the prop absent (`s` empty), until the seed plan projected the const
 * member read and the memo seeded in the template.
 */
export const fixture = createFixture({
  id: 'memo-object-body-named-type',
  description: 'A memo returning an object literal under a named return type renders the member',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Obj = { k: number; s: string }
const o = { k: 1 }
export function MemoObjectBodyNamedType(props: { s: string }) {
  const m = createMemo<Obj>(() => ({ k: o.k, s: props.s }))
  return <p>{m().k}|{m().s}</p>
}
`,
  props: { s: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->1<!--/-->|<!--bf:s1-->q<!--/--></p>
  `,
})
