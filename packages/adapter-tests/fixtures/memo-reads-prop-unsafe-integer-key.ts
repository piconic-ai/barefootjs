import { createFixture } from '../src/types'

/**
 * A memo reading a prop object member by a numeric string key past 2^53, with the neighbouring key present: `props.data["9007199254740993"]`. As a number the key rounds to 9007199254740992, which names the other member.
 */
export const fixture = createFixture({
  id: 'memo-reads-prop-unsafe-integer-key',
  description: 'A memo reading a member by an integer string key past 2^53 reads that key',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoReadsPropUnsafeIntegerKey(props: { data: Record<string, string> }) {
  const m = createMemo(() => props.data['9007199254740993'])
  const z = createMemo(() => props.data['01'])
  return <p>{m()}|{z() ?? 'none'}</p>
}
`,
  props: { data: { '9007199254740992': 'low', '9007199254740993': 'high', '1': 'one', '01': 'zero-one' } },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->high<!--/-->|<!--bf:s1-->zero-one<!--/--></p>
  `,
})
