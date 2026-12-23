import { createFixture } from '../src/types'

/**
 * The `||` spelling of `memo-array-const-nullish-mapped-join-length`, one
 * reading of the `.map().join('')` default shape of #4016 item 2. Every
 * template adapter refuses it (BF101).
 */
export const fixture = createFixture({
  id: 'memo-array-const-or-mapped-join-length',
  description: 'A memo reading the length of an array const with a mapped, joined `||` fallback element renders it (#4016)',
  escapes: [{ kind: 'client-directive', fixture: 'memo-array-const-or-mapped-join-length-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoArrayConstOrMappedJoinLength(props: { b?: string }) {
  const pair = [props.b || ['y'].map(s => s).join(''), 'z']
  const n = createMemo(() => pair.length)
  return <p>{n()}</p>
}
`,
  props: {},
  dataPoints: [
    { name: 'b-present', props: { b: 'p' } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
