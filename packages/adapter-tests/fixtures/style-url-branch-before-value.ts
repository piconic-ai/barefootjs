import { createFixture } from '../src/types'

/** `url-attr-branch-before-value` inside the `url(…)` of a style. */
export const fixture = createFixture({
  id: 'style-url-branch-before-value',
  description: 'A value after a ternary with an empty arm inside the url() of a template-literal style renders',
  source: `
'use client'
export function StyleUrlBranchBeforeValue({ a, on }: { a: string; on: boolean }) {
  return <p style={\`background:url('\${on ? '/x/' : ''}\${a}')\`}>text</p>
}
`,
  props: { a: 'z', on: true },
  expectedHtml: `
    <p bf-s="test" bf="s0" style="background:url(&#39;/x/z&#39;)">text</p>
  `,
})
