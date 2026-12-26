import { createFixture } from '../src/types'

/**
 * An array in child position whose type is written on a type assertion or on
 * the return of a function, neither of which the compiler reads (limitation
 * `array-text-child`).
 */
export const fixture = createFixture({
  id: 'array-text-child-asserted-type',
  description: 'An array typed by an assertion or a return type renders its items one after another',
  source: `
'use client'
function tags(): string[] {
  return ['a', 'b']
}
export function ArrayTextChildAssertedType({ xs }: { xs: any }) {
  return <div><p>{xs as string[]}</p><p>{tags()}</p></div>
}
`,
  props: { xs: ['c', 'd'] },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->cd<!--/--></p>
      <p><!--bf:s2-->ab<!--/--></p>
    </div>
  `,
})
