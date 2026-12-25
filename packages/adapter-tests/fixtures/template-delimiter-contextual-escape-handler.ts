import { createFixture } from '../src/types'

/**
 * A tag-opening brace in the JavaScript template literal of a string event
 * handler. An engine that escapes the expression for JavaScript must know
 * whether the browser reads `${` there: a value before the brace may end in
 * `$`, or be empty after a literal one.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-handler',
  description: 'A tag-opening brace in a template-literal event-handler attribute prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeHandler({ a }: { a: 'x' | 'z' }) {
  return (
    <div>
      <button onclick={\`f(\\\`{\${a}}\\\`)\`}>handler</button>
    </div>
  )
}
`,
  props: { a: 'x' },
  expectedHtml: `
    <div bf-s="test"><button bf="s0" onclick="f(\`{x}\`)">handler</button></div>
  `,
})
