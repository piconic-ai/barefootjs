import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-component-const-filter-builtin',
  description: 'A filter count uses the global Boolean conversion',
  source: `
'use client'
export function C(props: { rows: { on?: boolean | number | string }[] }) {
  const count = props.rows.filter(row => Boolean(row.on)).length
  return <p>{count}</p>
}
`,
  props: { rows: [{ on: false }, { on: true }] },
  dataPoints: [
    { name: 'empty-zero-absent', props: { rows: [{ on: '' }, { on: 0 }, {}] } },
    { name: 'strings-and-numbers', props: { rows: [{ on: '0' }, { on: -1 }, { on: '' }] } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
