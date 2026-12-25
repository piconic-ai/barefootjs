import { createFixture } from '../src/types'

/**
 * Literal text in only some arms of a ternary, or in a `Record` lookup, before
 * an expression in a URL attribute. The arms leave the value in different
 * parts of the URL: at its start or in its path, in its path or its query.
 */
export const fixture = createFixture({
  id: 'url-attr-branch-before-value',
  description: 'A value after a ternary or lookup whose arms reach different parts of a URL renders in every arm',
  source: `
'use client'
const BASE: Record<'docs' | 'blog', string> = { docs: '/docs/', blog: '/blog?post=' }
export function UrlAttrBranchBeforeValue({ a, on, kind }: { a: string; on: boolean; kind: 'docs' | 'blog' }) {
  return (
    <div>
      <a href={\`\${on ? '/x' : ''}\${a}\`}>start</a>
      <a href={\`/p\${on ? '?q=' : '/'}\${a}\`}>query</a>
      <a href={\`\${BASE[kind]}\${a}\`}>lookup</a>
      <a href={\`\${on ? '/x' : ''}\${on ? '?q=' : ''}\${a}#\${a}\`}>two</a>
      <a href={\`\${on ? '/x' : ''}/\${a}{\${a}}\`}>brace</a>
      <form action={\`\${on ? '/x/' : ''}\${a}\`}>form</form>
    </div>
  )
}
`,
  props: { a: 'z', on: true, kind: 'docs' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/xz">start</a>
      <a bf="s1" href="/p?q=z">query</a>
      <a bf="s2" href="/docs/z">lookup</a>
      <a bf="s3" href="/x?q=z#z">two</a>
      <a bf="s4" href="/x/z{z}">brace</a>
      <form action="/x/z" bf="s5">form</form>
    </div>
  `,
  dataPoints: [
    { name: 'other-arm', props: { a: 'z', on: false, kind: 'blog' } },
  ],
})
