import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'signal-const-object-child-prop-shadow-client',
  description: 'A client-only loop skips the server read of the const object',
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
  const rows: number[] = []
  return <div>{/* @client */ rows.map(count => <Show key={count} live={live} />)}</div>
}
`,
  componentName: 'Host',
  expectedHtml: `
    <div bf-s="test" bf="s1"></div>
  `,
})
