import { createFixture } from '../src/types'

/**
 * `loop-iterator-position-record` deferred to the client via `/* @client *\/`,
 * the escape its diagnostic suggests.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position-record-client',
  description: 'A map reading its position over Object.keys / values, deferred to the client via /* @client */',
  source: `
'use client'
function LoopIteratorPositionRecordClient({ counts, i }: { counts: Record<string, number>; i?: string }) {
  return (
    <div title={i}>
      <ul>{/* @client */ Object.keys(counts).map((k, i) => <li key={k}>{i}:{k}</li>)}</ul>
      <ul>{/* @client */ Object.values(counts).map((v, i) => <li key={v}>{i}:{v}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPositionRecordClient }
`,
  props: { counts: { apple: 3, banana: 5 }, i: 'outer' },
  expectedHtml: `
    <div bf-s="test" bf="s8" title="outer">
      <ul bf="s3"></ul>
      <ul bf="s7"></ul>
    </div>
  `,
})
