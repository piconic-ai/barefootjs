import { createFixture } from '../src/types'

/**
 * An array declared through a type the compiler does not resolve: a generic
 * alias and a utility type. It prints as an untyped one does (limitation
 * `array-text-child`).
 */
export const fixture = createFixture({
  id: 'array-text-child-unresolved-type',
  description: 'An array of a generic alias or utility type renders its items one after another',
  source: `
'use client'
type List<T> = T[]
interface Post { tags: string[]; title: string }
export function ArrayTextChildUnresolvedType({ xs, post }: { xs: List<string>; post: Pick<Post, 'tags'> }) {
  return <div><p>{xs}</p><p>{post.tags}</p></div>
}
`,
  props: { xs: ['a', 'b'], post: { tags: ['c', 'd'] } },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->ab<!--/--></p>
      <p bf="s3"><!--bf:s2-->cd<!--/--></p>
    </div>
  `,
})
