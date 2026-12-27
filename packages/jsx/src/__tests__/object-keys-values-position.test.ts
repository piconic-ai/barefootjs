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
      ['an array', 'string[]', '<li key={x}>{i}</li>'],
      ['any', 'any', '<li key={x}>{i}</li>'],
      ['a handler-only read', 'Record<string, string>', '<li key={x} onClick={() => console.log(i)}>{x}</li>'],
    ])(`${method} with %s is stripped as before`, (_name, type, row) => {
      const out = template(type, `Object.${method}(o).map((x, i) => ${row})`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })
  }
})
