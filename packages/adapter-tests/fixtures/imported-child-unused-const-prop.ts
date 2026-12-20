import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'imported-child-unused-const-prop',
  description: 'a child imported from another file renders without reading a non-literal const prop',
  source: `
'use client'
import { Child } from './Child'
export function Parent() {
  const token = new Map()
  return <section><Child value={token} /></section>
}
`,
  components: {
    './Child.tsx': `
'use client'
export function Child(_props: { value: Map<unknown, unknown> }) {
  return <p>ready</p>
}
`,
  },
  expectedHtml: `
    <section bf-s="test"><p bf-s="test_s0">ready</p></section>
  `,
})
