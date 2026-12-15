import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-object-with-array-of-objects',
  description: 'An object member yielding object rows, including through member and identity memos',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Item = { n: number }
const CFG = { entry: { title: 'hello', items: [{ n: 3 }, { n: 4 }] } }
function Child({ value }: { value: Item[] }) {
  return <b>{value[0].n}</b>
}
export function C() {
  const [entry] = createSignal(CFG.entry)
  const first = createMemo(() => entry())
  const second = createMemo(() => first())
  const items = createMemo(() => second().items)
  const sameItems = createMemo(() => items())
  const next = createMemo(() => sameItems()[0].n + 1)
  return <div>
    <p>{entry().title}:{entry().items.length}:{entry().items[0].n}</p>
    {first().items[1].n === 4 && <i>yes</i>}
    <p>{second().items[0].n}:{sameItems()[1].n}:{next()}</p>
    <Child value={sameItems()} />
    <Child value={entry().items} />
    <ul>{entry().items.map(r => <li key={r.n}>{r.n}</li>)}</ul>
    <ol>{sameItems().map(r => <li key={r.n}>{r.n}</li>)}</ol>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s15">
      <p bf="s3"><!--bf:s0-->hello<!--/-->:<!--bf:s1-->2<!--/-->:<!--bf:s2-->3<!--/--></p>
      <i bf-c="s4">yes</i>
      <p bf="s8"><!--bf:s5-->3<!--/-->:<!--bf:s6-->4<!--/-->:<!--bf:s7-->4<!--/--></p>
      <b bf-s="test_s9" bf="s1"><!--bf:s0-->3<!--/--></b>
      <b bf-s="test_s10" bf="s1"><!--bf:s0-->3<!--/--></b>
      <ul bf="s12">
        <li data-key="3"><!--bf:s11-->3<!--/--></li>
        <li data-key="4"><!--bf:s11-->4<!--/--></li>
      </ul>
      <ol bf="s14">
        <li data-key="3"><!--bf:s13-->3<!--/--></li>
        <li data-key="4"><!--bf:s13-->4<!--/--></li>
      </ol>
    </div>
  `,
})
