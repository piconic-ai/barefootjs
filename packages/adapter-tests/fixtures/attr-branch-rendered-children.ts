import { createFixture } from '../src/types'

/**
 * `children`, read in a template-literal attribute beside a ternary: the text
 * the parent rendered prints as it is, and absent children convert to
 * `undefined`.
 */
export const fixture = createFixture({
  id: 'attr-branch-rendered-children',
  description: 'Children beside a ternary in a template-literal attribute print the text the parent rendered',
  source: `
'use client'
import { Panel } from './panel'
export function AttrBranchRenderedChildren() {
  return (
    <div>
      <Panel on={true}>text</Panel>
      <Panel on={false} />
    </div>
  )
}
`,
  components: {
    './panel.tsx': `
export function Panel({ on, children }: { on: boolean; children?: string | number }) {
  return (
    <p>
      <b title={\`\${on ? 'a-' : 'b-'}\${children}\`}>children</b>
    </p>
  )
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <p bf-s="test_s0"><b bf="s0" title="a-text">children</b></p>
      <p bf-s="test_s1"><b bf="s0" title="b-undefined">children</b></p>
    </div>
  `,
})
