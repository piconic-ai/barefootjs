/**
 * The second param of `.map()` over an array's `.entries()` / `.keys()` is the
 * position the row already yields as the key; no emission may leave it unbound.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'

function clientJs(map: string): string {
  const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function R({ items }: { items: string[] }) {
  const [, pick] = createSignal(0)
  return <ul>{${map}}</ul>
}`
  const result = compileJSX(source, 'R.tsx', { adapter: new TestAdapter() })
  expect(result.errors).toEqual([])
  return result.files.find(f => f.type === 'clientJs')!.content
}

describe('second param of an iterator map', () => {
  test.each([
    ['a named key', 'items.entries().map(([k, v], i) => <li key={k}>{i}{v}</li>)', 'const i = k;'],
    ['a key only', 'items.entries().map(([k], i) => <li key={k}>{i}</li>)', 'const i = k;'],
    ['a whole pair', 'items.entries().map((p, i) => <li key={p[0]}>{i}</li>)', 'const i = p[0];'],
    ['keys()', 'items.keys().map((k, i) => <li key={k}>{i}</li>)', 'const i = k;'],
  ])('is declared from the position beside %s', (_name, map, declaration) => {
    expect(clientJs(map)).toContain(declaration)
  })

  test('is declared in the delegated row lookup a handler reads it in', () => {
    const js = clientJs('items.entries().map(([k, v], i) => <li key={k} onClick={() => pick(i)}>{v}</li>)')
    expect(js.slice(js.indexOf('addEventListener'), js.indexOf('hydrate('))).toContain('const i = k;')
  })

  test('is the row index itself when the key is left out', () => {
    const js = clientJs('items.entries().map(([, v], i) => <li key={v}>{i}{v}</li>)')
    expect(js).toContain('.map(([i, v]) =>')
    expect(js).not.toContain('__bf_k')
  })

  test('adds nothing when unread', () => {
    expect(clientJs('items.entries().map(([k, v], i) => <li key={k}>{v}</li>)')).not.toContain('const i =')
  })
})
