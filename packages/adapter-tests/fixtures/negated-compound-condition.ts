import { createFixture } from '../src/types'

/**
 * JS `!(x)` negates the whole of a compound operand. In a template language
 * whose `!` / `not` binds tighter than comparisons or `&&` / `||`, an
 * ungrouped emit negates only the left operand. Every value here makes the
 * two readings differ.
 */
export const fixture = createFixture({
  id: 'negated-compound-condition',
  description: 'Negating a comparison, logical or conditional expression negates the whole expression',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'

type Row = { name: string; size: number; on: boolean }

export function NegatedCompound(props: {
  a: string
  b: string
  one: number
  two: number
  yes: boolean
  no: boolean
  rows: Row[]
}) {
  const [a] = createSignal(props.a)
  const [b] = createSignal(props.b)
  const [one] = createSignal(props.one)
  const [two] = createSignal(props.two)
  const [yes] = createSignal(props.yes)
  const [no] = createSignal(props.no)
  const [rows] = createSignal(props.rows)
  const differs = createMemo(() => !(a() === b()))
  return (
    <div>
      <p>{!(a() === b()) ? 'eq: T' : 'eq: F'}</p>
      <p>{!(one() === two()) ? 'num: T' : 'num: F'}</p>
      <p>{!(a() !== b()) ? 'ne: T' : 'ne: F'}</p>
      <p>{!(one() > two()) ? 'gt: T' : 'gt: F'}</p>
      <p>{!(one() <= two()) ? 'le: T' : 'le: F'}</p>
      <p>{!(yes() && no()) ? 'and: T' : 'and: F'}</p>
      <p>{!(no() || yes()) ? 'or: T' : 'or: F'}</p>
      <p>{!(one() === two() || yes()) ? 'mixed: T' : 'mixed: F'}</p>
      <p>{!(yes() ? no() : no()) ? 'cond: T' : 'cond: F'}</p>
      <p>{!!(a() === b()) ? 'double: T' : 'double: F'}</p>
      <p>{!(props.a === props.b) ? 'props: T' : 'props: F'}</p>
      <p>{!(a() === b()) && <span>and jsx</span>}</p>
      <p data-eq={!(a() === b())} data-and={!(yes() && no())}>attributes</p>
      <p>{differs() ? 'memo: T' : 'memo: F'}</p>
      <p>{rows().filter(r => !(r.size > 1)).length} small rows</p>
      <p>{rows().filter(r => !(r.on && r.size > 1)).length} other rows</p>
      <ul>
        {rows().map(r => (
          <li key={r.name}>{!(r.name === a()) ? 'other' : 'same'} {!(r.on || r.size > 1) ? 'idle' : 'busy'}</li>
        ))}
      </ul>
    </div>
  )
}
`,
  props: {
    a: 'x',
    b: 'y',
    one: 1,
    two: 2,
    yes: true,
    no: false,
    rows: [{ name: 'x', size: 1, on: false }, { name: 'y', size: 2, on: true }],
  },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf-cond-start:s0-->eq: T<!--bf-cond-end:s0--></p>
      <p bf="s3"><!--bf-cond-start:s2-->num: T<!--bf-cond-end:s2--></p>
      <p bf="s5"><!--bf-cond-start:s4-->ne: F<!--bf-cond-end:s4--></p>
      <p bf="s7"><!--bf-cond-start:s6-->gt: T<!--bf-cond-end:s6--></p>
      <p bf="s9"><!--bf-cond-start:s8-->le: F<!--bf-cond-end:s8--></p>
      <p bf="s11"><!--bf-cond-start:s10-->and: T<!--bf-cond-end:s10--></p>
      <p bf="s13"><!--bf-cond-start:s12-->or: F<!--bf-cond-end:s12--></p>
      <p bf="s15"><!--bf-cond-start:s14-->mixed: F<!--bf-cond-end:s14--></p>
      <p bf="s17"><!--bf-cond-start:s16-->cond: T<!--bf-cond-end:s16--></p>
      <p bf="s19"><!--bf-cond-start:s18-->double: F<!--bf-cond-end:s18--></p>
      <p bf="s21"><!--bf-cond-start:s20-->props: T<!--bf-cond-end:s20--></p>
      <p bf="s23"><span bf-c="s22">and jsx</span></p>
      <p bf="s24" data-and="true" data-eq="true">attributes</p>
      <p bf="s26"><!--bf-cond-start:s25-->memo: T<!--bf-cond-end:s25--></p>
      <p bf="s28"><!--bf:s27-->1<!--/--> small rows</p>
      <p bf="s30"><!--bf:s29-->1<!--/--> other rows</p>
      <ul bf="s34">
        <li bf="s33" data-key="x"><!--bf-cond-start:s31-->same<!--bf-cond-end:s31--><!--bf-cond-start:s32-->idle<!--bf-cond-end:s32--></li>
        <li bf="s33" data-key="y"><!--bf-cond-start:s31-->other<!--bf-cond-end:s31--><!--bf-cond-start:s32-->busy<!--bf-cond-end:s32--></li>
      </ul>
    </div>
  `,
})
