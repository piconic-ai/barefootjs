import { createFixture } from '../src/types'

/**
 * An optional prop that is not passed, in a template literal that also holds
 * a ternary. JavaScript converts it to the text `undefined`.
 */
export const fixture = createFixture({
  id: 'url-attr-branch-absent-value',
  description: 'An absent optional prop beside a ternary in a template-literal attribute renders as `undefined`',
  source: `
'use client'
export function UrlAttrBranchAbsentValue({ on, d }: { on: boolean; d?: string }) {
  return (
    <div>
      <a href={\`\${on ? '/x/' : ''}\${d}\`}>split</a>
      <a href={\`\${on ? '/x/' : '/y/'}\${d}\`}>same part</a>
    </div>
  )
}
`,
  props: { on: true },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/x/undefined">split</a>
      <a bf="s1" href="/x/undefined">same part</a>
    </div>
  `,
})
