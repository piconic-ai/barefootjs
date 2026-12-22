import { createFixture } from '../src/types'

/**
 * A memo returning an object literal built from a signal, read by member in
 * text. The signal is seeded `props.v ?? f()`, `f` returning a markup-looking
 * string; a literal seed reads the same way.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-member-read-of-seed',
  description: 'A member read off a memo that returns an object literal renders the member',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function f() { return '<a/>' }
export function Note(props: { v?: string }) {
  const [a] = createSignal(props.v ?? f())
  const m = createMemo(() => ({ n: a() }))
  return <p>{m().n}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->&lt;a/&gt;<!--/--></p>
  `,
})
