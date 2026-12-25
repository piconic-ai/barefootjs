import { createFixture } from '../src/types'

/**
 * `props.cfg.off ?? 'none'` holds the boolean `false`, so a test of the memo
 * fails. The memo is typed `string` by its fallback, and the text `false` is
 * truthy.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-boolean-member-test',
  description: 'A memo holding a false member of an object prop is falsy',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeNullishBooleanMemberTest(props: { cfg: { off?: boolean } }) {
  const shown = createMemo(() => props.cfg.off ?? 'none')
  return <p>{shown() ? 'yes' : 'no'}</p>
}
`,
  props: { cfg: { off: false } },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf-cond-start:s0-->no<!--bf-cond-end:s0--></p>
  `,
})
