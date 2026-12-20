import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'server-value-component-const-filter-async-client',
  description: 'Defer the async filter count to the client',
  source: `
'use client'
export function C(props: { rows: { on: boolean }[] }) {
  return <p>{/* @client */ props.rows.filter(async row => row.on).length}</p>
}
`,
  props: { rows: [{ on: false }, { on: true }] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
