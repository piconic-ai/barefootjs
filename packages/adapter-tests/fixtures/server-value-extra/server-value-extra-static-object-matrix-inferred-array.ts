import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-inferred-array',
  description: 'Inferred object rows through direct reads and two generations of identity memos',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { n: number }
const CFG = { rows: [{ n: 3 }, { n: 4 }] }
function Child({ value }: { value: Row[] }) {
  return <b>{value[1].n}</b>
}
export function C() {
  const [rows] = createSignal(CFG.rows)
  const first = createMemo(() => rows())
  const second = createMemo(() => first())
  const next = createMemo(() => second()[0].n + 1)
  return <div>
    <p>{rows().length}:{rows()[0].n}</p>
    {rows()[1].n === 4 && <i>yes</i>}
    <p>{first()[0].n}:{second()[1].n}:{next()}</p>
    <Child value={second()} />
    <ul>{rows().map(r => <li key={r.n}>{r.n}</li>)}</ul>
    <ol>{first().map(r => <li key={r.n}>{r.n}</li>)}</ol>
    <ul>{second().map((r, i) => <li key={r.n}>{i}:{r.n}</li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s16">
      <p bf="s2"><!--bf:s0-->2<!--/-->:<!--bf:s1-->3<!--/--></p>
      <i bf-c="s3">yes</i>
      <p bf="s7"><!--bf:s4-->3<!--/-->:<!--bf:s5-->4<!--/-->:<!--bf:s6-->4<!--/--></p>
      <b bf-s="test_s8" bf="s1"><!--bf:s0-->4<!--/--></b>
      <ul bf="s10">
        <li data-key="3"><!--bf:s9-->3<!--/--></li>
        <li data-key="4"><!--bf:s9-->4<!--/--></li>
      </ul>
      <ol bf="s12">
        <li data-key="3"><!--bf:s11-->3<!--/--></li>
        <li data-key="4"><!--bf:s11-->4<!--/--></li>
      </ol>
      <ul bf="s15">
        <li data-key="3"><!--bf:s13-->0<!--/-->:<!--bf:s14-->3<!--/--></li>
        <li data-key="4"><!--bf:s13-->1<!--/-->:<!--bf:s14-->4<!--/--></li>
      </ul>
    </div>
  `,
})
