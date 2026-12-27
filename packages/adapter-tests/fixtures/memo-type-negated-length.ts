import { createFixture } from '../src/types'

/**
 * `!x.length` and `x.length === n` are booleans, however they end.
 */
export const fixture = createFixture({
  id: 'memo-type-negated-length',
  description: 'A memo negating or comparing a `.length` is a boolean: nothing as text, `true` / `false` as a string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeNegatedLength(props: { items?: string[] }) {
  const [tags] = createSignal(['x', 'yyy'])
  const empty = createMemo(() => !tags().length)
  const all = createMemo(() => tags().length === 2)
  const missing = createMemo(() => !props.items?.length)
  const none = createMemo(() => props.items?.length === 0)
  return <p data-empty={String(empty())} data-all={String(all())} data-missing={String(missing())} data-none={String(none())}>{empty()}{all()}{missing()}{none()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s4" data-all="true" data-empty="false" data-missing="true" data-none="false"><!--bf:s0--><!--/--><!--bf:s1--><!--/--><!--bf:s2--><!--/--><!--bf:s3--><!--/--></p>
  `,
})
