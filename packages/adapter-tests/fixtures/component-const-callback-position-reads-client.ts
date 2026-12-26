import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-position-reads-client',
  description: 'The client-directive escape of callback-computed const reads in an attribute, a condition and a loop source',
  source: `
'use client'
export function ComponentConstCallbackPositionReadsClient(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const kept = b.map(s => s)
  return (
    <div title={/* @client */ kept.join('')}>
      {/* @client */ kept.length > 0 && <em>some</em>}
      <ul>{/* @client */ kept.slice(0, 1).map(s => <li key={s}>{s}</li>)}</ul>
    </div>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s3"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><ul bf="s2"></ul></div>
  `,
})
