import { createFixture } from '../src/types'

/**
 * Three early returns in a row, the first of them `return null`. A template
 * language has to close the whole chain exactly once; closing each link
 * failed at render time.
 */
export const fixture = createFixture({
  id: 'conditional-return-chain',
  description: 'Three sequential early returns render the matching branch',
  source: `
export function ConditionalReturnChain(props: { count: number; level: number }) {
  if (!props.count) return null
  if (props.level > 2) return <p>high</p>
  if (props.level > 0) return <p>low</p>
  return <div>none</div>
}
`,
  props: { count: 1, level: 1 },
  expectedHtml: `
    <p bf-s="test">low</p>
  `,
})
