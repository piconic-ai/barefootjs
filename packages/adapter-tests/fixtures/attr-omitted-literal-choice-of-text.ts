import { createFixture } from '../src/types'

/**
 * A template literal in a ternary that omits the attribute, holding a choice
 * between literal texts of its own: a ternary, a `Record` lookup, a const.
 */
export const fixture = createFixture({
  id: 'attr-omitted-literal-choice-of-text',
  description: 'A URL or style template literal in an omitting ternary renders the text its own ternary, lookup or const chooses',
  escapes: [{ kind: 'client-directive', fixture: 'attr-omitted-literal-choice-of-text-client' }],
  source: `
'use client'
const BASE: Record<'docs' | 'blog', string> = { docs: '/docs/', blog: '/blog?post=' }
export function AttrOmittedLiteralChoiceOfText({ a, on, more, kind }: { a: string; on: boolean; more: boolean; kind: 'docs' | 'blog' }) {
  const query = more ? '/p?q=' : '/p/'
  return (
    <div>
      <a href={on ? \`/p\${more ? '?q=' : '/'}\${a}\` : undefined}>ternary</a>
      <a href={on ? \`\${BASE[kind]}\${a}\` : undefined}>lookup</a>
      <a href={on ? \`\${query}\${a}\` : undefined}>const</a>
      <p style={on ? \`color:\${more ? 'red' : 'blue'}\` : undefined}>style</p>
    </div>
  )
}
`,
  props: { a: 'x', on: true, more: true, kind: 'docs' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/p?q=x">ternary</a>
      <a bf="s1" href="/docs/x">lookup</a>
      <a bf="s2" href="/p?q=x">const</a>
      <p bf="s3" style="color:red">style</p>
    </div>
  `,
})
