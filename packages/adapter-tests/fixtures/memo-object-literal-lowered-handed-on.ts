import { createFixture } from '../src/types'

/**
 * The object of a memo derived from the query string, handed on whole: to a
 * signal, through another memo, and inside another memo's object to a child.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-lowered-handed-on',
  description: 'A query-derived object memo keeps its members through a signal, a memo and a child',
  source: `
'use client'
import { createMemo, createSearchParams, createSignal } from '@barefootjs/client'
function Kid(props: { data: any }) {
  return <i>{props.data.sort}</i>
}
export function MemoObjectLiteralLoweredHandedOn() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { sort: sp.get('sort') ?? 'date' }
  })
  const same = createMemo(() => params())
  const [held] = createSignal(params())
  const [heldSame] = createSignal(same())
  const nested = createMemo(() => ({ of: params() }))
  return (
    <div>
      <p>{held().sort}|{heldSame().sort}</p>
      <Kid data={nested().of} />
      <Kid data={same()} />
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <p bf="s2"><!--bf:s0-->date<!--/-->|<!--bf:s1-->date<!--/--></p>
      <i bf-s="test_s3" bf="s1"><!--bf:s0-->date<!--/--></i>
      <i bf-s="test_s4" bf="s1"><!--bf:s0-->date<!--/--></i>
    </div>
  `,
})
