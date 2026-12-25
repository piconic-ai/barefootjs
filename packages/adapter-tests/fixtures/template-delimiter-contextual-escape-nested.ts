import { createFixture } from '../src/types'

/**
 * A tag-opening brace in a template literal that is itself a value: an arm of
 * a ternary attribute, and an expression of another template literal.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-nested',
  description: 'A tag-opening brace in a conditional or nested template literal of a URL prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeNested({ a, on }: { a: 'x' | 'z'; on: boolean }) {
  return (
    <div>
      <a href={on ? \`/p{\${a}\` : a}>conditional</a>
      <a href={\`/q\${\`{\${a}\`}\`}>nested</a>
    </div>
  )
}
`,
  props: { a: 'x', on: true },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/p{x">conditional</a>
      <a bf="s1" href="/q{x">nested</a>
    </div>
  `,
})
