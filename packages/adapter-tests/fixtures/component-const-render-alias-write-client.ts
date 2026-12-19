import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-alias-write-client',
  description: 'Defer the reference-dependent read to the client',
  source: `
'use client'
export function Demo() {
  const values = [1, 2].map(x => x + '')
  const alias = values
  alias.push('z')
  return <p>{/* @client */ values.length}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test"><!--bf:s0--><!--/--></p>
  `,
})
