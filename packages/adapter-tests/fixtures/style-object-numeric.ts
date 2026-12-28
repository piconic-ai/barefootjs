import { createFixture } from '../src/types'

/**
 * Numbers in a `style` object: each gets `px` unless the property takes a plain
 * number, and a string is never changed. Custom and vendor-prefixed
 * properties are not here, since the reference suffixes some of them; the
 * style-value vectors hold every runtime to those.
 */
export const fixture = createFixture({
  id: 'style-object-numeric',
  description: 'Numeric style object values get px except on unitless properties',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function StyleObjectNumeric({ width, ratio, label, tall }: { width: number; ratio: number; label: string; tall: boolean }) {
  const [gap] = createSignal(4)
  return (
    <div>
      <p style={{ width: 3, marginTop: -4, top: 0, height: 1.5, lineHeight: 2, zIndex: 3, opacity: 0.5, flexGrow: 1, fontWeight: 700 }}>literals</p>
      <p style={{ width: width, maxWidth: width * 2, opacity: ratio, padding: gap(), left: label }}>values</p>
      <p style={{ height: tall ? 10 : 'auto', minWidth: \`\${width}em\`, right: '3', bottom: tall ? '2' : 1 }}>strings</p>
    </div>
  )
}
`,
  props: { width: 12, ratio: 0.25, label: '7', tall: true },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s0" style="width:3px;margin-top:-4px;top:0px;height:1.5px;line-height:2;z-index:3;opacity:0.5;flex-grow:1;font-weight:700">literals</p>
      <p bf="s1" style="width:12px;max-width:24px;opacity:0.25;padding:4px;left:7">values</p>
      <p bf="s2" style="height:10px;min-width:12em;right:3;bottom:2">strings</p>
    </div>
  `,
})
