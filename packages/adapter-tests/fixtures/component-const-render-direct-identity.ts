import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-direct-identity',
  description: 'Refuse a render-time identity comparison that the client template cannot preserve',
  escapes: [{ kind: 'client-directive', fixture: 'component-const-render-direct-identity-client' }],
  source: `
'use client'
export function RenderReferenceChild() {
  const values = [1, 2].map(x => x + '')
  return <p>{values === values ? 'yes' : 'no'}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf-r="">yes</p>
  `,
})
