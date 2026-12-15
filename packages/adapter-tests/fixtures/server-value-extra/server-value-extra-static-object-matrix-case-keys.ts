import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-case-keys',
  description: 'Settled source-keyed object reads distinguish case across render positions',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const CFG = {
  both: { Label: 'Both upper', label: 'Both lower', ID: 'B', id: 'b' },
  upper: { Label: 'Upper only', ID: 'U' },
  lower: { label: 'Lower only', id: 'l' },
  nested: { inner: { Label: 'Nested upper', ID: 'N' } },
  rows: [
    { Label: 'Row upper', label: 'Row lower', ID: 'R', id: 'r', children: [{ Label: 'Child upper', ID: 'C' }] },
    { Label: 'Row upper only', ID: 'S', children: [{ label: 'Child lower', id: 'c' }] },
    { label: 'Row lower only', id: 't', children: [] },
  ],
}
function Child({ value }: { value: string }) {
  return <b>{value}</b>
}
export function C() {
  const [both] = createSignal<{ Label?: string; label?: string; ID?: string; id?: string }>(CFG.both)
  const [upper] = createSignal<{ Label: string; label?: string; ID: string; id?: string }>(CFG.upper)
  const [lower] = createSignal<{ Label?: string; label?: string; ID?: string; id?: string }>(CFG.lower)
  const [nested] = createSignal(CFG.nested)
  const [rows] = createSignal(CFG.rows)
  const same = createMemo(() => upper())
  const inner = createMemo(() => nested().inner)
  const shown = createMemo(() => same().label ?? 'missing')
  const nestedShown = createMemo(() => inner()?.id ?? 'missing')
  return <div>
    <p>{both().Label}:{both().label}:{both().ID}:{both().id}</p>
    <p>{upper().Label}:{upper().label}:{upper().label ?? 'missing'}:{upper()?.id ?? 'missing'}</p>
    <p>{lower().Label ?? 'missing'}:{lower()?.label}:{lower()?.ID ?? 'missing'}:{lower().id}</p>
    <p>{nested().inner.Label}:{nested().inner?.label ?? 'missing'}:{nested().inner.ID}:{nested().inner?.id ?? 'missing'}</p>
    {both().label && upper().Label && lower().label && <i>present</i>}
    {upper().label || upper()?.id || lower().Label || lower()?.ID || nested().inner?.label ? <i>unexpected</i> : <i>absent</i>}
    {upper().label === undefined && upper().label !== null && <i>undefined</i>}
    <p>{same().Label}:{same().label ?? 'missing'}:{shown()}:{nestedShown()}</p>
    <p>{both().label?.length ?? 0}:{upper().label?.length ?? 0}:{rows().length}</p>
    <Child value={both().label ?? 'missing'} />
    <Child value={upper().label ?? 'missing'} />
    <Child value={lower().Label ?? 'missing'} />
    <Child value={nested().inner?.id ?? 'missing'} />
    <ul>{rows().map(row => <li key={row.id ?? row.ID}>
      {row.Label ?? 'missing'}:{row?.label ?? 'missing'}:{row.ID ?? 'missing'}:{row.id ?? 'missing'}
      <ul>{row.children.map(child => <li key={child.id ?? child.ID}>{child.Label ?? 'missing'}:{child.label ?? 'missing'}</li>)}</ul>
    </li>)}</ul>
    <ol>{rows().map(({ ID, id, Label, label }) => <li key={id ?? ID}>{Label ?? 'missing'}:{label ?? 'missing'}:{ID ?? 'missing'}:{id ?? 'missing'}</li>)}</ol>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s49">
      <p bf="s4"><!--bf:s0-->Both upper<!--/-->:<!--bf:s1-->Both lower<!--/-->:<!--bf:s2-->B<!--/-->:<!--bf:s3-->b<!--/--></p>
      <p bf="s9"><!--bf:s5-->Upper only<!--/-->:<!--bf:s6--><!--/-->:<!--bf:s7-->missing<!--/-->:<!--bf:s8-->missing<!--/--></p>
      <p bf="s14"><!--bf:s10-->missing<!--/-->:<!--bf:s11-->Lower only<!--/-->:<!--bf:s12-->missing<!--/-->:<!--bf:s13-->l<!--/--></p>
      <p bf="s19"><!--bf:s15-->Nested upper<!--/-->:<!--bf:s16-->missing<!--/-->:<!--bf:s17-->N<!--/-->:<!--bf:s18-->missing<!--/--></p>
      <i bf-c="s20">present</i>
      <i bf-c="s21">absent</i>
      <i bf-c="s22">undefined</i>
      <p bf="s27"><!--bf:s23-->Upper only<!--/-->:<!--bf:s24-->missing<!--/-->:<!--bf:s25-->missing<!--/-->:<!--bf:s26-->missing<!--/--></p>
      <p bf="s31"><!--bf:s28-->10<!--/-->:<!--bf:s29-->0<!--/-->:<!--bf:s30-->3<!--/--></p>
      <b bf-s="test_s32" bf="s1"><!--bf:s0-->Both lower<!--/--></b>
      <b bf-s="test_s33" bf="s1"><!--bf:s0-->missing<!--/--></b>
      <b bf-s="test_s34" bf="s1"><!--bf:s0-->missing<!--/--></b>
      <b bf-s="test_s35" bf="s1"><!--bf:s0-->missing<!--/--></b>
      <ul bf="s43">
        <li data-key="r"><!--bf:s36-->Row upper<!--/-->:<!--bf:s37-->Row lower<!--/-->:<!--bf:s38-->R<!--/-->:<!--bf:s39-->r<!--/--><ul bf="s42"><li data-key-1="C"><!--bf:s40-->Child upper<!--/-->:<!--bf:s41-->missing<!--/--></li></ul></li>
        <li data-key="S"><!--bf:s36-->Row upper only<!--/-->:<!--bf:s37-->missing<!--/-->:<!--bf:s38-->S<!--/-->:<!--bf:s39-->missing<!--/--><ul bf="s42"><li data-key-1="c"><!--bf:s40-->missing<!--/-->:<!--bf:s41-->Child lower<!--/--></li></ul></li>
        <li data-key="t"><!--bf:s36-->missing<!--/-->:<!--bf:s37-->Row lower only<!--/-->:<!--bf:s38-->missing<!--/-->:<!--bf:s39-->t<!--/--><ul bf="s42"></ul></li>
      </ul>
      <ol bf="s48">
        <li data-key="r"><!--bf:s44-->Row upper<!--/-->:<!--bf:s45-->Row lower<!--/-->:<!--bf:s46-->R<!--/-->:<!--bf:s47-->r<!--/--></li>
        <li data-key="S"><!--bf:s44-->Row upper only<!--/-->:<!--bf:s45-->missing<!--/-->:<!--bf:s46-->S<!--/-->:<!--bf:s47-->missing<!--/--></li>
        <li data-key="t"><!--bf:s44-->missing<!--/-->:<!--bf:s45-->Row lower only<!--/-->:<!--bf:s46-->missing<!--/-->:<!--bf:s47-->t<!--/--></li>
      </ol>
    </div>
  `,
})
