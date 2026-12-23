import { createFixture } from '../src/types'

/**
 * A signal seeded `props.x ?? fallback()`, `fallback` a module function, and
 * captured by a callback in a memo with the prop absent: the callback reads
 * the same seed the signal holds, not the absent prop. A `.filter().map()`
 * chain reading the captured length, which every adapter evaluates;
 * go-template builds the captures of a `.map()` projection the same way.
 */
export const fixture = createFixture({
  id: 'signal-seed-fallback-call-captured-by-callback',
  description: 'A callback capturing a signal seeded with a prop and a function-call fallback reads the fallback when the prop is absent',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function fallback() { return ['x', '<b/>'] }
export function Note(props: { v?: string[] }) {
  const [tags] = createSignal(props.v ?? fallback())
  const [rows] = createSignal(['x', 'yyy'])
  const kept = createMemo(() => rows().filter(row => row.length < tags().length).map(row => row + '!').join('|'))
  return <p>{kept()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x!<!--/--></p>
  `,
})
