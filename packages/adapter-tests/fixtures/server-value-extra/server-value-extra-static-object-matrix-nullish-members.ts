import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-nullish-members',
  description: 'Null, undefined, empty string, zero and false remain distinct in settled members',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { n: number }
const CFG = { entry: { label: 'values', nested: { nil: null, missing: undefined, empty: '', zero: 0, no: false }, rows: [{ n: 3 }] } }
function Child({ value }: { value: Row[] }) {
  return <b>{value[0].n}</b>
}
export function C() {
  const [entry] = createSignal(CFG.entry)
  const first = createMemo(() => entry())
  const second = createMemo(() => first())
  const nested = createMemo(() => second().nested)
  const sameNested = createMemo(() => nested())
  const rows = createMemo(() => second().rows)
  const next = createMemo(() => sameNested().zero + 1)
  return <div>
    <p>{entry().label}:{entry().nested.nil}:{entry().nested.missing}:{entry().nested.empty}:{entry().nested.zero}:{entry().nested.no}</p>
    {!first().nested.nil && !first().nested.missing && !first().nested.empty && !first().nested.zero && !first().nested.no && <i>yes</i>}
    {second().nested.no === false && <i>false</i>}
    <p>{sameNested().nil}:{sameNested().missing}:{sameNested().empty.length}:{sameNested().zero}:{sameNested().no}:{next()}</p>
    <p>{second().rows.length}</p>
    <Child value={rows()} />
    <ul>{rows().map(r => <li key={r.n}>{r.n}</li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s21">
      <p bf="s6"><!--bf:s0-->values<!--/-->:<!--bf:s1--><!--/-->:<!--bf:s2--><!--/-->:<!--bf:s3--><!--/-->:<!--bf:s4-->0<!--/-->:<!--bf:s5--><!--/--></p>
      <i bf-c="s7">yes</i>
      <i bf-c="s8">false</i>
      <p bf="s15"><!--bf:s9--><!--/-->:<!--bf:s10--><!--/-->:<!--bf:s11-->0<!--/-->:<!--bf:s12-->0<!--/-->:<!--bf:s13--><!--/-->:<!--bf:s14-->1<!--/--></p>
      <p bf="s17"><!--bf:s16-->1<!--/--></p>
      <b bf-s="test_s18" bf="s1"><!--bf:s0-->3<!--/--></b>
      <ul bf="s20"><li data-key="3"><!--bf:s19-->3<!--/--></li></ul>
    </div>
  `,
})
