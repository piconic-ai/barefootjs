/**
 * An `entries()` row bound to one name (`p => p[0]`): every client loop over
 * it iterates the `[index, value]` pairs, never the raw array.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

function clientJs(source: string): string {
  const result = compileJSX(source, 'Rows.tsx', { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  return result.files.find(f => f.type === 'clientJs')!.content
}

const rows = 'arr().entries().map(p => <b key={p[0]} onClick={() => pick(p[1])}>{p[0]}={p[1]}</b>)'
const setup = `const [list] = createSignal(['g'])
  const [arr] = createSignal(['apple'])
  const [sel] = createSignal('x')
  const pick = (v: string) => console.log(v)`

function component(jsx: string, moduleLevel = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'
${moduleLevel}
export function Rows() {
  ${setup}
  return <ul>{${jsx}}</ul>
}`
}

describe('client loops over a whole entries() row', () => {
  test('nested inner loop', () => {
    const js = clientJs(component(`list().map(g => <li key={g}>{${rows}}</li>)`))
    expect(js).toContain('mapArray(() => [...arr().entries()]')
    expect(js).not.toMatch(/mapArray\(\(\) => arr\(\)/)
    // The delegated / per-row event lookups read the same source.
    expect(js).not.toMatch(/arr\(\)(\[|\.find)/)
  })

  test('nested inner loop inside a conditional branch', () => {
    const js = clientJs(component(`list().map(g => <li key={g}>{sel() ? <i>{${rows}}</i> : null}</li>)`))
    expect(js).toContain('[...arr().entries()]')
    expect(js).not.toMatch(/mapArray\(\(\) => arr\(\)/)
  })

  test('static array with a reactive read', () => {
    const js = clientJs(component(
      'xs.entries().map(p => <li key={p[0]} class={sel()}>{p[0]}={p[1]}{sel()}</li>)',
      `const xs = ['apple', 'banana']`,
    ))
    expect(js).toContain('[...xs.entries()].forEach(')
    expect(js).not.toContain('xs.forEach(')
  })

  test('event lookup in a nested loop', () => {
    const js = clientJs(component(
      'xs.map(g => <li key={g}>{arr().entries().map(p => <b key={p[0]} onClick={() => pick(p[1])}>{p[1]}</b>)}</li>)',
      `const xs = ['apple', 'banana']`,
    ))
    expect(js).not.toMatch(/arr\(\)(\[|\.find)/)
  })

  test('static outer array with a nested entries() loop', () => {
    const js = clientJs(component(
      'xs.map(g => <li key={g}>{xs.entries().map(p => <b key={p[0]} class={sel()}>{p[1]}</b>)}</li>)',
      `const xs = ['apple', 'banana']`,
    ))
    expect(js).toContain('[...xs.entries()].forEach(')
  })
})
