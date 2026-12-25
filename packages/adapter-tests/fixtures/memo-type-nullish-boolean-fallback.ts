import { createFixture } from '../src/types'

/**
 * `props.cfg.label ?? false` holds the label when it is there. The memo is
 * typed `boolean` by its fallback, and a boolean child renders nothing.
 */
export const fixture = createFixture({
  id: 'memo-type-nullish-boolean-fallback',
  description: 'A memo falling back from a string member of an object prop to a boolean renders the string',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeNullishBooleanFallback(props: { cfg: { label?: string } }) {
  const label = createMemo(() => props.cfg.label ?? false)
  return <p>{label()}</p>
}
`,
  props: { cfg: { label: 'a' } },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->a<!--/--></p>
  `,
})
