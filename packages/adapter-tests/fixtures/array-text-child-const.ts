import { createFixture } from '../src/types'

/**
 * A const holding an array, read as a text child: module and component
 * scope, a literal no template binds, one built from another const or a
 * prop, a member of an object const, an element of a nested one, a method
 * over one, a component const named like a module one, and one read inside a
 * loop row. A row parameter of the same name
 * reads the row.
 */
export const fixture = createFixture({
  id: 'array-text-child-const',
  description: 'An array const in child position renders its items one after another',
  source: `
'use client'
const TAGS = ['a', '<b>']
const MIXED = ['a', 1.5, true, null, ['n', ['m']]]
const HEAD = 'h'
const BUILT = [HEAD, 'b']
const GRID = [['a'], ['b', 'c']]
const PLAIN = 'module'
const META = { tags: ['x', 'y'] }
export function ArrayTextChildConst(props: { label: string; on: boolean; ids: string[]; own?: string[] }) {
  const local = ['p', 'q']
  const computed = [props.label, 'z']
  const alias = props.ids
  const PLAIN = props.ids.slice(1)
  return (
    <div>
      <p>{TAGS}</p>
      <p>{MIXED}</p>
      <p>{BUILT}</p>
      <p>{GRID[1]}</p>
      <p>{META.tags}</p>
      <p>{local}</p>
      <p>{computed}</p>
      <p>{alias}</p>
      <p>{PLAIN}</p>
      <p>{props.on ? TAGS : 'off'}</p>
      <p>{props.own ?? TAGS}</p>
      <p>{TAGS.slice(1)}</p>
      <ul>{props.ids.map(id => <li key={id}>{TAGS}</li>)}</ul>
      <ul>{props.ids.map(TAGS => <li key={TAGS}>{TAGS}</li>)}</ul>
    </div>
  )
}
`,
  props: { label: 'l', on: true, ids: ['1', '2'] },
  expectedHtml: `
    <div bf-s="test">
      <p>a&lt;b&gt;</p>
      <p>a1.5nm</p>
      <p>hb</p>
      <p>bc</p>
      <p>xy</p>
      <p>pq</p>
      <p bf="s1"><!--bf:s0-->lz<!--/--></p>
      <p bf="s3"><!--bf:s2-->12<!--/--></p>
      <p bf="s5"><!--bf:s4-->2<!--/--></p>
      <p bf="s7"><!--bf-cond-start:s6-->a&lt;b&gt;<!--bf-cond-end:s6--></p>
      <p bf="s9"><!--bf:s8-->a&lt;b&gt;<!--/--></p>
      <p><!--bf:s10-->&lt;b&gt;<!--/--></p>
      <ul bf="s11">
        <li data-key="1">a&lt;b&gt;</li>
        <li data-key="2">a&lt;b&gt;</li>
      </ul>
      <ul bf="s13">
        <li data-key="1"><!--bf:s12-->1<!--/--></li>
        <li data-key="2"><!--bf:s12-->2<!--/--></li>
      </ul>
    </div>
  `,
})
