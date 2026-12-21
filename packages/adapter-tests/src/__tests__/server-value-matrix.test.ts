import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { DSL_ADAPTERS } from '../dsl-helper-calls'
import { compileFixtureJSX } from '../harness-program'
import { POSITIONS, SHAPES, WITHHELD } from '../server-value-matrix'
import { generateFiles, outputDirectory } from '../../scripts/generate-server-value-matrix'
import { replaceExpectedHtml } from '../../scripts/replace-expected-html'
import { serverValueFixtures } from '../../fixtures/server-value'

test.each([...DSL_ADAPTERS, { name: 'go-template', make: () => new GoTemplateAdapter() }])(
  '$name applies the predicate refusal to a filter count read through a const',
  ({ make }) => {
    const source = `
      'use client'
      export function Count(props: { rows: { n: number }[] }) {
        const count = props.rows.filter(row => Math.sin(row.n) > 0).length
        return <p>{count}</p>
      }
    `
    const result = compileFixtureJSX(source, 'Count.tsx', { adapter: make() })
    expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
  },
)

test('the matrix covers every included position and shape', () => {
  const fixtures = new Map(serverValueFixtures.map(f => [f.id, f]))
  expect(serverValueFixtures).toHaveLength(108)
  expect(fixtures.size).toBe(108)
  for (const fixture of fixtures.values()) {
    for (const escape of fixture.escapes ?? []) expect(fixtures.has(escape.fixture)).toBe(true)
  }
  for (const position of ['signal-seed', 'memo-body', 'component-const']) {
    const id = `server-value-${position}-typeof-out-of-vocabulary`
    const cell = fixtures.get(id)!
    const twin = fixtures.get(id + '-client')!
    expect(cell.escapes).toEqual([{ kind: 'client-directive', fixture: twin.id }])
    expect(twin.props).toEqual(cell.props)
    expect(twin.source).toBe(cell.source.replace('<p>{', '<p>{/* @client */ '))
  }
  for (const shape of SHAPES) {
    expect(Boolean(shape.propType)).toBe(Object.keys(shape.props).length > 0)
    for (const position of POSITIONS) {
      const fixture = fixtures.get(`server-value-${position.id}-${shape.id}`)
      if ((shape.positions && !shape.positions.includes(position.id)) || (position.id === 'module-const' && shape.propType) || WITHHELD.some(row => row.position === position.id && row.shape === shape.id)) {
        expect(fixture).toBeUndefined()
        continue
      }
      expect(fixture?.source).toContain(position.markup(shape.expression, shape.read))
      expect(fixture?.props).toEqual(shape.props)
    }
  }
})

test('withheld cells stay out of the generated matrix and the fixture directory', () => {
  const generated = generateFiles(new Map())
  expect(WITHHELD.map(row => [row.position, row.shape]).sort()).toEqual([
    ['child-prop', 'method-out-of-vocabulary'],
    ['memo-body', 'method-out-of-vocabulary'],
    ['signal-seed', 'method-out-of-vocabulary'],
  ])
  for (const { position, shape } of WITHHELD) {
    expect(POSITIONS.some(p => p.id === position)).toBe(true)
    expect(SHAPES.some(s => s.id === shape)).toBe(true)
    const id = `server-value-${position}-${shape}`
    expect(generated.has(id + '.ts')).toBe(false)
    expect(generated.get('index.ts')).not.toContain(id)
    expect(existsSync(join(outputDirectory, id + '.ts'))).toBe(false)
  }
})

test('the committed fixture sources and index match regeneration', () => {
  const names = readdirSync(outputDirectory).sort()
  const committed = new Map(names.map(name => [name, readFileSync(join(outputDirectory, name), 'utf8')]))
  const generated = generateFiles(committed)
  expect([...generated.keys()].sort()).toEqual(names)
  for (const [name, source] of generated) expect(source).toBe(committed.get(name)!)
})

test('regeneration preserves the exact expectedHtml literal written by the oracle', () => {
  const id = 'server-value-signal-seed-template'
  const name = id + '.ts'
  const original = generateFiles(new Map()).get(name)!
  const updated = replaceExpectedHtml(original, id, '\n  <p>` ${x} \\</p>\n')
  expect(generateFiles(new Map([[name, updated]])).get(name)).toBe(updated)
})
