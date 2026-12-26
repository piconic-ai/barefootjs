/**
 * An `entries()` row bound to one name (`pair => pair[0]`): the row binds
 * the `[key, value]` pair. What it renders is the `object-entries-pair` and
 * `array-entries-pair` fixtures.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { JinjaAdapter } from '../adapter'

function compile(body: string) {
  const source = `export function Rows({ o, items }: { o: Record<string, string>; items: string[] }) {
  return <ul>{${body}}</ul>
}`
  return compileJSX(source, 'Rows.tsx', { adapter: new JinjaAdapter() })
}

describe('entries() row bound to one name', () => {
  test.each([
    ['object', 'Object.entries(o).map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
    ['array', 'items.entries().map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
  ])('binds the pair for %s rows', (_name, body) => {
    const result = compile(body)
    expect(result.errors).toEqual([])
    expect(result.files.find(f => f.path.endsWith('.jinja'))?.content).toContain('{% set pair = [__bf_k, pair] %}')
  })
})
