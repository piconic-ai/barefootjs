import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-array-loop',
  description: 'A child loops over a const array of objects that read a signal',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
type Live = { n: number }[]
function Show(props: { live: Live }) {
  return <section>{props.live.map(row => <output key={row.n}>{row.n}</output>)}</section>
}
export function Host() {
  const [count] = createSignal(2)
  const inner = { n: count() }
  const live = [inner]
  return <div><Show live={live} /></div>
}
`,
  componentName: 'Host',
  expectedHtml: `
    <div bf-s="test"><section bf-s="test_s0" bf="s1"><output data-key="2"><!--bf:s0-->2<!--/--></output></section></div>
  `,
})
