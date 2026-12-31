import { createFixture } from '../src/types'

/**
 * A found element of an input is read in place of the const's name, wherever
 * the markup reads it: a member as text, a condition, a miss, a signal receiver
 * and `findLast()`.
 */
export const fixture = createFixture({
  id: 'component-const-found-element-reads',
  description: 'Component consts holding a found element render their reads',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ComponentConstFoundElementReads(props: { rows: { name: string; on: boolean }[]; xs: string[] }) {
  const [picked] = createSignal(['m', 'n'])
  const hit = props.rows.find(r => r.on)
  const last = props.xs.findLast(s => s !== '')
  const miss = props.xs.find(s => s === 'z')
  const chosen = picked().find(s => s !== 'm')
  return (
    <div>
      <p>{hit?.name}</p>
      <p>{last}</p>
      <p>{chosen}</p>
      <p>{miss ?? 'none'}</p>
      <p>{miss && <b>y</b>}</p>
    </div>
  )
}
`,
  props: { rows: [{ name: 'a', on: false }, { name: 'b', on: true }], xs: ['c', 'd'] },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->b<!--/--></p>
      <p bf="s3"><!--bf:s2-->d<!--/--></p>
      <p bf="s5"><!--bf:s4-->n<!--/--></p>
      <p bf="s7"><!--bf:s6-->none<!--/--></p>
      <p bf="s9"><!--bf-cond-start:s8--><!--bf-cond-end:s8--></p>
    </div>
  `,
})
