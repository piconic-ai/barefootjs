import { createFixture } from '../src/types'

/**
 * Early `return null` guards that ARE taken (`conditional-return-null`
 * renders past its guard). A taken guard renders nothing; a `return` after
 * it must not.
 */
export const fixture = createFixture({
  id: 'conditional-return-null-taken',
  description: 'A taken early `return null` guard renders nothing',
  source: `
import { Badge } from './badge'
export function ConditionalReturnNullTaken(props: { count: number }) {
  return <section><Badge count={props.count} /><b>end</b></section>
}
`,
  components: {
    './badge.tsx': `
export function Badge({ count }: { count: number }) {
  if (!count) return null
  return <span>{count}</span>
}
`,
  },
  props: { count: 0 },
  expectedHtml: `
    <section bf-s="test"><b>end</b></section>
  `,
})
