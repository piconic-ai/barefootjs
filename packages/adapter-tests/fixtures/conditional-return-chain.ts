import { createFixture } from '../src/types'

/**
 * Early returns in a row. A template language has to close the whole chain
 * exactly once; closing it once per link failed at render time.
 */
export const fixture = createFixture({
  id: 'conditional-return-chain',
  description: 'Three sequential early returns render the matching branch',
  source: `
export function ConditionalReturnChain(props: { level: number }) {
  if (props.level > 4) return <p>top</p>
  if (props.level > 2) return <p>high</p>
  if (props.level > 0) return <p>low</p>
  return <div>none</div>
}
`,
  props: { level: 1 },
  expectedHtml: `
    <p bf-s="test">low</p>
  `,
})
