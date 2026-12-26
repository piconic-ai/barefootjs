import { createFixture } from '../src/types'

/**
 * An array value no declaration types (`xs: any`) in child position. The
 * compiler cannot tell it is an array, so a template prints it stringified
 * (limitation `array-text-child`). `array-text-child` is the typed twin.
 */
export const fixture = createFixture({
  id: 'array-text-child-untyped',
  description: 'An untyped array in child position renders its items one after another',
  source: `
'use client'
export function ArrayTextChildUntyped({ xs }: { xs: any }) {
  return <p>{xs}</p>
}
`,
  props: { xs: ['a', 'b'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ab<!--/--></p>
  `,
})
