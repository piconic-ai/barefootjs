import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'const-type-filter-join-read-client',
  description: 'The client-directive escape of a filtered and joined component const read',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ConstTypeFilterJoinReadClient() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const label = rows().filter(row => tags().includes(row)).join(', ')
  return <p>{/* @client */ label}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
