import { createFixture } from '../src/types'

/**
 * A memo choosing a string by a test over an array literal. The signal it
 * tests is seeded `props.v ?? f()`, `f` returning a markup-looking string; a
 * literal seed reads the same way.
 */
export const fixture = createFixture({
  id: 'memo-ternary-over-array-literal-of-seed',
  description: 'A memo ternary testing an array literal renders the chosen string',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function f() { return '<a/>' }
export function Note(props: { v?: string }) {
  const [a] = createSignal(props.v ?? f())
  const m = createMemo(() => ['<a/>', 'k'].includes(a()) ? 'y' : 'n')
  return <p>{m()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->y<!--/--></p>
  `,
})
