import { createFixture } from '../src/types'

/**
 * Markup reads, without calling it, a local function named like a typed
 * prop the body never binds: JS renders nothing for a function, so a
 * supplied colliding prop (`{ value: 9 }`) still renders an empty slot.
 */
export const fixture = createFixture({
  id: 'markup-local-function-read-named-like-prop',
  description: 'A local function renders empty as text, and its call and same-named loop rows render their own values',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function MarkupLocalFunctionReadNamedLikeProp(props: { value?: number; rows: number[] }) {
  function value() {
    return 1
  }
  const [n] = createSignal(0)
  return <p>{value}|{n()}|{value()}|<span>{props.rows.map(value => <b key={value}>{value}</b>)}</span></p>
}
`,
  props: { value: 9, rows: [2, 3] },
  dataPoints: [
    { name: 'same-name-prop-supplied', props: { value: 10, rows: [2, 3] } },
    { name: 'same-name-prop-omitted', props: { rows: [2, 3] } },
    { name: 'call-and-row-shadow-with-zero', props: { value: 0, rows: [0, 7] } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s6"><!--bf:s0--><!--/-->|<!--bf:s1-->0<!--/-->|<!--bf:s2-->1<!--/-->|<span bf="s5"><b bf="s4" data-key="2"><!--bf:s3-->2<!--/--></b><b bf="s4" data-key="3"><!--bf:s3-->3<!--/--></b></span></p>
  `,
})
