import { createFixture } from '../src/types'

/**
 * `loop-iterator-position` deferred to the client via `/* @client *\/`, the
 * escape its diagnostic suggests.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position-client',
  description: 'A map reading its position over Object.entries, deferred to the client via /* @client */',
  source: `
'use client'
function LoopIteratorPositionClient({ counts, i }: { counts: Record<string, number>; i?: string }) {
  return (
    <div title={i}>
      <ul>{/* @client */ Object.entries(counts).map(([k, v], i) => <li key={k}>{i}:{k}={v}</li>)}</ul>
      <ul>{/* @client */ Object.entries(counts).map((pair, i) => <li key={pair[0]}>{i}:{pair[0]}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPositionClient }
`,
  props: { counts: { apple: 3, banana: 5 }, i: 'outer' },
  expectedHtml: `
    <div bf-s="test" bf="s9" title="outer">
      <ul bf="s4"></ul>
      <ul bf="s8"></ul>
    </div>
  `,
})
