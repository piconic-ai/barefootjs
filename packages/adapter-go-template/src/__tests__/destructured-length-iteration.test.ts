/**
 * Which rows a destructured `length` is a length read of. A Go range over
 * `Object.keys(o)` binds the value, not the key, and one over an `entries()`
 * iteration never holds the pair, so a length of the range value there would
 * be a wrong number with no diagnostic: the binding stays a field read there,
 * whose output this adapter leaves as it was.
 */

import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/index.ts'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render.ts'

const component = (rows: string) => `
function Item(props: { label: string }) {
  return <li>{props.label}</li>
}

export function Rows(props: { o: Record<string, string>; words: string[]; items: { label: string; length: number }[] }) {
  return <ul>{${rows}}</ul>
}
`

const PROPS = { o: { ab: 'wxyz', cde: 'q' }, words: ['abc', 'de'], items: [{ label: 'm', length: 7 }] }

function compiled(rows: string): { errors: string[]; template: string } {
  const result = compileJSX(component(rows), 'Rows.tsx', { adapter: new GoTemplateAdapter() })
  return {
    errors: result.errors.filter(e => e.severity === 'error').map(e => e.code),
    template: result.files.find(f => f.type === 'markedTemplate')!.content,
  }
}

/** Each row's `data-key` and text, or null without a Go toolchain. */
async function renderedRows(rows: string): Promise<string[] | null> {
  try {
    const html = await renderGoTemplateComponent({
      source: component(rows), componentName: 'Rows', adapter: new GoTemplateAdapter(), props: PROPS,
    })
    return [...html.replace(/<!--.*?-->/g, '').matchAll(/<li[^>]*data-key="([^"]*)"[^>]*>([^<]*)<\/li>/g)].map(m => `${m[1]}:${m[2]}`)
  } catch (err) {
    if (err instanceof GoNotAvailableError) return null
    throw err
  }
}

describe('a destructured `length` where the range value is the row', () => {
  test.each([
    ['props.words.map(({ length }) => <li key={length}>{length}</li>)', ['3:3', '2:2']],
    ['Object.values(props.o).map(({ length }) => <li key={length}>{length}</li>)', ['4:4', '1:1']],
    // Go's `index` on a string is a byte, which has no length.
    ['props.words.map(([{ length }], i) => <li key={i}>{length}</li>)', ['0:1', '1:1']],
  ])('is its length: %s', async (rows, expected) => {
    const rendered = await renderedRows(rows)
    if (rendered) expect(rendered).toEqual(expected)
  })
})

describe('a destructured `length` where the range value is not the row', () => {
  test.each([
    'Object.keys(props.o).map(({ length }) => <li key={length}>{length}</li>)',
    'Object.entries(props.o).map(({ length }) => <li key={length}>{length}</li>)',
    'Object.entries(props.o).map(([k, { length }]) => <li key={k}>{length}</li>)',
    'props.words.entries().map(([i, { length }]) => <li key={i}>{length}</li>)',
  ])('is not the length of the range value: %s', (rows) => {
    const { errors, template } = compiled(rows)
    expect(errors).toEqual([])
    expect(template).toMatch(/\.Length\b|"length"/)
    expect(template).not.toContain('bf_length')
  })

  test('the field of an object row still renders', async () => {
    const rendered = await renderedRows('props.items.entries().map(({ length }) => <li key={length}>{length}</li>)')
    if (rendered) expect(rendered).toEqual(['7:7'])
  })

  test('component rows over a destructured entry compile', () => {
    expect(compiled('Object.entries(props.o).map(([k]) => <Item key={k} label={k} />)').errors).toEqual([])
    expect(compiled('props.items.entries().map(([i, { label }]) => <Item key={label} label={label} />)').errors).toEqual([])
  })

  test('the index of an Object.keys row stays bound by the range', () => {
    const { template } = compiled('Object.keys(props.o).map(({ length }, i) => <li key={i}>{length}</li>)')
    expect(template).toContain('{{range $i, $__bf_item0 := ')
  })
})
