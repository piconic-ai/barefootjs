/**
 * An `entries()` row bound to one name (`pair => pair[0]`): the row declares
 * the `[key, value]` pair. What it renders is the `object-entries-pair` and
 * `array-entries-pair` fixtures.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'

function compile(body: string) {
  const source = `export function Rows({ o, items }: { o: Record<string, string>; items: string[] }) {
  return <ul>{${body}}</ul>
}`
  return compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() })
}

describe('entries() row bound to one name', () => {
  test.each([
    ['object', 'Object.entries(o).map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
    ['array', 'items.entries().map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
  ])('declares the pair for %s rows', (_name, body) => {
    const result = compile(body)
    expect(result.errors).toEqual([])
    expect(result.files.find(f => f.path.endsWith('.tmpl'))?.content).toContain('$__bf_pair0 := bf_arr ')
  })
})
