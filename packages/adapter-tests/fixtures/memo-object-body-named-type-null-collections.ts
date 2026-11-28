import { createFixture } from '../src/types'

/**
 * A memo returning an object literal under a named return type whose members read an array prop and an object prop the backend passes as `null` (directly and in a nested object): `createMemo<Obj>(() => ({ tags: props.tags, meta: props.meta, nested: { list: props.tags } }))`, each tested for truthiness beside an empty array and an empty object. Go converts the evaluated object into the named struct; a nil collection has to stay nil (JS `null`), not become an empty, truthy one.
 */
export const fixture = createFixture({
  id: 'memo-object-body-named-type-null-collections',
  description: 'A memo returning null collection members under a named return type keeps them null',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Obj = { tags: unknown[]; meta: Record<string, unknown>; nested: { list: unknown[] }; none: unknown[]; empty: Record<string, unknown> }
export function MemoObjectBodyNamedTypeNullCollections(props: { tags: unknown[]; meta: Record<string, unknown>; none: unknown[]; empty: Record<string, unknown> }) {
  const m = createMemo<Obj>(() => ({ tags: props.tags, meta: props.meta, nested: { list: props.tags }, none: props.none, empty: props.empty }))
  return <p>{m().tags ? 'y' : 'n'}|{m().meta ? 'y' : 'n'}|{m().nested.list ? 'y' : 'n'}|{m().none ? 'y' : 'n'}|{m().empty ? 'y' : 'n'}</p>
}
`,
  props: { tags: null, meta: null, none: [], empty: {} },
  expectedHtml: `
    <p bf-s="test" bf="s5"><!--bf-cond-start:s0-->n<!--bf-cond-end:s0-->|<!--bf-cond-start:s1-->n<!--bf-cond-end:s1-->|<!--bf-cond-start:s2-->n<!--bf-cond-end:s2-->|<!--bf-cond-start:s3-->y<!--bf-cond-end:s3-->|<!--bf-cond-start:s4-->y<!--bf-cond-end:s4--></p>
  `,
})
