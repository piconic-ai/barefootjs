import { createFixture } from '../src/types'

/**
 * Harmless values in the string forms of `style` and in a URL: CSS functions, a
 * ratio, a file name with a space in a `srcset`, and a `tel:` link. A template engine that filters values by context
 * may take them for unsafe ones.
 */
export const fixture = createFixture({
  id: 'contextual-escape-filtered-value',
  description: 'A harmless CSS function, ratio, file name or tel: link in a style or URL attribute prints as written',
  source: `
'use client'
export function ContextualEscapeFilteredValue({ color, brand, width, ratio, file, phone }: { color: 'rgb(1, 2, 3)'; brand: 'var(--brand)'; width: 'calc(100% - 2px)'; ratio: '1/2'; file: 'my photo.png'; phone: 'tel:+15551234' }) {
  return (
    <div>
      <p style={\`color:\${color}\`}>color</p>
      <p style={\`color:\${brand}\`}>variable</p>
      <p style={\`width:\${width}\`}>width</p>
      <p style={\`aspect-ratio:\${ratio}\`}>ratio</p>
      <img srcSet={\`/p/\${file} 1x\`} />
      <a href={\`\${phone}\`}>phone</a>
    </div>
  )
}
`,
  props: { color: 'rgb(1, 2, 3)', brand: 'var(--brand)', width: 'calc(100% - 2px)', ratio: '1/2', file: 'my photo.png', phone: 'tel:+15551234' },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s0" style="color:rgb(1, 2, 3)">color</p>
      <p bf="s1" style="color:var(--brand)">variable</p>
      <p bf="s2" style="width:calc(100% - 2px)">width</p>
      <p bf="s3" style="aspect-ratio:1/2">ratio</p>
      <img bf="s4" srcset="/p/my photo.png 1x">
      <a bf="s5" href="tel:+15551234">phone</a>
    </div>
  `,
})
