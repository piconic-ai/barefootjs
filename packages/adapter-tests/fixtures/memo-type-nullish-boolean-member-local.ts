import { createFixture } from '../src/types'

/**
 * `props.cfg.off ?? 'none'` holds the boolean `false`, which renders nothing
 * as a text child when the memo's result is held in a const, or read behind
 * another `??`. The memo is typed `string` by its fallback.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-boolean-member-local',
  description: 'A memo holding a false member of an object prop renders nothing through a const and behind ??',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeNullishBooleanMemberLocal(props: { cfg: { off?: boolean } }) {
  const shown = createMemo(() => props.cfg.off ?? 'none')
  const via = shown()
  return <p>[{via}][{shown() ?? 'alt'}]</p>
}
`,
  props: { cfg: { off: false } },
  expectedHtml: `
    <p bf-s="test" bf="s2">[<!--bf:s0--><!--/-->][<!--bf:s1--><!--/-->]</p>
  `,
})
