/**
 * The `filter().keys()` rewrite reads `.map()` only: a `.flatMap()` callback
 * keeps the authored iteration, so its param is never the source element.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'

describe('filter().keys().flatMap()', () => {
  test.each([
    ['a block body', 'k => { return [<li key={k}>{k}</li>] }'],
    ['a block returning an element', 'k => { return <li key={k}>{k}</li> }'],
    ['a block with a local', 'k => { const a = k; return <li key={a}>{a}</li> }'],
    ['an array body', 'k => [<li key={k}>{k}</li>]'],
  ])('with %s keeps the keys() iteration', (_name, callback) => {
    const source = `'use client'
export function R({ items }: { items: string[] }) {
  return <ul>{items.filter(x => x !== '').keys().flatMap(${callback})}</ul>
}`
    const { files } = compileJSX(source, 'R.tsx', { adapter: new TestAdapter() })
    const output = files.filter(f => f.type !== 'ir').map(f => f.content).join('\n')
    expect(output).toContain('.keys()')
    expect(output).not.toContain('__bf_v')
  })
})
