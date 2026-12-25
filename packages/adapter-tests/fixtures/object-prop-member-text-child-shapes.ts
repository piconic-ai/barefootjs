import { createFixture } from '../src/types'

/**
 * A boolean or non-finite number member of an object-typed prop reached
 * through a nested member, an optional object, `||`, `&&`, a ternary, a union
 * type, a destructured name, a local const, a signal, a memo and a loop row.
 * The memo over `??` is read as a test too: its value stays a boolean, not
 * the string its fallback is.
 */
export const fixture = createFixture({
  id: 'object-prop-member-text-child-shapes',
  description: 'A boolean member of an object-typed prop renders nothing, and an infinite one Infinity, however the member is reached',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
interface Inner { on: boolean; max: number }
interface Cfg { on: boolean; off: boolean; mixed: string | boolean; max: number; label: string; inner: Inner; opt?: Inner; rows: Inner[] }
export function ObjectPropMemberTextChildShapes(props: { cfg: Cfg }) {
  const { cfg } = props
  const on = props.cfg.on
  const max = props.cfg.max
  const [flag, setFlag] = createSignal(props.cfg.on)
  const [top, setTop] = createSignal(props.cfg.max)
  const shown = createMemo(() => props.cfg.off ?? 'none')
  const limit = createMemo(() => props.cfg.max ?? 'none')
  return (
    <div onClick={() => { setFlag(false); setTop(1) }}>
      <p>[{props.cfg.inner.on}][{props.cfg.inner.max}][{props.cfg.opt?.on}][{props.cfg.opt?.max}]</p>
      <p>[{props.cfg.on || 'no'}][{props.cfg.off || 'no'}][{props.cfg.on && props.cfg.off}][{props.cfg.max || 'no'}]</p>
      <p>[{props.cfg.on ? props.cfg.off : 'x'}][{props.cfg.on ? props.cfg.max : 'x'}][{props.cfg.mixed}][{props.cfg.label}]</p>
      <p>[{cfg.on}][{cfg.max}][{on}][{max}]</p>
      <p>[{flag()}][{top()}][{shown()}][{limit()}][{shown() ? 'yes' : 'no'}]</p>
      <ul>{props.cfg.rows.map((row, i) => <li key={i}>[{row.on}][{row.max}]</li>)}</ul>
    </div>
  )
}
`,
  props: {
    cfg: {
      on: true,
      off: false,
      mixed: false,
      max: -Infinity,
      label: '<b>',
      inner: { on: false, max: Infinity },
      rows: [{ on: true, max: Infinity }, { on: false, max: 2 }],
    },
  },
  expectedHtml: `
    <div bf-s="test" bf="s33">
      <p bf="s4">[<!--bf:s0--><!--/-->][<!--bf:s1-->Infinity<!--/-->][<!--bf:s2--><!--/-->][<!--bf:s3--><!--/-->]</p>
      <p bf="s10">[<!--bf:s5--><!--/-->][<!--bf:s6-->no<!--/-->][<!--bf-cond-start:s7--><!--bf:s8--><!--/--><!--bf-cond-end:s7-->][<!--bf:s9-->-Infinity<!--/-->]</p>
      <p bf="s17">[<!--bf-cond-start:s11--><!--bf:s12--><!--/--><!--bf-cond-end:s11-->][<!--bf-cond-start:s13--><!--bf:s14-->-Infinity<!--/--><!--bf-cond-end:s13-->][<!--bf:s15--><!--/-->][<!--bf:s16-->&lt;b&gt;<!--/-->]</p>
      <p bf="s22">[<!--bf:s18--><!--/-->][<!--bf:s19-->-Infinity<!--/-->][<!--bf:s20--><!--/-->][<!--bf:s21-->-Infinity<!--/-->]</p>
      <p bf="s28">[<!--bf:s23--><!--/-->][<!--bf:s24-->-Infinity<!--/-->][<!--bf:s25--><!--/-->][<!--bf:s26-->-Infinity<!--/-->][<!--bf-cond-start:s27-->no<!--bf-cond-end:s27-->]</p>
      <ul bf="s32">
        <li bf="s31" data-key="0">[<!--bf:s29--><!--/-->][<!--bf:s30-->Infinity<!--/-->]</li>
        <li bf="s31" data-key="1">[<!--bf:s29--><!--/-->][<!--bf:s30-->2<!--/-->]</li>
      </ul>
    </div>
  `,
})
