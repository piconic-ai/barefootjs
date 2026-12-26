import { createFixture } from '../src/types'

/**
 * `a ?? !b.length` holds `a` when it is there.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-over-element',
  description: 'A memo falling back from an element read to a negated `.length` renders the element',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeNullishOverElement() {
  const [items] = createSignal(['a'])
  const [word] = createSignal('w')
  const first = createMemo(() => items()?.[0] ?? !word().length)
  return <p>{first()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->a<!--/--></p>
  `,
})
