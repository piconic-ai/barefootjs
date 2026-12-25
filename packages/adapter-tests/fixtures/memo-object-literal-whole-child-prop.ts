import { createFixture } from '../src/types'

/**
 * A block-body memo's object passed whole to a child and read there by
 * member: as it is, inside an expression, and spread into another object.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-whole-child-prop',
  description: 'A child reads the members of a block-body object memo passed whole or inside an expression',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function Kid(props: { data: any }) {
  return <i>{props.data.label}</i>
}
export function MemoObjectLiteralWholeChildProp(props: { label: string; flag: boolean }) {
  const m = createMemo(() => {
    const text = props.label
    return { label: text }
  })
  const spread = createMemo(() => ({ ...m(), extra: 1 }))
  return (
    <div>
      <Kid data={m()} />
      <Kid data={props.flag && m()} />
      <Kid data={m() ?? null} />
      <Kid data={spread()} />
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
      <i bf-s="test_s3" bf="s1"><!--bf:s0-->L<!--/--></i>
    </div>
  `,
})
