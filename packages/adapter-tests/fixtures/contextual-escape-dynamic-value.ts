import { createFixture } from '../src/types'

/**
 * Values a template engine that escapes output by context may change, in URL
 * and string `style` attributes: characters it percent-encodes, a harmless
 * scheme (`tel:`) and a harmless CSS function (`rgb(…)`) it filters. The
 * reference HTML-escapes them.
 */
export const fixture = createFixture({
  id: 'contextual-escape-dynamic-value',
  description: 'A dynamic value in a URL or string style attribute is HTML-escaped only',
  source: `
'use client'
export function ContextualEscapeDynamicValue({ a, tel, color }: { a: string; tel: string; color: string }) {
  return (
    <div>
      <a href={\`/p/\${a}\`}>url</a>
      <a href={\`\${tel}\`}>scheme</a>
      <p style={\`color:\${color}\`}>style</p>
    </div>
  )
}
`,
  props: { a: 'é {x}', tel: 'tel:+15551234', color: 'rgb(1, 2, 3)' },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/p/é {x}">url</a>
      <a bf="s1" href="tel:+15551234">scheme</a>
      <p bf="s2" style="color:rgb(1, 2, 3)">style</p>
    </div>
  `,
})
