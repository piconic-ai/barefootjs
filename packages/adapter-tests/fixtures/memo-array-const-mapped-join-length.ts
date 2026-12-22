import { createFixture } from '../src/types'

/**
 * Item 2 of #4016, fourth shape: `createMemo(() => pair.length)` over an
 * array const whose first element is a `.map().join('')` of a defaulted
 * prop (`const { b = ['y'] } = props`, `const pair = [b.map(s =>
 * s).join(''), 'z']`). The report does not give the source; this is the
 * reading of its one-line description. go-template rendered `0`.
 */
export const fixture = createFixture({
  id: 'memo-array-const-mapped-join-length',
  description: 'A memo reading the length of an array const built from a mapped, joined defaulted prop renders the length (#4016)',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoArrayConstMappedJoinLength(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const pair = [b.map(s => s).join(''), 'z']
  const n = createMemo(() => pair.length)
  return <p>{n()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
