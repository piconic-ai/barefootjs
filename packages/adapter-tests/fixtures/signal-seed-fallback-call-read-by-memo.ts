import { createFixture } from '../src/types'

/**
 * A signal seeded `props.x ?? fallback()`, `fallback` a module function, and
 * read through a memo with the prop absent: the memo computes from the same
 * seed the signal holds, not from the absent prop. Covers a function
 * returning a markup-looking string, a plain string, a number and an array,
 * and the whole seed behind a component function (`createSignal(pick())`).
 */
export const fixture = createFixture({
  id: 'signal-seed-fallback-call-read-by-memo',
  description: 'A memo over a signal seeded with a prop and a function-call fallback computes from the fallback when the prop is absent',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function markup() { return '<a/>' }
function plain() { return 'x' }
function three() { return 3 }
function tags() { return ['<b/>', 'y'] }
export function Note(props: { v?: string; w?: string; n?: number; l?: string[]; u?: string }) {
  const [first] = createSignal(props.v ?? markup())
  const [second] = createSignal(props.w ?? plain())
  const [count] = createSignal(props.n ?? three())
  const [list] = createSignal(props.l ?? tags())
  const pick = () => props.u ?? plain()
  const [picked] = createSignal(pick())
  const joined = createMemo(() => first() + '|' + second())
  const next = createMemo(() => count() + 1)
  const listed = createMemo(() => list().join(','))
  const shouted = createMemo(() => picked().toUpperCase())
  return <div><b>{joined()}</b><i>{next()}</i><em>{listed()}</em><u>{shouted()}</u></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <b bf="s1"><!--bf:s0-->&lt;a/&gt;|x<!--/--></b>
      <i bf="s3"><!--bf:s2-->4<!--/--></i>
      <em bf="s5"><!--bf:s4-->&lt;b/&gt;,y<!--/--></em>
      <u bf="s7"><!--bf:s6-->X<!--/--></u>
    </div>
  `,
})
