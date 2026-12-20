import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-shadow-precomputed',
  description: 'A caller can supply the loop rows with the aggregate already computed',
  source: `
'use client'
type Live = { n: number }
function Show(props: { live: Live }) {
  return <output>{props.live.n}</output>
}
export function Host(props: { rows: Live[] }) {
  return <div>{props.rows.map((row, i) => <Show key={i} live={row} />)}</div>
}
`,
  componentName: 'Host',
  props: { rows: [{ n: 2 }] },
  expectedHtml: `
    <div bf-s="test" bf="s1"><output bf-s="Show_*" bf="s1" data-key="0"><!--bf:s0-->2<!--/--></output></div>
  `,
})
