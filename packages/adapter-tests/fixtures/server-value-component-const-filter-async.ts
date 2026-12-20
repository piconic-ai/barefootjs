import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-component-const-filter-async',
  description: 'A filter count with an async predicate counts every returned promise',
  source: `
'use client'
export function C(props: { rows: { on: boolean }[] }) {
  const count = props.rows.filter(async row => row.on).length
  return <p>{count}</p>
}
`,
  props: { rows: [{ on: false }, { on: true }] },
  dataPoints: [{ name: 'empty', props: { rows: [] } }],
  escapes: [{ kind: 'client-directive', fixture: 'server-value-component-const-filter-async-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
