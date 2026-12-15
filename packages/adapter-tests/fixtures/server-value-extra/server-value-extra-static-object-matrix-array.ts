import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-array',
  description: 'Settled array object representation across server readers',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Entry = { n: number }
const CFG = { items: [{ n: 3 }, { n: 5 }] }
function Child({ value }: { value: Entry[] }) {
  return <b>{value[0].n}</b>
}
export function C() {
  const [items] = createSignal<Entry[]>(CFG.items)
  const first = createMemo(() => items())
  const second = createMemo(() => first())
  const next = createMemo(() => items()[0].n + 1)
  return <div>
    <p>{items()[0].n}</p>
    {items()[0].n === 3 && <i>yes</i>}
    <p>{first()[0].n}</p>
    <p>{second()[0].n}</p>
    <p>{next()}</p>
    <Child value={second()} />
    <ul>{items().map(item => <li key={item.n}>{item.n}</li>)}</ul>
    <ol>{second().map(item => <li key={item.n}>{item.n}</li>)}</ol>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s14">
      <p bf="s1"><!--bf:s0-->3<!--/--></p>
      <i bf-c="s2">yes</i>
      <p bf="s4"><!--bf:s3-->3<!--/--></p>
      <p bf="s6"><!--bf:s5-->3<!--/--></p>
      <p bf="s8"><!--bf:s7-->4<!--/--></p>
      <b bf-s="test_s9" bf="s1"><!--bf:s0-->3<!--/--></b>
      <ul bf="s11">
        <li data-key="3"><!--bf:s10-->3<!--/--></li>
        <li data-key="5"><!--bf:s10-->5<!--/--></li>
      </ul>
      <ol bf="s13">
        <li data-key="3"><!--bf:s12-->3<!--/--></li>
        <li data-key="5"><!--bf:s12-->5<!--/--></li>
      </ol>
    </div>
  `,
})
