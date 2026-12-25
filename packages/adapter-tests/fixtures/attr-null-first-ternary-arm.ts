import { createFixture } from '../src/types'

/** An attribute whose ternary omits it on the first arm, written `null`. */
export const fixture = createFixture({
  id: 'attr-null-first-ternary-arm',
  description: 'An attribute is omitted when the first arm of its ternary is null and is taken',
  source: `
'use client'
export function AttrNullFirstTernaryArm({ on, a }: { on: boolean; a: string }) {
  return <a href={on ? null : a}>link</a>
}
`,
  props: { on: true, a: '/x' },
  expectedHtml: `
    <a bf-s="test" bf="s0">link</a>
  `,
})
