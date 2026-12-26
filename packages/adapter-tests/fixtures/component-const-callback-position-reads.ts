import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-position-reads',
  description: 'A callback-computed const read by an attribute, a condition and a loop source renders in all three',
  source: `
'use client'
export function ComponentConstCallbackPositionReads(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const kept = b.map(s => s)
  return (
    <div title={kept.join('')}>
      {kept.length > 0 && <em>some</em>}
      <ul>{kept.slice(0, 1).map(s => <li key={s}>{s}</li>)}</ul>
    </div>
  )
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'component-const-callback-position-reads-client' }],
  expectedHtml: `
    <div bf-s="test" bf="s3" title="y">
      <em bf-c="s0">some</em>
      <ul bf="s2"><li data-key="y"><!--bf:s1-->y<!--/--></li></ul>
    </div>
  `,
})
