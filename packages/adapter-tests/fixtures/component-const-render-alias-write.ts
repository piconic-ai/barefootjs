import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-alias-write',
  description: 'Refuse a read of a static mapped array modified through an alias',
  escapes: [{ kind: 'client-directive', fixture: 'component-const-render-alias-write-client' }],
  source: `
'use client'
export function Demo() {
  const values = [1, 2].map(x => x + '')
  const alias = values
  alias.push('z')
  return <p>{values.length}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf-r="">3</p>
  `,
})
