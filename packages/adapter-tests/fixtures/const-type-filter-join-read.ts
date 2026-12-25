import { createFixture } from '../src/types'

/**
 * A local const joining a filtered list renders the joined rows.
 */
export const fixture = createFixture({
  id: 'const-type-filter-join-read',
  description: 'A const joining a `.filter()` whose predicate calls `.includes()` renders the joined rows',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ConstTypeFilterJoinRead() {
  const [tags] = createSignal(['x', 'yyy'])
  const [rows] = createSignal(['x', 'zz'])
  const label = rows().filter(row => tags().includes(row)).join(', ')
  return <p>{label}</p>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'const-type-filter-join-read-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
