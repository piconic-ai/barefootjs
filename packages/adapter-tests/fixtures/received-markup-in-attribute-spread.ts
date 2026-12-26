import { createFixture } from '../src/types'

/**
 * A JSX-valued prop that reaches an element through a spread of the
 * component's props: the attribute holds the markup as escaped text.
 */
export const fixture = createFixture({
  id: 'received-markup-in-attribute-spread',
  description: 'A JSX-valued prop spread onto an element renders as escaped text',
  source: `
import { Spread } from './spread'
export function Host() {
  return (
    <div>
      <Spread title={<i title='a "b" c'>hi</i>} />
    </div>
  )
}
`,
  components: {
    './spread.tsx': `
export function Spread(props: { title?: unknown }) {
  return <p {...props}>t</p>
}
`,
  },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s0" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</p></div>
  `,
})
