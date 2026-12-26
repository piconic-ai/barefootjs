import { createFixture } from '../src/types'

/**
 * `.concat()` appends a non-array argument as one element.
 */
export const fixture = createFixture({
  id: 'array-concat-string-argument',
  description: 'Concatenating a string onto an array keeps the appended element',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ArrayConcatStringArgument() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  return <p>{rows().concat(tags().join('+')).join('|')}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x|zz|x+yyy<!--/--></p>
  `,
})
