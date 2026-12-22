import { createFixture } from '../src/types'

/**
 * Sibling shapes of `component-const-mapped-join-read`: other callback
 * methods, an array and an object literal wrapping the result, and the text
 * and signal seed read sites. The attribute and child prop read sites are
 * `component-const-callback-method-attribute` and `-child-prop`.
 */
export const fixture = createFixture({
  id: 'component-const-callback-method-positions',
  description: 'A component const running a callback array method renders in text and through a signal seed (#4159)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ComponentConstCallbackMethodPositions(props: { b?: string[] }) {
  const { b = ['x', 'y'] } = props
  const joined = b.map(s => s).join('')
  const found = b.find(s => s === 'y')
  const index = b.findIndex(s => s === 'y')
  const last = b.findLast(s => s !== 'y')
  const folded = b.reduce((acc, s) => acc + s, '')
  const kept = b.filter(s => s === 'y').join('')
  const block = b.map(s => { return s }).join('')
  const any = b.some(s => s === 'y')
  const wrapped = [b.map(s => s).join('-')]
  const record = { all: b.map(s => s).join('+') }
  const [seeded] = createSignal(joined)
  return (
    <div>
      <p>{joined}</p>
      <p>{found}</p>
      <p>{index}</p>
      <p>{last}</p>
      <p>{folded}</p>
      <p>{kept}</p>
      <p>{block}</p>
      <p>{any ? 'some' : 'none'}</p>
      <p>{wrapped[0]}</p>
      <p>{record.all}</p>
      <p>{seeded()}</p>
    </div>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->xy<!--/--></p>
      <p bf="s3"><!--bf:s2-->y<!--/--></p>
      <p bf="s5"><!--bf:s4-->1<!--/--></p>
      <p bf="s7"><!--bf:s6-->x<!--/--></p>
      <p bf="s9"><!--bf:s8-->xy<!--/--></p>
      <p bf="s11"><!--bf:s10-->y<!--/--></p>
      <p bf="s13"><!--bf:s12-->xy<!--/--></p>
      <p bf="s15"><!--bf-cond-start:s14-->some<!--bf-cond-end:s14--></p>
      <p bf="s17"><!--bf:s16-->x-y<!--/--></p>
      <p bf="s19"><!--bf:s18-->x+y<!--/--></p>
      <p bf="s21"><!--bf:s20-->xy<!--/--></p>
    </div>
  `,
  dataPoints: [
    { name: 'b-present', props: { b: ['p', 'y', 'q'] } },
    { name: 'b-empty', props: { b: [] } },
  ],
})
