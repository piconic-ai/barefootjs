import { createFixture } from '../src/types'

/**
 * A value holding a non-ASCII letter, a space and braces in a URL attribute. The
 * reference HTML-escapes it only.
 */
export const fixture = createFixture({
  id: 'contextual-escape-dynamic-value',
  description: 'A dynamic value in a URL attribute is HTML-escaped only',
  source: `
'use client'
export function ContextualEscapeDynamicValue({ a }: { a: string }) {
  return (
    <div>
      <a href={\`/p/\${a}\`}>url</a>
    </div>
  )
}
`,
  props: { a: 'é {x}' },
  expectedHtml: `
    <div bf-s="test"><a bf="s0" href="/p/é {x}">url</a></div>
  `,
})
