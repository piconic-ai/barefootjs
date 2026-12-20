import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'svg-attribute-names',
  description: 'SVG XML and presentation attribute names with a reactive viewBox',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function SvgAttributeNames() {
  const [viewBox, setViewBox] = createSignal('0 0 24 24')
  return (
    <svg viewBox={viewBox()} preserveAspectRatio="xMidYMid meet" onClick={() => setViewBox('0 0 48 48')}>
      <path d="M0 0L24 24" strokeWidth={2} fillRule="evenodd" clipPath="url(#clip)" strokeLinecap="round" />
    </svg>
  )
}
`,
  expectedHtml: `
    <svg bf-s="test" bf="s0" preserveAspectRatio="xMidYMid meet" viewBox="0 0 24 24"><path clip-path="url(#clip)" d="M0 0L24 24" fill-rule="evenodd" stroke-linecap="round" stroke-width="2"></path></svg>
  `,
})
