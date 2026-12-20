import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-direct-identity-client',
  description: 'Compare the original array in client initialization',
  source: `
'use client'
export function RenderReferenceChild() {
  const values = [1, 2].map(x => x + '')
  return <p>{/* @client */ (values === values) ? 'yes' : 'no'}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></p>
  `,
})
