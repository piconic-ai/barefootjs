import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-shadow',
  description: 'A loop row shadows the getter needed by a const object forwarded to a child',
  escapes: [
    { kind: 'client-directive', fixture: 'signal-const-object-child-prop-shadow-client' },
    { kind: 'prop-precompute', fixture: 'signal-const-object-child-prop-shadow-precomputed' },
  ],
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
type Live = { n: number }
function Show(props: { live: Live }) {
  return <output>{props.live.n}</output>
}
export function Host() {
  const [count] = createSignal(2)
  const live = { n: count() }
  const rows: number[] = [7]
  return <div>{rows.map(count => <Show key={count} live={live} />)}</div>
}
`,
  componentName: 'Host',
  expectedHtml: `
    <div bf-s="test" bf="s1"><output bf-s="Show_*" bf="s1" data-key="7"><!--bf:s0-->2<!--/--></output></div>
  `,
})
