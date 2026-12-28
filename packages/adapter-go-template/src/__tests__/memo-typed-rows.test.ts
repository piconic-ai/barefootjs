/**
 * A filtered or sliced memo converts its rows to Go structs only when the
 * compiler can read every row: the conversion goes through JSON.
 */

import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function constructorFor(type: string, row: string, source: string): string {
  const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Row = ${type}
const data: Row[] = [${row}]
export function C(props: { rows?: Row[] }) {
  const [list] = createSignal<Row[]>(${source})
  const shown = createMemo(() => list().slice(0))
  return <ul>{shown().map((r, i) => <li key={i}>x</li>)}</ul>
}
`, 'C.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  return result.files.find(f => f.type === 'types')!.content
}

const TYPE = '{ id: string; amount: number }'
const ROW = "{ id: 'a', amount: 1 }"

describe('rows of a filtered memo', () => {
  test('rows written as literals become structs', () => {
    expect(constructorFor(TYPE, ROW, 'data')).toContain('bf.Coerce([]Row{}')
    expect(constructorFor(TYPE, ROW, `[${ROW}]`)).toContain('bf.Coerce([]Row{}')
  })

  // A caller's NaN or Infinity cannot pass through JSON.
  test.each(['props.rows ?? []', 'props.rows ?? data'])('rows from a caller (%s) are not converted', source => {
    expect(constructorFor(TYPE, ROW, source)).not.toContain('bf.Coerce([]Row{}')
  })

  test.each([
    ['{ URL: string }', "{ URL: 'a' }"],
    ['{ ID2: string }', "{ ID2: 'a' }"],
    ['{ Name: string }', "{ Name: 'a' }"],
    [TYPE, "{ amount: 1, id: 'a' }"],
  ])('rows the struct would not reproduce (%s, %s) stay maps', (type, row) => {
    expect(constructorFor(type, row, 'data')).not.toContain('bf.Coerce([]Row{}')
  })
})
