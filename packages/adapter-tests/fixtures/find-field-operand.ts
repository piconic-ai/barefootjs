import { createFixture } from '../src/types'

/**
 * `find(…)?.field` used as an operand: a `??` / `||` fallback, concatenation,
 * a method receiver, `!`, a ternary branch and an array element, for a found
 * element and a missing one.
 */
export const fixture = createFixture({
  id: 'find-field-operand',
  description: 'A field of a find() / findLast() result used inside a larger expression',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function FindFieldOperand() {
  const [items] = createSignal([{ id: 1, title: 'a', done: false, n: 2 }, { id: 2, title: 'bye', done: true, n: 0 }])
  const [on] = createSignal(true)
  return (
    <ul>
      <li>{items().find(t => t.done)?.title ?? '-'}</li>
      <li title={items().find(t => t.id === 9)?.title ?? '-'}>{items().find(t => t.id === 9)?.title || 'none'}</li>
      <li>{'Hi ' + items().find(t => t.done)?.title}</li>
      <li>{items().find(t => t.done)?.title?.toUpperCase()}</li>
      <li data-open={!items().findLast(t => t.done)?.title}>{(items().find(t => t.done)?.n ?? 7) + 1}</li>
      <li title={on() ? items().find(t => t.done)?.title : 'x'}>{[items().find(t => t.done)?.title, 'z'].join(' ')}</li>
    </ul>
  )
}
`,
  expectedHtml: `
    <ul bf-s="test">
      <li bf="s1"><!--bf:s0-->bye<!--/--></li>
      <li bf="s3" title="-"><!--bf:s2-->none<!--/--></li>
      <li bf="s5"><!--bf:s4-->Hi bye<!--/--></li>
      <li bf="s7"><!--bf:s6-->BYE<!--/--></li>
      <li bf="s9" data-open="false"><!--bf:s8-->1<!--/--></li>
      <li bf="s11" title="bye"><!--bf:s10-->bye z<!--/--></li>
    </ul>
  `,
})
