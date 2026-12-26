import { createFixture } from '../src/types'

/**
 * `/* @client *​/` twin of `attr-omitted-literal-choice-of-text`: the client
 * sets each attribute at hydration, so the server omits it.
 */
export const fixture = createFixture({
  id: 'attr-omitted-literal-choice-of-text-client',
  description: 'A /* @client */ template literal in an omitting ternary defers the attribute to the browser',
  source: `
'use client'
const BASE: Record<'docs' | 'blog', string> = { docs: '/docs/', blog: '/blog?post=' }
export function AttrOmittedLiteralChoiceOfTextClient({ a, on, more, kind }: { a: string; on: boolean; more: boolean; kind: 'docs' | 'blog' }) {
  const query = more ? '/p?q=' : '/p/'
  return (
    <div>
      <a href={/* @client */ on ? \`/p\${more ? '?q=' : '/'}\${a}\` : undefined}>ternary</a>
      <a href={/* @client */ on ? \`\${BASE[kind]}\${a}\` : undefined}>lookup</a>
      <a href={/* @client */ on ? \`\${query}\${a}\` : undefined}>const</a>
      <p style={/* @client */ on ? \`color:\${more ? 'red' : 'blue'}\` : undefined}>style</p>
    </div>
  )
}
`,
  props: { a: 'x', on: true, more: true, kind: 'docs' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0">ternary</a>
      <a bf="s1">lookup</a>
      <a bf="s2">const</a>
      <p bf="s3">style</p>
    </div>
  `,
})
