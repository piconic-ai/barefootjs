/**
 * A component row behind `filter().keys()` or a filtered `.map()` keeps the
 * `{{range}}` index: its row instances are built outside the template, so the
 * kept-row rewrite and count cover element rows only.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function template(map: string): string {
  const source = `'use client'
function Row({ n }: { n: number }) { return <li>{n}</li> }
export function A({ items }: { items: string[] }) { return <ul>{items.filter(x => x !== '').${map}}</ul> }`
  const { errors, files } = compileJSX(source, 'A.tsx', { adapter: new GoTemplateAdapter() })
  expect(errors).toEqual([])
  return files.filter(f => f.type === 'markedTemplate').map(f => f.content).join('\n')
}

const rows: Array<[string, string]> = [
  ['the row', '<Row key={k} n={k} />'],
  ['a ternary branch', 'k > 0 ? <Row key={k} n={k} /> : <li key={k}>z</li>'],
  ['an && branch', 'k > 0 && <Row key={k} n={k} />'],
  ['inside a fragment', '<><Row key={k} n={k} /></>'],
]

describe('component rows behind a filter()', () => {
  test.each(rows)('keys(): component as %s ranges as before', (_name, row) => {
    const out = template(`keys().map(k => (${row}))`)
    expect(out).toContain('{{range $k, ')
    expect(out).not.toContain('__bf_n_')
    expect(out).not.toContain('__bf_v')
  })

  test.each(rows)('map(): component as %s is not recounted', (_name, row) => {
    expect(template(`map((x, k) => (${row}))`)).not.toContain('__bf_n_')
  })

  test('keys(): an element row is counted', () => {
    expect(template('keys().map(k => <li key={k}>{k}</li>)')).toContain('__bf_n_')
  })
})

test('keys().map with a param named _ keeps the range index', () => {
  const out = template('keys().map(_ => <li key={_}>{_}</li>)')
  expect(out).not.toContain('__bf_n_')
  expect(out).not.toContain('__bf_v')
})
