import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-named',
  description: 'Settled named object representation across server readers',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Entry = { n: number; items: { n: number }[] }
const CFG = { entry: { n: 3, items: [{ n: 7 }, { n: 8 }] } }
function Child({ value }: { value: { n: number; items: { n: number }[] } }) {
  return <b>{value.n}</b>
}
export function C() {
  const [entry] = createSignal<Entry>(CFG.entry)
  const first = createMemo(() => entry())
  const second = createMemo(() => first())
  const next = createMemo(() => entry().n + 1)
  return <div>
    <p>{entry().n}</p>
    {entry().n === 3 && <i>yes</i>}
    <p>{first().n}</p>
    <p>{second().n}</p>
    <p>{next()}</p>
    <Child value={second()} />
    <ul>{second().items.map(item => <li key={item.n}>{item.n}</li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s12">
      <p bf="s1"><!--bf:s0-->3<!--/--></p>
      <i bf-c="s2">yes</i>
      <p bf="s4"><!--bf:s3-->3<!--/--></p>
      <p bf="s6"><!--bf:s5-->3<!--/--></p>
      <p bf="s8"><!--bf:s7-->4<!--/--></p>
      <b bf-s="test_s9" bf="s1"><!--bf:s0-->3<!--/--></b>
      <ul bf="s11">
        <li data-key="7"><!--bf:s10-->7<!--/--></li>
        <li data-key="8"><!--bf:s10-->8<!--/--></li>
      </ul>
    </div>
  `,
})
