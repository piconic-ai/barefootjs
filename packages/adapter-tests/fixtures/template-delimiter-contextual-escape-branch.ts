import { createFixture } from '../src/types'

/**
 * `template-delimiter-contextual-escape` with the brace in an arm of a
 * ternary, or in a `Record` lookup, inside the template literal. The arms
 * leave a URL in different states: `{` has begun it, `''` has not. An engine
 * that escapes the expression after the arms by that state must still print
 * both.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-branch',
  description: 'A tag-opening brace in a ternary or lookup arm of a template-literal URL or style attribute prints as written',
  source: `
'use client'
const BASE: Record<'open' | 'closed', string> = { open: '/m{', closed: '/n' }
export function TemplateDelimiterContextualEscapeBranch({ a, on, kind }: { a: 'x' | 'z'; on: boolean; kind: 'open' | 'closed' }) {
  return (
    <div>
      <a href={\`\${on ? '{' : ''}\${a}\`}>first</a>
      <a href={\`/p\${on ? '{' : ''}\${a}\${on ? '}{' : '-'}\${a}\`}>two</a>
      <a href={\`\${BASE[kind]}\${a}\`}>lookup</a>
      <p style={\`--v:\${on ? '{' : 'z'}\${a}\`}>style</p>
      <p title={\`\${on ? '{{' : ''}\${a}\`}>plain</p>
    </div>
  )
}
`,
  props: { a: 'x', on: true, kind: 'open' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="{x">first</a>
      <a bf="s1" href="/p{x}{x">two</a>
      <a bf="s2" href="/m{x">lookup</a>
      <p bf="s3" style="--v:{x">style</p>
      <p bf="s4" title="{{x">plain</p>
    </div>
  `,
  dataPoints: [{ name: 'other-arm', props: { a: 'x', on: false, kind: 'closed' } }],
})
