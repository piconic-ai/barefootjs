import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-nested',
  description: 'A child reads the memo member of a nested const object',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Live = { n: number; inner: { n: number } }
function Show(props: { live: Live }) {
  return <output>{props.live.inner.n}</output>
}
export function Host() {
  const [count] = createSignal(2)
  const doubled = createMemo(() => count() * 2)
  const inner = { n: doubled() }
  const live = { n: count(), inner }
  return <div><Show live={live} /></div>
}
`,
  componentName: 'Host',
  expectedHtml: `
    <div bf-s="test"><output bf-s="test_s0" bf="s1"><!--bf:s0-->4<!--/--></output></div>
  `,
})
