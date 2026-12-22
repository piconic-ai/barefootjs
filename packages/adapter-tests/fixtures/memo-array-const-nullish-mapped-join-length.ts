import { createFixture } from '../src/types'

/**
 * Another reading of item 2 of #4016's `.map().join('')` shape: the
 * default is a `??` fallback inside the array const. Every template adapter
 * refuses it (BF101).
 */
export const fixture = createFixture({
  id: 'memo-array-const-nullish-mapped-join-length',
  description: 'A memo reading the length of an array const with a mapped, joined fallback element renders it (#4016)',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoArrayConstNullishMappedJoinLength(props: { b?: string }) {
  const pair = [props.b ?? ['y'].map(s => s).join(''), 'z']
  const n = createMemo(() => pair.length)
  return <p>{n()}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'memo-array-const-nullish-mapped-join-length-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
