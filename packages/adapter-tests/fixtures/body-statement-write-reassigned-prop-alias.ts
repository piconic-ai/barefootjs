import { createFixture } from '../src/types'

// The alias changes the reassigned value before JSX reads it. Versioning the
// assignment would hide that write from the statement-write refusal (BF101).
export const fixture = createFixture({
  id: 'body-statement-write-reassigned-prop-alias',
  description: 'Rendering a reassigned destructured prop mutated through an alias is refused',
  source: `
export function BodyStatementWriteReassignedPropAlias(props: { b: { n: number }; other: { n: number } }) {
  let { b } = props
  b = props.other
  const alias = b
  alias.n = 2
  return <p>{b.n}</p>
}
`,
  props: { b: { n: 1 }, other: { n: 3 } },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
