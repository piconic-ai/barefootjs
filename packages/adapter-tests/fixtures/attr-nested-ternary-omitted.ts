import { createFixture } from '../src/types'

/** Nested ternaries that each omit the attribute: the inner one is taken with its `undefined` arm. */
export const fixture = createFixture({
  id: 'attr-nested-ternary-omitted',
  description: 'An attribute is omitted when the taken arm of an omitting ternary is itself undefined',
  source: `
'use client'
export function AttrNestedTernaryOmitted({ on, deep }: { on: boolean; deep: boolean }) {
  return <a href={on ? (deep ? '/x' : undefined) : undefined}>link</a>
}
`,
  props: { on: true, deep: false },
  expectedHtml: `
    <a bf-s="test" bf="s0">link</a>
  `,
})
