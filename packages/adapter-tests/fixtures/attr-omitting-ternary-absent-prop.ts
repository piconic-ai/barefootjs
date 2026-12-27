import { createFixture } from '../src/types'

/** The taken arm of an omitting ternary is an optional prop the caller left out. */
export const fixture = createFixture({
  id: 'attr-omitting-ternary-absent-prop',
  description: 'An attribute is omitted when the taken arm of an omitting ternary is an absent optional prop',
  source: `
'use client'
export function AttrOmittingTernaryAbsentProp({ on, url, label, id }: { on: boolean; url?: string; label?: string; id?: string }) {
  return (
    <a href={on ? url : undefined} title={on ? label : null} id={on ? id : undefined} rel={on ? (id ? 'next' : url) : undefined}>link</a>
  )
}
`,
  props: { on: true, id: '' },
  expectedHtml: `
    <a bf-s="test" bf="s0" id="">link</a>
  `,
})
