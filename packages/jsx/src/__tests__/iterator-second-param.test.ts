/**
 * The second param of `.map()` over an array's `.entries()` is bound as the row
 * index only in the unfiltered `([, v], i)` shape.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'

function compile(map: string) {
  const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function R({ items }: { items: string[] }) {
  const [, pick] = createSignal(0)
  return <ul>{${map}}</ul>
}`
  const { errors, files } = compileJSX(source, 'R.tsx', { adapter: new TestAdapter() })
  return { errors, js: files.find(f => f.type === 'clientJs')?.content ?? '' }
}

describe('second param of an iterator map', () => {
  test('is the row index when the key is left out', () => {
    const { errors, js } = compile('items.entries().map(([, v], i) => <li key={v} onClick={() => pick(i)}>{i}{v}</li>)')
    expect(errors).toEqual([])
    expect(js).toContain('.map(([i, v]) =>')
    expect(js).not.toContain('__bf_k')
  })

  test.each([
    ['a ternary condition', '<li key={v}>{i === 0 ? <b>{v}</b> : <i>{v}</i>}</li>'],
    ['a component prop', '<li key={v}><Row n={i} /></li>'],
    ['a nested map', '<li key={v}>{[v].map(t => <b key={t}>{i}</b>)}</li>'],
    ['a ref', '<li key={v} ref={() => pick(i)}>{v}</li>'],
  ])('is bound when read by %s', (_name, row) => {
    const { errors, js } = compile(`items.entries().map(([, v], i) => ${row})`)
    expect(errors).toEqual([])
    expect(js).toContain('.map(([i, v]) =>')
    expect(js).not.toContain('__bf_k')
  })

  test.each([
    ['unread', 'items.entries().map(([, v], bf) => <li key={v}>{v}</li>)'],
    ['beside a named key', 'items.entries().map(([k, v], i) => <li key={k}>{i}{v}</li>)'],
    ['behind a filter', 'items.filter(x => x !== "").entries().map(([, v], i) => <li key={v}>{i}</li>)'],
    ['behind filter(Boolean)', 'items.filter(Boolean).entries().map(([, v], i) => <li key={v}>{i}</li>)'],
    ['over keys()', 'items.keys().map((k, i) => <li key={k}>{i}</li>)'],
  ])('is left alone when %s', (_name, map) => {
    const { js } = compile(map)
    expect(js).not.toContain('.map(([i, v]) =>')
    expect(js).not.toContain('.map(([bf, v]) =>')
  })
})
