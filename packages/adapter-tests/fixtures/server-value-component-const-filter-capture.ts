import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-component-const-filter-capture',
  description: 'A filter count captures the outer props across generated names',
  source: `
'use client'
export function C(props: { rows: { on: boolean }[]; flag: boolean }) {
  const count = props.rows.filter((_p, __bf_template_props) => _p.on === props.flag).length
  return <p title={count}>{count}</p>
}
`,
  props: { rows: [{ on: false }, { on: true }], flag: true },
  dataPoints: [{ name: 'two-matches', props: { rows: [{ on: false }, { on: false }, { on: true }], flag: false } }],
  expectedHtml: `
    <p bf-s="test" bf="s1" title="1"><!--bf:s0-->1<!--/--></p>
  `,
})
