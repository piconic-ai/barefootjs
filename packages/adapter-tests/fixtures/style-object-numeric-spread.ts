import { createFixture } from '../src/types'

/** Numbers in an object-valued `style` that reaches an element through a spread. */
export const fixture = createFixture({
  id: 'style-object-numeric-spread',
  description: 'Numeric values of a spread style object get px except on unitless properties',
  source: `
'use client'
export function StyleObjectNumericSpread({ attrs }: { attrs: Record<string, unknown> }) {
  return <p {...attrs}>spread</p>
}
`,
  props: { attrs: { style: { height: 1.5, lineHeight: 2, marginTop: -4, top: 0, width: 3, zoom: '2' } } },
  expectedHtml: `
    <p bf-s="test" bf="s0" style="height:1.5px;line-height:2;margin-top:-4px;top:0px;width:3px;zoom:2">spread</p>
  `,
})
