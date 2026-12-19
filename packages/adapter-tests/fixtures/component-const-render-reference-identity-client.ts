import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-reference-identity-client',
  description: 'Defer the reference-dependent read to the client',
  source: `
'use client'
const ROWS = [1, 2]
export function Demo() {
  const values = ROWS.map(() => ROWS)
  return <p>{/* @client */ (values[0] === ROWS) ? 'yes' : 'no'}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></p>
  `,
})
