import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-spread',
  description: 'Inline and const object spreads keep their values and override order in a child prop',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
type Live = { n: number; zero: number; flag: boolean; empty: string; s: string; missing?: string }
function Show(props: { live: Live }) {
  return <output title={props.live.empty}>{props.live.n}|{props.live.zero}|{props.live.flag ? 'on' : 'off'}|{props.live.s}|{props.live.missing ?? 'absent'}</output>
}
export function Host() {
  const [count] = createSignal(2)
  const defaults = { n: count() + 7, zero: 0, flag: false, empty: '' }
  const settled = { ...defaults, s: 'settled', n: count() }
  const inline = { ...{ n: 7, zero: 0, flag: false, empty: '', s: 'inline' }, n: count() }
  return <div><Show live={settled} /><Show live={inline} /></div>
}
`,
  componentName: 'Host',
  expectedHtml: `
    <div bf-s="test">
      <output bf-s="test_s0" bf="s5" title=""><!--bf:s0-->2<!--/-->|<!--bf:s1-->0<!--/-->|<!--bf-cond-start:s2-->off<!--bf-cond-end:s2-->|<!--bf:s3-->settled<!--/-->|<!--bf:s4-->absent<!--/--></output>
      <output bf-s="test_s1" bf="s5" title=""><!--bf:s0-->2<!--/-->|<!--bf:s1-->0<!--/-->|<!--bf-cond-start:s2-->off<!--bf-cond-end:s2-->|<!--bf:s3-->inline<!--/-->|<!--bf:s4-->absent<!--/--></output>
    </div>
  `,
})
