import { createFixture } from '../src/types'

/**
 * A tag-opening brace that starts a URL, written in the literal text and in a
 * ternary arm. An engine that filters the scheme of a value at the start of a
 * URL (`javascript:`) must keep doing so for the expression after the brace.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-url-start',
  description: 'A tag-opening brace at the start of a template-literal URL prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeUrlStart({ a, on }: { a: 'x' | 'z'; on: boolean }) {
  return (
    <div>
      <a href={\`{\${a}}\`}>text</a>
      <a href={\`\${on ? '{' : ''}\${a}\`}>arm</a>
    </div>
  )
}
`,
  props: { a: 'x', on: true },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="{x}">text</a>
      <a bf="s1" href="{x">arm</a>
    </div>
  `,
})
