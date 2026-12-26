import { createFixture } from '../src/types'

/**
 * `props.cfg.off ?? 'none'` holds the boolean `false`. The memo is typed
 * `string` by its fallback, so a concatenation takes the value for a string.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-boolean-member-concat',
  description: 'A memo holding a boolean member of an object prop concatenates as true or false',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeNullishBooleanMemberConcat(props: { cfg: { off?: boolean } }) {
  const shown = createMemo(() => props.cfg.off ?? 'none')
  return <p>{'v:' + shown()}</p>
}
`,
  props: { cfg: { off: false } },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->v:false<!--/--></p>
  `,
})
