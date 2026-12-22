import { createFixture } from '../src/types'

/**
 * Sibling positions of #4031: the call of a module function returning a
 * markup-looking string seeds a signal and a memo with that string.
 */
export const fixture = createFixture({
  id: 'module-call-markup-string-seed',
  description: 'A signal seed and a memo calling a function that returns a markup-looking string render it escaped',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function fallback() { return '<s>missing</s>' }
export function Note() {
  const [value] = createSignal(fallback())
  const computed = createMemo(() => fallback())
  return <div><b>{value()}</b><i>{computed()}</i></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <b bf="s1"><!--bf:s0-->&lt;s&gt;missing&lt;/s&gt;<!--/--></b>
      <i bf="s3"><!--bf:s2-->&lt;s&gt;missing&lt;/s&gt;<!--/--></i>
    </div>
  `,
})
