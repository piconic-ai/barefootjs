import { createFixture } from '../src/types'

/**
 * A memo that spreads another memo derived from the query string and adds an
 * entry of its own.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-lowered-memo',
  description: 'An entry added to a spread of a query-derived memo renders',
  source: `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function MemoObjectLiteralSpreadLoweredMemo() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { sort: sp.get('sort') ?? 'date' }
  })
  const more = createMemo(() => ({ ...params(), extra: 'e' }))
  return <p>{more().sort}|{more().extra}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->date<!--/-->|<!--bf:s1-->e<!--/--></p>
  `,
})
