import { createFixture } from '../src/types'

/**
 * `loop-iterator-position` deferred to the client via `/* @client *\/`, the
 * escape its diagnostic suggests.
 */
export const fixture = createFixture({
  id: 'loop-iterator-position-client',
  description: 'A map reading its position over entries/keys/values calls, deferred to the client via /* @client */',
  source: `
'use client'
function LoopIteratorPositionClient({ counts, items, i }: { counts: Record<string, number>; items: string[]; i?: string }) {
  return (
    <div title={i}>
      <ul>{/* @client */ Object.entries(counts).map(([k, v], i) => <li key={k}>{i}:{k}={v}</li>)}</ul>
      <ul>{/* @client */ Object.keys(counts).map((k, i) => <li key={k}>{i}:{k}</li>)}</ul>
      <ul>{/* @client */ Object.values(counts).map((v, i) => <li key={v}>{i}:{v}</li>)}</ul>
      <ul>{/* @client */ items.entries().map(([n, item], i) => <li key={n}>{i}:{item}</li>)}</ul>
      <ul>{/* @client */ items.keys().map((n, i) => <li key={n}>{i}:{n}</li>)}</ul>
    </div>
  )
}
export { LoopIteratorPositionClient }
`,
  props: { counts: { apple: 3, banana: 5 }, items: ['x', 'y'], i: 'outer' },
  expectedHtml: `
    <div bf-s="test" bf="s21" title="outer">
      <ul bf="s4"></ul>
      <ul bf="s8"></ul>
      <ul bf="s12"></ul>
      <ul bf="s16"></ul>
      <ul bf="s20"></ul>
    </div>
  `,
})
