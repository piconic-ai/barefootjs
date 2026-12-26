/**
 * A destructured `length` over the iterations a Go range spells apart from an
 * array: `Object.keys(o)`, whose row is the map key, and the pair of an
 * `entries()` row, which the range never holds. Reading the range value there
 * renders a wrong length with no diagnostic.
 */

import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/index.ts'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render.ts'

const component = (rows: string) => `
export function Rows(props: { o: Record<string, string>; words: string[] }) {
  return <ul>{${rows}}</ul>
}
`

const PROPS = { o: { ab: 'wxyz', cde: 'q' }, words: ['abc', 'de'] }

/** Each row's `data-key` and text, or null without a Go toolchain. */
async function renderedRows(rows: string): Promise<string[] | null> {
  try {
    const html = await renderGoTemplateComponent({ source: component(rows), adapter: new GoTemplateAdapter(), props: PROPS })
    return [...html.replace(/<!--.*?-->/g, '').matchAll(/<li[^>]*data-key="([^"]*)"[^>]*>([^<]*)<\/li>/g)].map(m => `${m[1]}:${m[2]}`)
  } catch (err) {
    if (err instanceof GoNotAvailableError) return null
    throw err
  }
}

const errorCodes = (rows: string) =>
  compileJSX(component(rows), 'Rows.tsx', { adapter: new GoTemplateAdapter() }).errors.filter(e => e.severity === 'error').map(e => e.code)

describe('a destructured `length` off a row that is not the range value', () => {
  test('Object.keys(o) reads the key, not the value', async () => {
    const rows = await renderedRows('Object.keys(props.o).map(({ length }) => <li key={length}>{length}</li>)')
    if (rows) expect(rows).toEqual(['2:2', '3:3'])
  })

  test('Object.values(o) reads the value', async () => {
    const rows = await renderedRows('Object.values(props.o).map(({ length }) => <li key={length}>{length}</li>)')
    if (rows) expect(rows).toEqual(['4:4', '1:1'])
  })

  test.each([
    'Object.entries(props.o).map(([k, { length }]) => <li key={k}>{length}</li>)',
    'Object.entries(props.o).map(({ length }) => <li key={length}>{length}</li>)',
    'props.words.entries().map(([i, { length }]) => <li key={i}>{length}</li>)',
  ])('a pattern reading the entry pair is BF104: %s', (rows) => {
    expect(errorCodes(rows)).toContain('BF104')
  })

  test('the plain pair keeps lowering', () => {
    expect(errorCodes('Object.entries(props.o).map(([k, v]) => <li key={k}>{v}</li>)')).toEqual([])
    expect(errorCodes('props.words.entries().map(([i, w]) => <li key={i}>{w}</li>)')).toEqual([])
  })
})
