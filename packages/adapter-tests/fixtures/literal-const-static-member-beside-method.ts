import { createFixture } from '../src/types'

/**
 * The entries of a literal const object that a template can compute, beside
 * ones it cannot (`literal-const-method-shorthand-text`,
 * `component-const-callback-unreadable-read`): scalars of every kind, an
 * entry a later computed key or spread overrides, and an entry reading a
 * signal or a prop.
 */
export const fixture = createFixture({
  id: 'literal-const-static-member-beside-method',
  description: 'An entry beside a shorthand method or an unreadable callback renders its value (#4159)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function LiteralConstStaticMemberBesideMethod(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const [count] = createSignal(2)
  const KEY = 'late'
  const BASE = { base: 'from-base' }
  const api = {
    label: 'l', on: true, off: false, none: null, late: 'first', over: 'first',
    ...BASE, [KEY]: 'computed', ...{ over: 'spread' }, count() { return b.length },
  }
  const record = { first: b.map(([c]) => c).join(''), label: 'r', on: true, n: count(), size: b.length }
  return (
    <p>
      <b>{api.label}</b><b>{api.on ? 'on' : 'no'}</b><b>{api.off ? 'on' : 'no'}</b><b>{api.none ?? 'nul'}</b>
      <b>{api.base}</b><b>{api.late}</b><b>{api.over}</b>
      <i>{record.label}</i><i>{record.on ? 'on' : 'no'}</i><i>{record.n}</i><i>{record.size}</i>
    </p>
  )
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test">
      <b bf="s1"><!--bf:s0-->l<!--/--></b>
      <b bf="s3"><!--bf-cond-start:s2-->on<!--bf-cond-end:s2--></b>
      <b bf="s5"><!--bf-cond-start:s4-->no<!--bf-cond-end:s4--></b>
      <b bf="s7"><!--bf:s6-->nul<!--/--></b>
      <b bf="s9"><!--bf:s8-->from-base<!--/--></b>
      <b bf="s11"><!--bf:s10-->computed<!--/--></b>
      <b bf="s13"><!--bf:s12-->spread<!--/--></b>
      <i bf="s15"><!--bf:s14-->r<!--/--></i>
      <i bf="s17"><!--bf-cond-start:s16-->on<!--bf-cond-end:s16--></i>
      <i bf="s19"><!--bf:s18-->2<!--/--></i>
      <i bf="s21"><!--bf:s20-->1<!--/--></i>
    </p>
  `,
})
