/**
 * Which `Object.keys/values(x).map((row, i) => …)` shapes keep the authored
 * call, so `i` is the row position, and which stay an object iteration.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'

function template(type: string, map: string): string {
  const result = compileJSX(`
    'use client'
    export function List({ o }: { o: ${type} }) {
      return <ul>{${map}}</ul>
    }
  `, 'List.tsx', { adapter: new HonoAdapter() })
  expect(result.errors).toEqual([])
  return result.files.find(f => f.type === 'markedTemplate')!.content
}

describe('position param over Object.keys / values', () => {
  for (const method of ['keys', 'values']) {
    test(`${method} of a record keeps i`, () => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => <li key={x}>{i}</li>)`)
      expect(out).toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['a child', '<li key={x}>{pos}</li>'],
      ['an attribute', '<li key={x} title={String(pos)}>{x}</li>'],
      ['a second local', '<li key={x}>{next}</li>'],
    ])(`${method} keeps i read through a local by %s`, (_name, row) => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const pos = i; const next = pos + 1; return ${row} })`)
      expect(out).toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['a handler', '<li key={x} onClick={() => console.log(pos)}>{x}</li>'],
      ['a @client child', '<li key={x}>{/* @client */ pos}</li>'],
      ['nothing', '<li key={x}>{x}</li>'],
      ['a shadowing parameter', '<li key={x}>{[x].map(pos => pos)}</li>'],
    ])(`${method} with a local of i read by %s is stripped as before`, (_name, row) => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const pos = i; return ${row} })`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })

    test(`${method} with a local declaring its own i is stripped as before`, () => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const label = [x].map(y => { const i = y; return i }); return <li key={x}>{label}</li> })`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['an array', 'string[]', '<li key={x}>{i}</li>'],
      ['any', 'any', '<li key={x}>{i}</li>'],
      ['a handler-only read', 'Record<string, string>', '<li key={x} onClick={() => console.log(i)}>{x}</li>'],
      ['a conditional handler', 'Record<string, string>', '<li key={x} onClick={x ? () => console.log(i) : undefined}>{x}</li>'],
      ['a call-built handler', 'Record<string, string>', '<li key={x} onClick={String(i) ? undefined : undefined}>{x}</li>'],
      ['a block-body handler const', 'Record<string, string>', '<li key={x} onClick={() => { const n = i; console.log(n) }}>{x}</li>'],
      ['a @client child', 'Record<string, string>', '<li key={x}>{/* @client */ i}</li>'],
      ['a @client attribute', 'Record<string, string>', '<li key={x} title={/* @client */ String(i)}>{x}</li>'],
      ['a component row', 'Record<string, string>', '<Row key={x}>{i}</Row>'],
      ['a component prop', 'Record<string, string>', '<li key={x}><Row at={i} /></li>'],
      ['an optional source', 'Record<string, string> | undefined', '<li key={x}>{i}</li>'],
    ])(`${method} with %s is stripped as before`, (_name, type, row) => {
      const out = template(type, `Object.${method}(o).map((x, i) => ${row})`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })
  }
})
