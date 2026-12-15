import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-nested-objects',
  description: 'Nested records through text, conditions, lengths, memo reads and a typed child',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Leaf = { c: string; rows: { n: number }[] }
const CFG = { entry: { label: 'root', a: { tag: 'middle', b: { c: 'abc', rows: [{ n: 3 }, { n: 4 }] } } } }
function Child({ value }: { value: Leaf }) {
  return <b>{value.c}</b>
}
export function C() {
  const [entry] = createSignal(CFG.entry)
  const first = createMemo(() => entry())
  const second = createMemo(() => first())
  const middle = createMemo(() => second().a)
  const sameMiddle = createMemo(() => middle())
  const leaf = createMemo(() => sameMiddle().b)
  const sameLeaf = createMemo(() => leaf())
  const next = createMemo(() => sameLeaf().rows[0].n + 1)
  return <div>
    <p>{entry().label}:{entry().a.tag}:{entry().a.b.c}:{entry().a.b.c.length}:{entry().a.b.rows[0].n}</p>
    {first().a.b.c === 'abc' && <i>yes</i>}
    <p>{second().a.b.c}:{sameMiddle().b.c}:{sameLeaf().c}:{next()}</p>
    <Child value={sameLeaf()} />
    <ul>{sameLeaf().rows.map(r => <li key={r.n}>{r.n}</li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s15">
      <p bf="s5"><!--bf:s0-->root<!--/-->:<!--bf:s1-->middle<!--/-->:<!--bf:s2-->abc<!--/-->:<!--bf:s3-->3<!--/-->:<!--bf:s4-->3<!--/--></p>
      <i bf-c="s6">yes</i>
      <p bf="s11"><!--bf:s7-->abc<!--/-->:<!--bf:s8-->abc<!--/-->:<!--bf:s9-->abc<!--/-->:<!--bf:s10-->4<!--/--></p>
      <b bf-s="test_s12" bf="s1"><!--bf:s0-->abc<!--/--></b>
      <ul bf="s14">
        <li data-key="3"><!--bf:s13-->3<!--/--></li>
        <li data-key="4"><!--bf:s13-->4<!--/--></li>
      </ul>
    </div>
  `,
})
