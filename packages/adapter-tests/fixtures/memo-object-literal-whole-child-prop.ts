import { createFixture } from '../src/types'

/**
 * A memo's object passed whole to a child and read there by member: as it is,
 * inside an expression, spread into another object and nested in one. The child
 * props are typed `any` and with a named type, and one child destructures.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-whole-child-prop',
  description: 'A child reads the members of an object memo passed whole or inside an expression',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Data = { label: string }
function AnyKid(props: { data: any }) {
  return <i>{props.data.label}</i>
}
function DestructuredKid({ data }: { data: any }) {
  return <b>{data.inner.label}</b>
}
function TypedKid(props: { data: Data }) {
  return <em>{props.data.label}</em>
}
export function MemoObjectLiteralWholeChildProp(props: { label: string; flag: boolean }) {
  const m = createMemo(() => {
    const text = props.label
    return { label: text }
  })
  const spread = createMemo(() => ({ ...m(), extra: 1 }))
  const nested = createMemo(() => ({ inner: m() }))
  return (
    <div>
      <AnyKid data={m()} />
      <AnyKid data={props.flag && m()} />
      <AnyKid data={spread()} />
      <DestructuredKid data={nested()} />
      <TypedKid data={m()} />
    </div>
  )
}
`,
  props: { label: 'L', flag: true },
  expectedHtml: `
    <div bf-s="test">
      <i bf-s="test_s0" bf="s1"><!--bf:s0-->L<!--/--></i>
      <i bf-s="test_s1" bf="s1"><!--bf:s0-->L<!--/--></i>
      <i bf-s="test_s2" bf="s1"><!--bf:s0-->L<!--/--></i>
      <b bf-s="test_s3" bf="s1"><!--bf:s0-->L<!--/--></b>
      <em bf-s="test_s4" bf="s1"><!--bf:s0-->L<!--/--></em>
    </div>
  `,
})
