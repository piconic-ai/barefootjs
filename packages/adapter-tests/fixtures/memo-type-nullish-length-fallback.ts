import { createFixture } from '../src/types'

/**
 * `??` takes its fallback's type, so a string read with a `.length` fallback is
 * typed a number.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-length-fallback',
  description: 'A memo falling back from a string read to `.length` renders the string',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeNullishLengthFallback() {
  const [tags] = createSignal(['x', 'yyy'])
  const [name] = createSignal('nm')
  const label = createMemo(() => name() ?? tags().length)
  return <p>{label()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->nm<!--/--></p>
  `,
})
