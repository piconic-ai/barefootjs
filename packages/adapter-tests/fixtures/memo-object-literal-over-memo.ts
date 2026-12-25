import { createFixture } from '../src/types'

/**
 * A memo that returns an object literal, read through further memos: an
 * identity, a spread, an object holding one of its members, and a scalar.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-over-memo',
  description: 'An object memo read through other memos keeps its members',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralOverMemo() {
  const [a] = createSignal('v')
  const base = createMemo(() => ({ id: a() }))
  const same = createMemo(() => base())
  const spread = createMemo(() => ({ ...base(), extra: 'e' }))
  const nested = createMemo(() => ({ of: base().id }))
  const text = createMemo(() => base().id + '!')
  return <p>{base().id}|{same().id}|{spread().id}{spread().extra}|{nested().of}|{text()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s6"><!--bf:s0-->v<!--/-->|<!--bf:s1-->v<!--/-->|<!--bf:s2-->v<!--/--><!--bf:s3-->e<!--/-->|<!--bf:s4-->v<!--/-->|<!--bf:s5-->v!<!--/--></p>
  `,
})
