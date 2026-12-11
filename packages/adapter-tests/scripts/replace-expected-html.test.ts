import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadAllSharedSpecs } from '../fixtures/_helpers'
import type { JSXFixture } from '../src/types'
import { replaceExpectedHtml } from './replace-expected-html'

test('regenerates an escaped literal and preserves the rendered HTML on evaluation', () => {
  const prefix = "createFixture({ id: 'sample', source: 'expectedHtml: `decoy`', expectedHtml: "
  const suffix = ", marker: 'after' })"
  const source = prefix + '`old \\` text`' + suffix
  const html = '<p>` ${missing} \\n $& $$</p>'
  const updated = replaceExpectedHtml(source, 'sample', html)
  expect(updated).toBe(prefix + '`<p>\\` \\${missing} \\\\n $& $$</p>`' + suffix)
  expect(new Function('createFixture', 'return ' + updated)((fixture: { expectedHtml: string }) => fixture.expectedHtml)).toBe(html)
  expect(replaceExpectedHtml(updated, 'sample', html)).toBe(updated)
})

test('updates the requested shared spec among multiple fixtures', () => {
  const other = "createFixture({ id: 'first', expectedHtml: `first` })\n"
  const prefix = "export const spec: SharedFixtureSpec = { id: 'second', expectedHtml: "
  const suffix = ' }\ndefineSharedFixture(spec)'
  expect(replaceExpectedHtml(other + prefix + '`old`' + suffix, 'second', 'new'))
    .toBe(other + prefix + '`new`' + suffix)
})

test('appends the missing property before the closing brace', () => {
  for (const comma of ['', ',']) {
    const prefix = "export const spec: SharedFixtureSpec = {\n  id: 'sample'"
    const suffix = '}\ndefineUiFixture(spec)'
    expect(replaceExpectedHtml(prefix + comma + ' // keep\n' + suffix, 'sample', 'html'))
      .toBe(prefix + ', // keep\n  expectedHtml: `html`,\n' + suffix)
  }
})

test('disambiguates matching IDs and rejects missing or ambiguous fixtures', () => {
  const source = "const a = { id: 'same', source, expectedHtml: `old`, props: { id: 'same' } }"
  expect(replaceExpectedHtml(source, 'same', 'new')).toBe(source.replace('`old`', '`new`'))
  expect(() => replaceExpectedHtml(source, 'absent', '')).toThrow('found 0')
  expect(() => replaceExpectedHtml(source + '\n' + source, 'same', '')).toThrow('found 2')
})

// Rewriting a fixture with the HTML it already asserts must leave the file
// untouched, byte for byte. Snapshot-backed fixtures keep their output in
// `__snapshots__/`, and generate-expected-html.ts skips them too.
test('rewriting the authored HTML leaves every inline fixture file unchanged', async () => {
  const root = resolve(import.meta.dir, '../fixtures')
  const snapshotBacked = new Set((await loadAllSharedSpecs()).map(s => s.id))
  const changed: string[] = []
  let checked = 0
  for (const path of new Bun.Glob('**/*.ts').scanSync(root)) {
    // The index re-exports the corpus; `_`-prefixed files are not part of it.
    if (path === 'index.ts' || path.split('/').some(part => part.startsWith('_'))) continue
    const file = resolve(root, path)
    const source = readFileSync(file, 'utf8')
    for (const [name, fixture] of Object.entries<JSXFixture>(await import(file))) {
      if (!name.startsWith('fixture') || snapshotBacked.has(fixture.id)) continue
      if (fixture.rawExpectedHtml === undefined) continue
      checked++
      if (replaceExpectedHtml(source, fixture.id, fixture.rawExpectedHtml) !== source) changed.push(`${path} (${fixture.id})`)
    }
  }
  expect(checked).toBeGreaterThan(0)
  expect(changed).toEqual([])
}, 60000)
