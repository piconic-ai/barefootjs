/**
 * The second param of `.map()` over an array's `.entries()` / `.keys()` is bound
 * only as `([, v], i)` without a filter. Elsewhere markup reading it is refused.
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
    ['a named key', 'items.entries().map(([k, v], i) => <li key={k}>{i}{v}</li>)'],
    ['a whole pair', 'items.entries().map((p, i) => <li key={p[0]}>{i}</li>)'],
    ['a left-out key behind a filter', 'items.filter(x => x).entries().map(([, v], i) => <li key={v}>{i}</li>)'],
    ['keys()', 'items.keys().map((k, i) => <li key={k}>{i}</li>)'],
    ['a local', 'items.entries().map(([k, v], i) => { const n = i; return <li key={k}>{n}</li> })'],
    ['the key attribute', 'items.entries().map(([k, v], i) => <li key={i}>{v}</li>)'],
  ])('is refused when markup reads it beside %s', (_name, map) => {
    const { errors } = compile(map)
    expect(errors.map(e => e.suggestion?.message).join()).toContain("the array's own .map((value, i)")
  })

  test.each([
    ['unread', 'items.entries().map(([k, v], _) => <li key={k}>{v}</li>)'],
    ['unread beside a left-out key', 'items.entries().map(([, v], bf) => <li key={v}>{v}</li>)'],
    ['read by a handler', 'items.entries().map(([k, v], i) => <li key={v} onClick={() => pick(i)}>{v}</li>)'],
    ['read by @client', 'items.entries().map(([k, v], i) => <li key={k}>{/* @client */ i}</li>)'],
  ])('compiles as before when %s', (_name, map) => {
    const { errors, js } = compile(map)
    expect(errors).toEqual([])
    expect(js).not.toContain('const i =')
    expect(js).not.toContain('.map(([bf,')
  })
})
