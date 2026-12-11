import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { POSITIONS, SHAPES } from '../server-value-matrix'
import { generateFiles, outputDirectory } from '../../scripts/generate-server-value-matrix'
import { replaceExpectedHtml } from '../../scripts/replace-expected-html'
import { serverValueFixtures } from '../../fixtures/server-value'

test('the matrix covers every legal position and shape', () => {
  const fixtures = new Map(serverValueFixtures.map(f => [f.id, f]))
  expect(serverValueFixtures).toHaveLength(63)
  expect(fixtures.size).toBe(63)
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
      if (position.id === 'module-const' && shape.propType) {
        expect(fixture).toBeUndefined()
        continue
      }
      expect(fixture?.source).toContain(position.markup(shape.expression))
      expect(fixture?.props).toEqual(shape.props)
    }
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
