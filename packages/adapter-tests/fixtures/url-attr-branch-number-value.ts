import { createFixture } from '../src/types'

/** A large number in a template literal that also holds a ternary or a `Record` lookup. */
export const fixture = createFixture({
  id: 'url-attr-branch-number-value',
  description: 'A number beside a ternary or lookup in a template-literal attribute is spelled as JS spells it',
  source: `
'use client'
const BASE: Record<'docs' | 'blog', string> = { docs: '/docs/', blog: '/blog?post=' }
export function UrlAttrBranchNumberValue({ n, on, kind }: { n: number; on: boolean; kind: 'docs' | 'blog' }) {
  return (
    <div>
      <a href={\`\${on ? '/x/' : ''}\${n}\`}>split</a>
      <a href={\`\${on ? '/x/' : '/y/'}\${n}\`}>same part</a>
      <a href={\`\${BASE[kind]}\${n + 1}\`}>lookup</a>
      <p title={\`\${on ? 'n ' : ''}\${n}\`}>plain</p>
    </div>
  )
}
`,
  props: { n: 1234567890, on: true, kind: 'docs' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/x/1234567890">split</a>
      <a bf="s1" href="/x/1234567890">same part</a>
      <a bf="s2" href="/docs/1234567891">lookup</a>
      <p bf="s3" title="n 1234567890">plain</p>
    </div>
  `,
  dataPoints: [{ name: 'other-arm', props: { n: 1234567890, on: false, kind: 'blog' } }],
})
