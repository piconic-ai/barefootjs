import { createFixture } from '../src/types'

/**
 * A tag-opening brace with no literal text before it in a URL: at the start,
 * written in the literal text and in a ternary arm, and after an expression or
 * a ternary.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-url-start',
  description: 'A tag-opening brace with no literal text before it in a template-literal URL prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeUrlStart({ a, base, on }: { a: 'x' | 'z'; base: '/b' | '/c'; on: boolean }) {
  return (
    <div>
      <a href={\`{\${a}}\`}>text</a>
      <a href={\`\${on ? '{' : ''}\${a}\`}>arm</a>
      <a href={\`\${base}{\${a}}\`}>after expression</a>
      <a href={\`\${on ? '/b' : '/c'}{\${a}}\`}>after ternary</a>
    </div>
  )
}
`,
  props: { a: 'x', base: '/b', on: true },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="{x}">text</a>
      <a bf="s1" href="{x">arm</a>
      <a bf="s2" href="/b{x}">after expression</a>
      <a bf="s3" href="/b{x}">after ternary</a>
    </div>
  `,
})
