import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { ErbAdapter } from '../adapter'

describe('server-read derived memo seeds', () => {
  function compileMemo(body: string, read = 'value()') {
    return compileJSX(`
'use client'
import { createMemo } from '@barefootjs/client'
export function Example(props: { x: string; a: number; b: number; rows: string[] }) {
  const value = createMemo(() => ${body})
  return <p>{${read}}</p>
}
`.trimStart(), 'Example.tsx', { adapter: new ErbAdapter() })
  }

  test('refuses an unsupported method call once', () => {
    const result = compileMemo("props.x.localeCompare('m')")
    expect(result.errors.filter(error => error.code === 'BF101')).toEqual([
      expect.objectContaining({ message: expect.stringContaining('localeCompare') }),
    ])
  })

  test('does not lower a memo read only under @client', () => {
    const result = compileMemo("props.x.localeCompare('m')", '/* @client */ value()')
    expect(result.errors).toEqual([])
  })

  test('emits the Math.max assignment', () => {
    const result = compileMemo('Math.max(props.a, props.b)')
    expect(result.errors).toEqual([])
    expect(result.files.some(file => file.content.includes('<% v[:value] = bf.max(v[:a], v[:b]) %>'))).toBe(true)
  })

  test('refuses a filter with an unsupported predicate', () => {
    const result = compileMemo("props.rows.filter(row => row.localeCompare('m') > 0)", 'value().length')
    expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
  })
})
