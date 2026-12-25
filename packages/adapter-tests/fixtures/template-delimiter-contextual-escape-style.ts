import { createFixture } from '../src/types'

/**
 * A tag-opening brace in a template-literal `style`: in a custom property, in
 * a `url(…)`, and in a ternary arm.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-style',
  description: 'A tag-opening brace in a template-literal style attribute prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeStyle({ a, on }: { a: 'x' | 'z'; on: boolean }) {
  return (
    <div>
      <p style={\`--v:{\${a}}\`}>value</p>
      <p style={\`background:url('/p{\${a}}')\`}>url</p>
      <p style={\`--v:\${on ? '{' : 'z'}\${a}\`}>arm</p>
    </div>
  )
}
`,
  props: { a: 'x', on: true },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s0" style="--v:{x}">value</p>
      <p bf="s1" style="background:url(&#39;/p{x}&#39;)">url</p>
      <p bf="s2" style="--v:{x">arm</p>
    </div>
  `,
})
