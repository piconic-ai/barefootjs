import { createFixture } from '../src/types'

/**
 * A value holding a non-ASCII letter, a space and braces, in a URL and in a
 * style attribute. The reference HTML-escapes it. A template engine that
 * escapes output by context also percent-encodes it in the URL and filters
 * it in the style.
 */
export const fixture = createFixture({
  id: 'contextual-escape-dynamic-value',
  description: 'A dynamic value in a URL or style attribute is HTML-escaped only',
  source: `
'use client'
export function ContextualEscapeDynamicValue({ a }: { a: string }) {
  return (
    <div>
      <a href={\`/p/\${a}\`}>url</a>
      <p style={\`--v:\${a}\`}>style</p>
    </div>
  )
}
`,
  props: { a: 'é {x}' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/p/é {x}">url</a>
      <p bf="s1" style="--v:é {x}">style</p>
    </div>
  `,
})
