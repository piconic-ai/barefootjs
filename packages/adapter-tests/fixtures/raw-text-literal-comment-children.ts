import { createFixture } from '../src/types'

/**
 * `raw-text-literal-comment` in children passed to another component, with
 * and without a dynamic value beside it.
 */
export const fixture = createFixture({
  id: 'raw-text-literal-comment-children',
  description: 'A comment in the literal text of a style element passed as children renders as written',
  source: `
import { Card } from './card'
export function RawTextLiteralCommentChildren({ a }: { a: string }) {
  return (
    <div>
      <Card><style>.a &#123; color: red /* one */ &#125;</style></Card>
      <Card><style>.b &#123; --u: https://example.test &#125;</style><b>{a}</b></Card>
    </div>
  )
}
`,
  components: {
    './card.tsx': `
export function Card({ children }: { children?: any }) {
  return <section>{children}</section>
}
`,
  },
  props: { a: 'x' },
  expectedHtml: `
    <div bf-s="test">
      <section bf-s="test_s0"><style>.a { color: red /* one */ }</style></section>
      <section bf-s="test_s3">
        <style>.b { --u: https://example.test }</style>
        <b bf="^s2"><!--bf:^s1-->x<!--/--></b>
      </section>
    </div>
  `,
})
